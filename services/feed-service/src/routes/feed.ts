import express from 'express';
import { prisma, redisClient } from '../index';
import { authenticateToken } from '../middleware/auth';
import { logger } from '../utils/logger';

const router = express.Router();

// Get trending videos (public)
router.get('/trending', async (req, res) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    // Check cache first
    const cacheKey = `trending:${page}:${limit}`;
    const cached = await redisClient.get(cacheKey);

    if (cached) {
      return res.json(JSON.parse(cached));
    }

    // Get videos from last 7 days, sorted by engagement
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);

    const [videos, total] = await Promise.all([
      prisma.video.findMany({
        where: {
          status: 'READY',
          publishedAt: {
            gte: sevenDaysAgo,
          },
        },
        select: {
          id: true,
          title: true,
          description: true,
          thumbnailUrl: true,
          duration: true,
          viewCount: true,
          likeCount: true,
          commentCount: true,
          publishedAt: true,
          user: {
            select: {
              id: true,
              username: true,
              displayName: true,
              avatarUrl: true,
            },
          },
        },
        orderBy: [
          { viewCount: 'desc' },
          { likeCount: 'desc' },
        ],
        skip,
        take: limit,
      }),
      prisma.video.count({
        where: {
          status: 'READY',
          publishedAt: {
            gte: sevenDaysAgo,
          },
        },
      }),
    ]);

    const result = {
      videos,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    };

    // Cache for 5 minutes
    await redisClient.setEx(cacheKey, 300, JSON.stringify(result));

    res.json(result);
  } catch (error) {
    logger.error('Get trending videos error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Get personalized feed (authenticated)
router.get('/for-you', authenticateToken, async (req, res) => {
  try {
    const userId = (req as any).user.userId;
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    // Get users that the current user follows
    const following = await prisma.follow.findMany({
      where: { followerId: userId },
      select: { followingId: true },
    });

    const followingIds = following.map((f) => f.followingId);

    // Get videos from followed users
    const [videos, total] = await Promise.all([
      prisma.video.findMany({
        where: {
          status: 'READY',
          userId: {
            in: followingIds.length > 0 ? followingIds : undefined,
          },
        },
        select: {
          id: true,
          title: true,
          description: true,
          thumbnailUrl: true,
          duration: true,
          viewCount: true,
          likeCount: true,
          commentCount: true,
          publishedAt: true,
          user: {
            select: {
              id: true,
              username: true,
              displayName: true,
              avatarUrl: true,
            },
          },
        },
        orderBy: { publishedAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.video.count({
        where: {
          status: 'READY',
          userId: {
            in: followingIds.length > 0 ? followingIds : undefined,
          },
        },
      }),
    ]);

    res.json({
      videos,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    logger.error('Get personalized feed error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Discover new videos (public)
router.get('/discover', async (req, res) => {
  try {
    const page = parseInt(req.query.page as string) || 1;
    const limit = parseInt(req.query.limit as string) || 20;
    const skip = (page - 1) * limit;

    const [videos, total] = await Promise.all([
      prisma.video.findMany({
        where: {
          status: 'READY',
        },
        select: {
          id: true,
          title: true,
          description: true,
          thumbnailUrl: true,
          duration: true,
          viewCount: true,
          likeCount: true,
          commentCount: true,
          publishedAt: true,
          user: {
            select: {
              id: true,
              username: true,
              displayName: true,
              avatarUrl: true,
            },
          },
        },
        orderBy: { publishedAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.video.count({
        where: {
          status: 'READY',
        },
      }),
    ]);

    res.json({
      videos,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      },
    });
  } catch (error) {
    logger.error('Get discover videos error:', error);
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
