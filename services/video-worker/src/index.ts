import dotenv from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { startWorker } from './worker';
import { logger } from './utils/logger';

dotenv.config();

const prisma = new PrismaClient({
  log: ['error', 'warn'],
});

const startService = async () => {
  try {
    await prisma.$connect();
    logger.info('Connected to database');

    // Start the SQS worker
    await startWorker();
  } catch (error) {
    logger.error('Failed to start video worker:', error);
    process.exit(1);
  }
};

// Graceful shutdown
process.on('SIGTERM', async () => {
  logger.info('SIGTERM signal received: shutting down worker');
  await prisma.$disconnect();
  process.exit(0);
});

process.on('SIGINT', async () => {
  logger.info('SIGINT signal received: shutting down worker');
  await prisma.$disconnect();
  process.exit(0);
});

startService();

export { prisma };
