import { SQSClient, SendMessageCommand } from '@aws-sdk/client-sqs';
import { logger } from './logger';

export const sqsClient = new SQSClient({
  region: process.env.AWS_REGION || 'us-east-1',
});

interface SendToQueueParams {
  queueUrl: string;
  message: any;
  delaySeconds?: number;
}

export const sendToQueue = async ({
  queueUrl,
  message,
  delaySeconds = 0,
}: SendToQueueParams): Promise<void> => {
  try {
    const command = new SendMessageCommand({
      QueueUrl: queueUrl,
      MessageBody: JSON.stringify(message),
      DelaySeconds: delaySeconds,
    });

    const response = await sqsClient.send(command);
    logger.info(`Message sent to SQS: ${response.MessageId}`);
  } catch (error) {
    logger.error('SQS send message error:', error);
    throw new Error('Failed to send message to SQS');
  }
};
