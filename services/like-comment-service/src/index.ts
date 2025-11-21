import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import likeRoutes from './routes/like';
import commentRoutes from './routes/comment';
import { errorHandler } from './middleware/errorHandler';
import { logger } from './utils/logger';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3004;

// Middleware
app.use(helmet());
app.use(cors());
app.use(express.json());

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok', service: 'like-comment-service' });
});

// Routes
app.use('/api/likes', likeRoutes);
app.use('/api/comments', commentRoutes);

// Error handling
app.use(errorHandler);

// Initialize Prisma
export const prisma = new PrismaClient({
  log: ['error', 'warn'],
});

// Start server
const startServer = async () => {
  try {
    await prisma.$connect();

    app.listen(PORT, () => {
      logger.info(`Like/Comment service listening on port ${PORT}`);
    });
  } catch (error) {
    logger.error('Failed to start server:', error);
    process.exit(1);
  }
};

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM signal received: closing HTTP server');
  await prisma.$disconnect();
  process.exit(0);
});

startServer();
