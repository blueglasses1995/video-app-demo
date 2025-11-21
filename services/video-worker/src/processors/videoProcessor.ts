import path from 'path';
import fs from 'fs-extra';
import ffmpeg from 'fluent-ffmpeg';
import { S3Client, GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import { Readable } from 'stream';
import { prisma } from '../index';
import { logger } from '../utils/logger';

const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'us-east-1',
});

interface VideoProcessingPayload {
  videoId: string;
  jobId: string;
  originalUrl: string;
  s3Key: string;
}

const RESOLUTIONS = [
  { name: '1080p', width: 1920, height: 1080, bitrate: 5000 },
  { name: '720p', width: 1280, height: 720, bitrate: 2500 },
  { name: '480p', width: 854, height: 480, bitrate: 1000 },
  { name: '360p', width: 640, height: 360, bitrate: 600 },
];

const TEMP_DIR = '/tmp/video-processing';

export const processVideo = async (payload: VideoProcessingPayload) => {
  const { videoId, jobId, s3Key } = payload;

  try {
    // Update job status to IN_PROGRESS
    await prisma.videoProcessingJob.update({
      where: { id: jobId },
      data: {
        status: 'IN_PROGRESS',
        startedAt: new Date(),
        progress: 0,
      },
    });

    logger.info(`Starting video processing for video ${videoId}`);

    // Create temp directory
    await fs.ensureDir(TEMP_DIR);
    const inputPath = path.join(TEMP_DIR, `${videoId}-original.mp4`);
    const outputDir = path.join(TEMP_DIR, videoId);
    await fs.ensureDir(outputDir);

    // Download video from S3
    logger.info('Downloading video from S3...');
    await downloadFromS3(s3Key, inputPath);

    // Update progress
    await updateProgress(jobId, 10);

    // Get video metadata
    const metadata = await getVideoMetadata(inputPath);
    logger.info('Video metadata:', metadata);

    // Generate thumbnail
    logger.info('Generating thumbnail...');
    const thumbnailPath = path.join(outputDir, 'thumbnail.jpg');
    await generateThumbnail(inputPath, thumbnailPath);
    const thumbnailUrl = await uploadToS3(
      thumbnailPath,
      `thumbnails/${videoId}/thumbnail.jpg`,
      process.env.S3_THUMBNAILS_BUCKET!
    );

    // Update video with thumbnail and duration
    await prisma.video.update({
      where: { id: videoId },
      data: {
        thumbnailUrl,
        duration: Math.floor(metadata.duration),
      },
    });

    await updateProgress(jobId, 20);

    // Transcode to multiple resolutions
    const variants = [];
    for (let i = 0; i < RESOLUTIONS.length; i++) {
      const resolution = RESOLUTIONS[i];
      logger.info(`Transcoding to ${resolution.name}...`);

      const outputPath = path.join(outputDir, `${resolution.name}.mp4`);
      await transcodeVideo(inputPath, outputPath, resolution);

      const stats = await fs.stat(outputPath);
      const variantUrl = await uploadToS3(
        outputPath,
        `videos/variants/${videoId}/${resolution.name}.mp4`,
        process.env.S3_VIDEOS_BUCKET!
      );

      // Save variant to database
      const variant = await prisma.videoVariant.create({
        data: {
          videoId,
          resolution: resolution.name,
          url: variantUrl,
          bitrate: resolution.bitrate,
          fileSize: BigInt(stats.size),
        },
      });

      variants.push(variant);

      const progress = 20 + ((i + 1) / RESOLUTIONS.length) * 70;
      await updateProgress(jobId, Math.floor(progress));
    }

    // Update video status to READY
    await prisma.video.update({
      where: { id: videoId },
      data: {
        status: 'READY',
        publishedAt: new Date(),
      },
    });

    // Mark job as completed
    await prisma.videoProcessingJob.update({
      where: { id: jobId },
      data: {
        status: 'COMPLETED',
        progress: 100,
        completedAt: new Date(),
      },
    });

    logger.info(`Video processing completed for video ${videoId}`);

    // Cleanup temp files
    await fs.remove(inputPath);
    await fs.remove(outputDir);
  } catch (error: any) {
    logger.error(`Video processing failed for video ${videoId}:`, error);

    // Mark video as failed
    await prisma.video.update({
      where: { id: videoId },
      data: { status: 'FAILED' },
    });

    // Mark job as failed
    await prisma.videoProcessingJob.update({
      where: { id: jobId },
      data: {
        status: 'FAILED',
        errorMessage: error.message || 'Unknown error',
        completedAt: new Date(),
      },
    });

    throw error;
  }
};

const downloadFromS3 = async (s3Key: string, localPath: string): Promise<void> => {
  const bucket = process.env.S3_VIDEOS_BUCKET!;
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: s3Key,
  });

  const response = await s3Client.send(command);
  const readStream = response.Body as Readable;
  const writeStream = fs.createWriteStream(localPath);

  return new Promise((resolve, reject) => {
    readStream.pipe(writeStream);
    writeStream.on('finish', resolve);
    writeStream.on('error', reject);
  });
};

const uploadToS3 = async (
  localPath: string,
  s3Key: string,
  bucket: string
): Promise<string> => {
  const fileContent = await fs.readFile(localPath);

  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: s3Key,
    Body: fileContent,
    ContentType: s3Key.endsWith('.jpg') ? 'image/jpeg' : 'video/mp4',
  });

  await s3Client.send(command);

  return `https://${bucket}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com/${s3Key}`;
};

const getVideoMetadata = (inputPath: string): Promise<{ duration: number }> => {
  return new Promise((resolve, reject) => {
    ffmpeg.ffprobe(inputPath, (err, metadata) => {
      if (err) {
        reject(err);
      } else {
        resolve({
          duration: metadata.format.duration || 0,
        });
      }
    });
  });
};

const generateThumbnail = (inputPath: string, outputPath: string): Promise<void> => {
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .screenshots({
        timestamps: ['10%'],
        filename: path.basename(outputPath),
        folder: path.dirname(outputPath),
        size: '1280x720',
      })
      .on('end', () => resolve())
      .on('error', (err) => reject(err));
  });
};

interface TranscodeResolution {
  name: string;
  width: number;
  height: number;
  bitrate: number;
}

const transcodeVideo = (
  inputPath: string,
  outputPath: string,
  resolution: TranscodeResolution
): Promise<void> => {
  return new Promise((resolve, reject) => {
    ffmpeg(inputPath)
      .output(outputPath)
      .videoCodec('libx264')
      .audioCodec('aac')
      .size(`${resolution.width}x${resolution.height}`)
      .videoBitrate(resolution.bitrate)
      .audioBitrate('128k')
      .outputOptions([
        '-preset fast',
        '-crf 23',
        '-movflags +faststart', // Enable streaming
      ])
      .on('progress', (progress) => {
        logger.info(`Transcoding ${resolution.name}: ${progress.percent?.toFixed(2)}%`);
      })
      .on('end', () => {
        logger.info(`Transcoding ${resolution.name} completed`);
        resolve();
      })
      .on('error', (err) => {
        logger.error(`Transcoding ${resolution.name} failed:`, err);
        reject(err);
      })
      .run();
  });
};

const updateProgress = async (jobId: string, progress: number): Promise<void> => {
  await prisma.videoProcessingJob.update({
    where: { id: jobId },
    data: { progress },
  });
};
