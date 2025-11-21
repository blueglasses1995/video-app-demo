import {
  SQSClient,
  ReceiveMessageCommand,
  DeleteMessageCommand,
  Message,
} from '@aws-sdk/client-sqs';
import { processVideo } from './processors/videoProcessor';
import { logger } from './utils/logger';

const sqsClient = new SQSClient({
  region: process.env.AWS_REGION || 'us-east-1',
});

const QUEUE_URL = process.env.SQS_VIDEO_PROCESSING_QUEUE_URL!;
const MAX_MESSAGES = 1; // Process one video at a time
const WAIT_TIME_SECONDS = 20; // Long polling

export const startWorker = async () => {
  logger.info('Starting video processing worker...');
  logger.info(`Listening to queue: ${QUEUE_URL}`);

  while (true) {
    try {
      const command = new ReceiveMessageCommand({
        QueueUrl: QUEUE_URL,
        MaxNumberOfMessages: MAX_MESSAGES,
        WaitTimeSeconds: WAIT_TIME_SECONDS,
        VisibilityTimeout: 3600, // 1 hour for video processing
      });

      const response = await sqsClient.send(command);

      if (response.Messages && response.Messages.length > 0) {
        for (const message of response.Messages) {
          await handleMessage(message);
        }
      }
    } catch (error) {
      logger.error('Error receiving messages from SQS:', error);
      await new Promise((resolve) => setTimeout(resolve, 5000)); // Wait 5s before retrying
    }
  }
};

const handleMessage = async (message: Message) => {
  try {
    if (!message.Body) {
      logger.warn('Received message without body');
      return;
    }

    const payload = JSON.parse(message.Body);
    logger.info('Processing video:', payload);

    // Process the video
    await processVideo(payload);

    // Delete message from queue after successful processing
    if (message.ReceiptHandle) {
      const deleteCommand = new DeleteMessageCommand({
        QueueUrl: QUEUE_URL,
        ReceiptHandle: message.ReceiptHandle,
      });

      await sqsClient.send(deleteCommand);
      logger.info('Message deleted from queue');
    }
  } catch (error) {
    logger.error('Error processing message:', error);
    // Message will be returned to queue after visibility timeout
    // and will be retried or sent to DLQ after max retries
  }
};
