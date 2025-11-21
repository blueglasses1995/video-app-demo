import express from 'express';
import { prisma } from '../index';
import { authenticateToken } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = express.Router();

// Like a video
router.post('/:videoId', authenticateToken, async (req, res) => {
  try {
    const { videoId } = req.params;
    const userId = (req as any).user.userId;

    // Check if video exists
    const video = await prisma.video.findUnique({
      where: { id: videoId },
      select: { id: true },
    });

    if (!video) {
      return res.status(404).json({ error: 'Video not found' });
    }

    // Create like
    await prisma.$transaction([
      prisma.like.create({
        data: {
          userId,
          videoId,
        },
      }),
      prisma.video.update({
        where: { id: videoId },
        data: { likeCount: { increment: 1 } },
      }),
    ]);

    logger.info(`User ${userId} liked video ${videoId}`);

    res.status(201).json({ message: 'Video liked successfully' });
  } catch (error: any) {
    if (error.code === 'P2002') {
      return res.status(409).json({ error: 'Already liked this video' });
    }
    logger.error('Like video error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Unlike a video
router.delete('/:videoId', authenticateToken, async (req, res) => {
  try {
    const { videoId } = req.params;
    const userId = (req as any).user.userId;

    await prisma.$transaction([
      prisma.like.delete({
        where: {
          userId_videoId: {
            userId,
            videoId,
          },
        },
      }),
      prisma.video.update({
        where: { id: videoId },
        data: { likeCount: { decrement: 1 } },
      }),
    ]);

    logger.info(`User ${userId} unliked video ${videoId}`);

    res.json({ message: 'Video unliked successfully' });
  } catch (error) {
    logger.error('Unlike video error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Check if user liked a video
router.get('/:videoId/check', authenticateToken, async (req, res) => {
  try {
    const { videoId } = req.params;
    const userId = (req as any).user.userId;

    const like = await prisma.like.findUnique({
      where: {
        userId_videoId: {
          userId,
          videoId,
        },
      },
    });

    res.json({ liked: !!like });
  } catch (error) {
    logger.error('Check like error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
