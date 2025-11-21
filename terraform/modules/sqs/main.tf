variable "environment" {
  description = "Environment name"
  type        = string
}

# Video processing queue
resource "aws_sqs_queue" "video_processing_dlq" {
  name                      = "video-app-${var.environment}-video-processing-dlq"
  message_retention_seconds = 1209600 # 14 days

  tags = {
    Name        = "video-app-${var.environment}-video-processing-dlq"
    Environment = var.environment
  }
}

resource "aws_sqs_queue" "video_processing" {
  name                       = "video-app-${var.environment}-video-processing"
  visibility_timeout_seconds = 3600 # 1 hour for video processing
  message_retention_seconds  = 345600 # 4 days
  receive_wait_time_seconds  = 20 # Long polling

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.video_processing_dlq.arn
    maxReceiveCount     = 3
  })

  tags = {
    Name        = "video-app-${var.environment}-video-processing"
    Environment = var.environment
  }
}

# Thumbnail generation queue
resource "aws_sqs_queue" "thumbnail_generation_dlq" {
  name                      = "video-app-${var.environment}-thumbnail-generation-dlq"
  message_retention_seconds = 1209600

  tags = {
    Name        = "video-app-${var.environment}-thumbnail-generation-dlq"
    Environment = var.environment
  }
}

resource "aws_sqs_queue" "thumbnail_generation" {
  name                       = "video-app-${var.environment}-thumbnail-generation"
  visibility_timeout_seconds = 300 # 5 minutes
  message_retention_seconds  = 86400 # 1 day
  receive_wait_time_seconds  = 20

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.thumbnail_generation_dlq.arn
    maxReceiveCount     = 3
  })

  tags = {
    Name        = "video-app-${var.environment}-thumbnail-generation"
    Environment = var.environment
  }
}

# Notification queue
resource "aws_sqs_queue" "notifications_dlq" {
  name                      = "video-app-${var.environment}-notifications-dlq"
  message_retention_seconds = 1209600

  tags = {
    Name        = "video-app-${var.environment}-notifications-dlq"
    Environment = var.environment
  }
}

resource "aws_sqs_queue" "notifications" {
  name                       = "video-app-${var.environment}-notifications"
  visibility_timeout_seconds = 60
  message_retention_seconds  = 86400
  receive_wait_time_seconds  = 20

  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.notifications_dlq.arn
    maxReceiveCount     = 3
  })

  tags = {
    Name        = "video-app-${var.environment}-notifications"
    Environment = var.environment
  }
}

output "video_processing_queue_url" {
  value = aws_sqs_queue.video_processing.url
}

output "video_processing_queue_arn" {
  value = aws_sqs_queue.video_processing.arn
}

output "thumbnail_generation_queue_url" {
  value = aws_sqs_queue.thumbnail_generation.url
}

output "thumbnail_generation_queue_arn" {
  value = aws_sqs_queue.thumbnail_generation.arn
}

output "notifications_queue_url" {
  value = aws_sqs_queue.notifications.url
}

output "notifications_queue_arn" {
  value = aws_sqs_queue.notifications.arn
}
