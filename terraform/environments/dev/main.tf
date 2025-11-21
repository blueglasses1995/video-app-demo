terraform {
  required_version = ">= 1.6.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }

  backend "s3" {
    # Configure this with your own S3 bucket
    # bucket = "your-terraform-state-bucket"
    # key    = "video-app/dev/terraform.tfstate"
    # region = "us-east-1"
  }
}

provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      Project     = "video-app"
      Environment = var.environment
      ManagedBy   = "Terraform"
    }
  }
}

variable "aws_region" {
  description = "AWS region"
  type        = string
  default     = "us-east-1"
}

variable "environment" {
  description = "Environment name"
  type        = string
  default     = "dev"
}

variable "db_password" {
  description = "Database master password"
  type        = string
  sensitive   = true
}

locals {
  availability_zones = ["${var.aws_region}a", "${var.aws_region}b", "${var.aws_region}c"]
  cluster_name       = "video-app-${var.environment}"
}

# VPC Module
module "vpc" {
  source = "../../modules/vpc"

  environment        = var.environment
  vpc_cidr           = "10.0.0.0/16"
  availability_zones = local.availability_zones
}

# EKS Module
module "eks" {
  source = "../../modules/eks"

  environment         = var.environment
  cluster_name        = local.cluster_name
  vpc_id              = module.vpc.vpc_id
  private_subnet_ids  = module.vpc.private_subnet_ids
  node_instance_types = ["t3.large", "t3.xlarge"]
  min_nodes           = 3
  max_nodes           = 10
  desired_nodes       = 3
}

# RDS Module
module "rds" {
  source = "../../modules/rds"

  environment         = var.environment
  vpc_id              = module.vpc.vpc_id
  private_subnet_ids  = module.vpc.private_subnet_ids
  db_name             = "videoapp"
  db_username         = "dbadmin"
  db_password         = var.db_password
  instance_class      = "db.serverless"
  allocated_storage   = 100
  max_allocated_storage = 1000
}

# S3 Module
module "s3" {
  source = "../../modules/s3"

  environment   = var.environment
  bucket_prefix = "video-app"
}

# CloudFront Module
module "cloudfront" {
  source = "../../modules/cloudfront"

  environment                    = var.environment
  videos_bucket_name             = module.s3.videos_bucket_name
  thumbnails_bucket_name         = module.s3.thumbnails_bucket_name
  avatars_bucket_name            = module.s3.avatars_bucket_name
  cloudfront_oai_path            = module.s3.cloudfront_oai_path
  videos_bucket_domain_name      = module.s3.videos_bucket_name
  thumbnails_bucket_domain_name  = module.s3.thumbnails_bucket_name
  avatars_bucket_domain_name     = module.s3.avatars_bucket_name
}

# SQS Module
module "sqs" {
  source = "../../modules/sqs"

  environment = var.environment
}

# ElastiCache Module
module "elasticache" {
  source = "../../modules/elasticache"

  environment        = var.environment
  vpc_id             = module.vpc.vpc_id
  private_subnet_ids = module.vpc.private_subnet_ids
  node_type          = "cache.t4g.medium"
  num_cache_nodes    = 2
}

# Outputs
output "eks_cluster_endpoint" {
  value = module.eks.cluster_endpoint
}

output "eks_cluster_name" {
  value = local.cluster_name
}

output "rds_cluster_endpoint" {
  value = module.rds.cluster_endpoint
}

output "rds_reader_endpoint" {
  value = module.rds.reader_endpoint
}

output "redis_endpoint" {
  value = module.elasticache.redis_endpoint
}

output "cloudfront_domain_name" {
  value = module.cloudfront.distribution_domain_name
}

output "videos_bucket_name" {
  value = module.s3.videos_bucket_name
}

output "video_processing_queue_url" {
  value = module.sqs.video_processing_queue_url
}
