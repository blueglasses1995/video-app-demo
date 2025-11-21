import express from 'express';
import multer from 'multer';
import { v4 as uuidv4 } from 'uuid';
import Joi from 'joi';
import { prisma } from '../index';
import { authenticateToken } from '../middleware/auth';
import { s3Client, uploadToS3, generatePresignedUrl } from '../utils/s3Client';
import { sqsClient, sendToQueue } from '../utils/sqsClient';
import { logger } from '../utils/logger';

const router = express.Router();

// Configure multer for video upload
const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 500 * 1024 * 1024, // 500MB limit
  },
  fileFilter: (req, file, cb) => {
    const allowedMimeTypes = ['video/mp4', 'video/mpeg', 'video/quicktime', 'video/webm'];
    if (allowedMimeTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only video files are allowed.'));
    }
  },
});

// Validation schemas
const createVideoSchema = Joi.object({
  title: Joi.string().min(1).max(200).required(),
  description: Joi.string().max(5000).optional(),
});

const updateVideoSchema = Joi.object({
  title: Joi.string().min(1).max(200).optional(),
  description: Joi.string().max(5000).allow('').optional(),
});

// Upload video
router.post('/upload', authenticateToken, upload.single('video'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No video file provided' });
    }

    const { error, value } = createVideoSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const { title, description } = value;
    const userId = (req as any).user.userId;
    const videoId = uuidv4();
    const fileExtension = req.file.originalname.split('.').pop();
    const s3Key = `videos/originals/${userId}/${videoId}.${fileExtension}`;

    // Upload to S3
    const s3Url = await uploadToS3({
      bucket: process.env.S3_VIDEOS_BUCKET!,
      key: s3Key,
      body: req.file.buffer,
      contentType: req.file.mimetype,
    });

    // Create video record in database
    const video = await prisma.video.create({
      data: {
        id: videoId,
        userId,
        title,
        description,
        originalUrl: s3Url,
        status: 'UPLOADING',
      },
      select: {
        id: true,
        title: true,
        description: true,
        status: true,
        createdAt: true,
      },
    });

    // Create processing job
    const processingJob = await prisma.videoProcessingJob.create({
      data: {
        videoId: video.id,
        status: 'PENDING',
      },
    });

    // Send message to SQS for processing
    await sendToQueue({
      queueUrl: process.env.SQS_VIDEO_PROCESSING_QUEUE_URL!,
      message: {
        videoId: video.id,
        jobId: processingJob.id,
        originalUrl: s3Url,
        s3Key,
      },
    });

    // Update video status to PROCESSING
    await prisma.video.update({
      where: { id: video.id },
      data: { status: 'PROCESSING' },
    });

    logger.info(`Video uploaded: ${video.id} by user ${userId}`);

    res.status(201).json({
      video: {
        ...video,
        status: 'PROCESSING',
      },
      message: 'Video uploaded successfully and is being processed',
    });
  } catch (error) {
    logger.error('Video upload error:', error);
    res.status(500).json({ error: 'Failed to upload video' });
  }
});

// Get video by ID
router.get('/:videoId', async (req, res) => {
  try {
    const { videoId } = req.params;

    const video = await prisma.video.findUnique({
      where: { id: videoId },
      include: {
        user: {
          select: {
            id: true,
            username: true,
            displayName: true,
            avatarUrl: true,
          },
        },
        variants: {
          select: {
            id: true,
            resolution: true,
            url: true,
            bitrate: true,
          },
        },
      },
    });

    if (!video) {
      return res.status(404).json({ error: 'Video not found' });
    }

    if (video.status !== 'READY') {
      return res.json({
        video: {
          id: video.id,
          title: video.title,
          description: video.description,
          status: video.status,
          user: video.user,
        },
        message: 'Video is still being processed',
      });
    }

    // Increment view count (async, don't wait)
    prisma.video.update({
      where: { id: videoId },
      data: { viewCount: { increment: 1 } },
    }).catch(err => logger.error('Failed to increment view count:', err));

    res.json({ video });
  } catch (error) {
    logger.error('Get video error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Update video
router.patch('/:videoId', authenticateToken, async (req, res) => {
  try {
    const { videoId } = req.params;
    const userId = (req as any).user.userId;

    const { error, value } = updateVideoSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    // Check if video exists and user owns it
    const existingVideo = await prisma.video.findUnique({
      where: { id: videoId },
      select: { userId: true },
    });

    if (!existingVideo) {
      return res.status(404).json({ error: 'Video not found' });
    }

    if (existingVideo.userId !== userId) {
      return res.status(403).json({ error: 'Unauthorized to update this video' });
    }

    const updatedVideo = await prisma.video.update({
      where: { id: videoId },
      data: value,
      select: {
        id: true,
        title: true,
        description: true,
        thumbnailUrl: true,
        status: true,
        updatedAt: true,
      },
    });

    logger.info(`Video updated: ${videoId} by user ${userId}`);

    res.json({ video: updatedVideo });
  } catch (error) {
    logger.error('Update video error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Delete video
router.delete('/:videoId', authenticateToken, async (req, res) => {
  try {
    const { videoId } = req.params;
    const userId = (req as any).user.userId;

    // Check if video exists and user owns it
    const video = await prisma.video.findUnique({
      where: { id: videoId },
      select: { userId: true },
    });

    if (!video) {
      return res.status(404).json({ error: 'Video not found' });
    }

    if (video.userId !== userId) {
      return res.status(403).json({ error: 'Unauthorized to delete this video' });
    }

    // Soft delete by updating status
    await prisma.video.update({
      where: { id: videoId },
      data: { status: 'ARCHIVED' },
    });

    logger.info(`Video archived: ${videoId} by user ${userId}`);

    res.json({ message: 'Video deleted successfully' });
  } catch (error) {
    logger.error('Delete video error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get presigned URL for upload (alternative upload method)
router.post('/presigned-url', authenticateToken, async (req, res) => {
  try {
    const userId = (req as any).user.userId;
    const { filename, contentType } = req.body;

    if (!filename || !contentType) {
      return res.status(400).json({ error: 'Filename and contentType are required' });
    }

    const videoId = uuidv4();
    const fileExtension = filename.split('.').pop();
    const s3Key = `videos/originals/${userId}/${videoId}.${fileExtension}`;

    const presignedUrl = await generatePresignedUrl({
      bucket: process.env.S3_VIDEOS_BUCKET!,
      key: s3Key,
      contentType,
    });

    res.json({
      videoId,
      presignedUrl,
      s3Key,
      expiresIn: 3600, // 1 hour
    });
  } catch (error) {
    logger.error('Generate presigned URL error:', error);
    res.status(500).json({ error: 'Failed to generate presigned URL' });
  }
});

export default router;
