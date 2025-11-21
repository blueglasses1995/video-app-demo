variable "environment" {
  description = "Environment name"
  type        = string
}

variable "videos_bucket_name" {
  description = "Videos S3 bucket name"
  type        = string
}

variable "thumbnails_bucket_name" {
  description = "Thumbnails S3 bucket name"
  type        = string
}

variable "avatars_bucket_name" {
  description = "Avatars S3 bucket name"
  type        = string
}

variable "cloudfront_oai_path" {
  description = "CloudFront Origin Access Identity path"
  type        = string
}

variable "videos_bucket_domain_name" {
  description = "Videos bucket domain name"
  type        = string
}

variable "thumbnails_bucket_domain_name" {
  description = "Thumbnails bucket domain name"
  type        = string
}

variable "avatars_bucket_domain_name" {
  description = "Avatars bucket domain name"
  type        = string
}

data "aws_s3_bucket" "videos" {
  bucket = var.videos_bucket_name
}

data "aws_s3_bucket" "thumbnails" {
  bucket = var.thumbnails_bucket_name
}

data "aws_s3_bucket" "avatars" {
  bucket = var.avatars_bucket_name
}

resource "aws_cloudfront_distribution" "main" {
  enabled             = true
  is_ipv6_enabled     = true
  comment             = "Video app CDN - ${var.environment}"
  price_class         = "PriceClass_All"
  default_root_object = ""

  # Videos origin
  origin {
    domain_name = data.aws_s3_bucket.videos.bucket_regional_domain_name
    origin_id   = "S3-videos"

    s3_origin_config {
      origin_access_identity = var.cloudfront_oai_path
    }
  }

  # Thumbnails origin
  origin {
    domain_name = data.aws_s3_bucket.thumbnails.bucket_regional_domain_name
    origin_id   = "S3-thumbnails"

    s3_origin_config {
      origin_access_identity = var.cloudfront_oai_path
    }
  }

  # Avatars origin
  origin {
    domain_name = data.aws_s3_bucket.avatars.bucket_regional_domain_name
    origin_id   = "S3-avatars"

    s3_origin_config {
      origin_access_identity = var.cloudfront_oai_path
    }
  }

  # Videos cache behavior (default)
  default_cache_behavior {
    allowed_methods  = ["GET", "HEAD", "OPTIONS"]
    cached_methods   = ["GET", "HEAD"]
    target_origin_id = "S3-videos"

    forwarded_values {
      query_string = false
      headers      = ["Origin", "Access-Control-Request-Headers", "Access-Control-Request-Method"]

      cookies {
        forward = "none"
      }
    }

    viewer_protocol_policy = "redirect-to-https"
    min_ttl                = 0
    default_ttl            = 86400    # 1 day
    max_ttl                = 31536000 # 1 year
    compress               = true
  }

  # Thumbnails cache behavior
  ordered_cache_behavior {
    path_pattern     = "/thumbnails/*"
    allowed_methods  = ["GET", "HEAD", "OPTIONS"]
    cached_methods   = ["GET", "HEAD"]
    target_origin_id = "S3-thumbnails"

    forwarded_values {
      query_string = false
      headers      = ["Origin"]

      cookies {
        forward = "none"
      }
    }

    viewer_protocol_policy = "redirect-to-https"
    min_ttl                = 0
    default_ttl            = 86400
    max_ttl                = 31536000
    compress               = true
  }

  # Avatars cache behavior
  ordered_cache_behavior {
    path_pattern     = "/avatars/*"
    allowed_methods  = ["GET", "HEAD", "OPTIONS"]
    cached_methods   = ["GET", "HEAD"]
    target_origin_id = "S3-avatars"

    forwarded_values {
      query_string = false
      headers      = ["Origin"]

      cookies {
        forward = "none"
      }
    }

    viewer_protocol_policy = "redirect-to-https"
    min_ttl                = 0
    default_ttl            = 86400
    max_ttl                = 31536000
    compress               = true
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    cloudfront_default_certificate = true
    minimum_protocol_version       = "TLSv1.2_2021"
  }

  tags = {
    Name        = "video-app-${var.environment}-cdn"
    Environment = var.environment
  }
}

output "distribution_id" {
  value = aws_cloudfront_distribution.main.id
}

output "distribution_domain_name" {
  value = aws_cloudfront_distribution.main.domain_name
}

output "distribution_arn" {
  value = aws_cloudfront_distribution.main.arn
}
