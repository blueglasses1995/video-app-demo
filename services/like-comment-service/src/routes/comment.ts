import express from 'express';
import Joi from 'joi';
import { prisma } from '../index';
import { authenticateToken } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = express.Router();

const createCommentSchema = Joi.object({
  content: Joi.string().min(1).max(1000).required(),
});

const updateCommentSchema = Joi.object({
  content: Joi.string().min(1).max(1000).required(),
});

// Get comments for a video
router.get('/:videoId', async (req, res) => {
  try {
    const { videoId } = req.params;
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    const [comments, total] = await Promise.all([
      prisma.comment.findMany({
        where: { videoId },
        select: {
          id: true,
          content: true,
          createdAt: true,
          user: {
            select: {
              id: true,
              username: true,
              displayName: true,
              avatarUrl: true,
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.comment.count({ where: { videoId } }),
    ]);

    res.json({
      comments,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    logger.error('Get comments error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Create a comment
router.post('/:videoId', authenticateToken, async (req, res) => {
  try {
    const { videoId } = req.params;
    const userId = (req as any).user.userId;

    const { error, value } = createCommentSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const { content } = value;

    // Check if video exists
    const video = await prisma.video.findUnique({
      where: { id: videoId },
      select: { id: true },
    });

    if (!video) {
      return res.status(404).json({ error: 'Video not found' });
    }

    // Create comment and increment count
    const [comment] = await prisma.$transaction([
      prisma.comment.create({
        data: {
          userId,
          videoId,
          content,
        },
        select: {
          id: true,
          content: true,
          createdAt: true,
          user: {
            select: {
              id: true,
              username: true,
              displayName: true,
              avatarUrl: true,
            },
          },
        },
      }),
      prisma.video.update({
        where: { id: videoId },
        data: { commentCount: { increment: 1 } },
      }),
    ]);

    logger.info(`User ${userId} commented on video ${videoId}`);

    res.status(201).json({ comment });
  } catch (error) {
    logger.error('Create comment error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Update a comment
router.patch('/:commentId', authenticateToken, async (req, res) => {
  try {
    const { commentId } = req.params;
    const userId = (req as any).user.userId;

    const { error, value } = updateCommentSchema.validate(req.body);
    if (error) {
      return res.status(400).json({ error: error.details[0].message });
    }

    const { content } = value;

    // Check if comment exists and user owns it
    const existingComment = await prisma.comment.findUnique({
      where: { id: commentId },
      select: { userId: true },
    });

    if (!existingComment) {
      return res.status(404).json({ error: 'Comment not found' });
    }

    if (existingComment.userId !== userId) {
      return res.status(403).json({ error: 'Unauthorized to update this comment' });
    }

    const comment = await prisma.comment.update({
      where: { id: commentId },
      data: { content },
      select: {
        id: true,
        content: true,
        createdAt: true,
        updatedAt: true,
      },
    });

    logger.info(`User ${userId} updated comment ${commentId}`);

    res.json({ comment });
  } catch (error) {
    logger.error('Update comment error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Delete a comment
router.delete('/:commentId', authenticateToken, async (req, res) => {
  try {
    const { commentId } = req.params;
    const userId = (req as any).user.userId;

    // Check if comment exists and user owns it
    const comment = await prisma.comment.findUnique({
      where: { id: commentId },
      select: { userId: true, videoId: true },
    });

    if (!comment) {
      return res.status(404).json({ error: 'Comment not found' });
    }

    if (comment.userId !== userId) {
      return res.status(403).json({ error: 'Unauthorized to delete this comment' });
    }

    // Delete comment and decrement count
    await prisma.$transaction([
      prisma.comment.delete({ where: { id: commentId } }),
      prisma.video.update({
        where: { id: comment.videoId },
        data: { commentCount: { decrement: 1 } },
      }),
    ]);

    logger.info(`User ${userId} deleted comment ${commentId}`);

    res.json({ message: 'Comment deleted successfully' });
  } catch (error) {
    logger.error('Delete comment error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
