variable "environment" {
  description = "Environment name"
  type        = string
}

variable "bucket_prefix" {
  description = "S3 bucket prefix"
  type        = string
  default     = "video-app"
}

# Videos bucket with lifecycle policies
resource "aws_s3_bucket" "videos" {
  bucket = "${var.bucket_prefix}-videos-${var.environment}"

  tags = {
    Name        = "${var.bucket_prefix}-videos-${var.environment}"
    Environment = var.environment
    Purpose     = "Video storage"
  }
}

resource "aws_s3_bucket_versioning" "videos" {
  bucket = aws_s3_bucket.videos.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "videos" {
  bucket = aws_s3_bucket.videos.id

  rule {
    id     = "transition-old-videos"
    status = "Enabled"

    transition {
      days          = 30
      storage_class = "INTELLIGENT_TIERING"
    }

    transition {
      days          = 90
      storage_class = "GLACIER_IR"
    }

    transition {
      days          = 180
      storage_class = "DEEP_ARCHIVE"
    }
  }

  rule {
    id     = "delete-incomplete-uploads"
    status = "Enabled"

    abort_incomplete_multipart_upload {
      days_after_initiation = 7
    }
  }
}

resource "aws_s3_bucket_cors_configuration" "videos" {
  bucket = aws_s3_bucket.videos.id

  cors_rule {
    allowed_headers = ["*"]
    allowed_methods = ["GET", "PUT", "POST", "DELETE", "HEAD"]
    allowed_origins = ["*"] # Update with your domain in production
    expose_headers  = ["ETag"]
    max_age_seconds = 3000
  }
}

resource "aws_s3_bucket_public_access_block" "videos" {
  bucket = aws_s3_bucket.videos.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# Thumbnails bucket
resource "aws_s3_bucket" "thumbnails" {
  bucket = "${var.bucket_prefix}-thumbnails-${var.environment}"

  tags = {
    Name        = "${var.bucket_prefix}-thumbnails-${var.environment}"
    Environment = var.environment
    Purpose     = "Thumbnail storage"
  }
}

resource "aws_s3_bucket_versioning" "thumbnails" {
  bucket = aws_s3_bucket.thumbnails.id

  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "thumbnails" {
  bucket = aws_s3_bucket.thumbnails.id

  rule {
    id     = "transition-old-thumbnails"
    status = "Enabled"

    transition {
      days          = 90
      storage_class = "INTELLIGENT_TIERING"
    }
  }
}

resource "aws_s3_bucket_public_access_block" "thumbnails" {
  bucket = aws_s3_bucket.thumbnails.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# User avatars bucket
resource "aws_s3_bucket" "avatars" {
  bucket = "${var.bucket_prefix}-avatars-${var.environment}"

  tags = {
    Name        = "${var.bucket_prefix}-avatars-${var.environment}"
    Environment = var.environment
    Purpose     = "Avatar storage"
  }
}

resource "aws_s3_bucket_public_access_block" "avatars" {
  bucket = aws_s3_bucket.avatars.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

# CloudFront Origin Access Identity
resource "aws_cloudfront_origin_access_identity" "main" {
  comment = "OAI for video app ${var.environment}"
}

# Bucket policies to allow CloudFront access
data "aws_iam_policy_document" "videos_bucket_policy" {
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.videos.arn}/*"]

    principals {
      type        = "AWS"
      identifiers = [aws_cloudfront_origin_access_identity.main.iam_arn]
    }
  }
}

resource "aws_s3_bucket_policy" "videos" {
  bucket = aws_s3_bucket.videos.id
  policy = data.aws_iam_policy_document.videos_bucket_policy.json
}

data "aws_iam_policy_document" "thumbnails_bucket_policy" {
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.thumbnails.arn}/*"]

    principals {
      type        = "AWS"
      identifiers = [aws_cloudfront_origin_access_identity.main.iam_arn]
    }
  }
}

resource "aws_s3_bucket_policy" "thumbnails" {
  bucket = aws_s3_bucket.thumbnails.id
  policy = data.aws_iam_policy_document.thumbnails_bucket_policy.json
}

data "aws_iam_policy_document" "avatars_bucket_policy" {
  statement {
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.avatars.arn}/*"]

    principals {
      type        = "AWS"
      identifiers = [aws_cloudfront_origin_access_identity.main.iam_arn]
    }
  }
}

resource "aws_s3_bucket_policy" "avatars" {
  bucket = aws_s3_bucket.avatars.id
  policy = data.aws_iam_policy_document.avatars_bucket_policy.json
}

output "videos_bucket_name" {
  value = aws_s3_bucket.videos.id
}

output "videos_bucket_arn" {
  value = aws_s3_bucket.videos.arn
}

output "thumbnails_bucket_name" {
  value = aws_s3_bucket.thumbnails.id
}

output "avatars_bucket_name" {
  value = aws_s3_bucket.avatars.id
}

output "cloudfront_oai_iam_arn" {
  value = aws_cloudfront_origin_access_identity.main.iam_arn
}

output "cloudfront_oai_path" {
  value = aws_cloudfront_origin_access_identity.main.cloudfront_access_identity_path
}
