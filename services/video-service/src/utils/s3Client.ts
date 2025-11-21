import { S3Client, PutObjectCommand, GetObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { logger } from './logger';

export const s3Client = new S3Client({
  region: process.env.AWS_REGION || 'us-east-1',
});

interface UploadParams {
  bucket: string;
  key: string;
  body: Buffer;
  contentType: string;
}

export const uploadToS3 = async ({
  bucket,
  key,
  body,
  contentType,
}: UploadParams): Promise<string> => {
  try {
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
    });

    await s3Client.send(command);

    const url = `https://${bucket}.s3.${process.env.AWS_REGION || 'us-east-1'}.amazonaws.com/${key}`;
    logger.info(`Uploaded to S3: ${url}`);

    return url;
  } catch (error) {
    logger.error('S3 upload error:', error);
    throw new Error('Failed to upload to S3');
  }
};

interface PresignedUrlParams {
  bucket: string;
  key: string;
  contentType: string;
  expiresIn?: number;
}

export const generatePresignedUrl = async ({
  bucket,
  key,
  contentType,
  expiresIn = 3600,
}: PresignedUrlParams): Promise<string> => {
  try {
    const command = new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      ContentType: contentType,
    });

    const url = await getSignedUrl(s3Client, command, { expiresIn });
    logger.info(`Generated presigned URL for: ${key}`);

    return url;
  } catch (error) {
    logger.error('Presigned URL generation error:', error);
    throw new Error('Failed to generate presigned URL');
  }
};
