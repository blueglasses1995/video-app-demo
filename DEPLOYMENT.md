# デプロイメントガイド

このガイドでは、Video Streaming Appを本番環境にデプロイする手順を説明します。

## 目次

1. [前提条件](#前提条件)
2. [AWSアカウントの準備](#awsアカウントの準備)
3. [インフラストラクチャのデプロイ](#インフラストラクチャのデプロイ)
4. [アプリケーションのデプロイ](#アプリケーションのデプロイ)
5. [CI/CDの設定](#cicdの設定)
6. [トラブルシューティング](#トラブルシューティング)

## 前提条件

### 必要なツール

- AWS CLI 2.x
- Terraform 1.6+
- kubectl 1.28+
- Docker 20.x+
- Node.js 20+

### AWSアクセス

- AWS アカウント
- IAM ユーザー (管理者権限)
- AWS Access Key ID / Secret Access Key

## AWSアカウントの準備

### 1. IAMユーザーの作成

```bash
# AWS CLIの設定
aws configure
```

必要な権限:
- AmazonEC2FullAccess
- AmazonEKSClusterPolicy
- AmazonRDSFullAccess
- AmazonS3FullAccess
- AmazonSQSFullAccess
- CloudFrontFullAccess
- ElastiCacheFullAccess

### 2. S3バケットの作成 (Terraform State用)

```bash
aws s3 mb s3://your-terraform-state-bucket --region us-east-1
aws s3api put-bucket-versioning \
  --bucket your-terraform-state-bucket \
  --versioning-configuration Status=Enabled
```

### 3. ECRリポジトリの作成

```bash
# 各サービス用のECRリポジトリを作成
aws ecr create-repository --repository-name video-app-user-service
aws ecr create-repository --repository-name video-app-video-service
aws ecr create-repository --repository-name video-app-video-worker
aws ecr create-repository --repository-name video-app-feed-service
aws ecr create-repository --repository-name video-app-like-comment-service
```

## インフラストラクチャのデプロイ

### 1. Terraform設定の編集

`terraform/environments/prod/main.tf`を編集し、S3バックエンド設定を更新:

```hcl
terraform {
  backend "s3" {
    bucket = "your-terraform-state-bucket"
    key    = "video-app/prod/terraform.tfstate"
    region = "us-east-1"
  }
}
```

### 2. Terraform変数の設定

`terraform/environments/prod/terraform.tfvars`を作成:

```hcl
aws_region  = "us-east-1"
environment = "prod"
```

データベースパスワードは環境変数で設定:

```bash
export TF_VAR_db_password="your-secure-password-here"
```

### 3. Terraformの実行

```bash
cd terraform/environments/prod

# 初期化
terraform init

# プランの確認
terraform plan

# 適用 (約30-40分かかります)
terraform apply
```

### 4. 出力情報の保存

```bash
# 出力情報を保存
terraform output > ../../../infrastructure-outputs.txt

# 重要な情報
terraform output eks_cluster_name
terraform output rds_cluster_endpoint
terraform output redis_endpoint
terraform output cloudfront_domain_name
terraform output videos_bucket_name
terraform output video_processing_queue_url
```

## アプリケーションのデプロイ

### 1. EKSクラスターへの接続

```bash
aws eks update-kubeconfig \
  --name video-app-prod \
  --region us-east-1
```

接続確認:

```bash
kubectl get nodes
```

### 2. 名前空間の作成

```bash
kubectl create namespace video-app-prod
```

### 3. IAMロールとサービスアカウントの設定

```bash
# IAMロールの作成 (S3, SQSアクセス用)
eksctl create iamserviceaccount \
  --name video-app-sa \
  --namespace video-app-prod \
  --cluster video-app-prod \
  --attach-policy-arn arn:aws:iam::aws:policy/AmazonS3FullAccess \
  --attach-policy-arn arn:aws:iam::aws:policy/AmazonSQSFullAccess \
  --approve
```

### 4. シークレットの設定

`k8s/base/configmap.yaml`を編集し、正しい値を設定:

```bash
# RDSエンドポイントを取得
RDS_ENDPOINT=$(terraform output -raw rds_cluster_endpoint)

# Redisエンドポイントを取得
REDIS_ENDPOINT=$(terraform output -raw redis_endpoint)

# SQS URLを取得
SQS_URL=$(terraform output -raw video_processing_queue_url)

# シークレットを作成
kubectl create secret generic video-app-secrets \
  --from-literal=DATABASE_URL="postgresql://dbadmin:${TF_VAR_db_password}@${RDS_ENDPOINT}:5432/videoapp?schema=public" \
  --from-literal=REDIS_URL="redis://${REDIS_ENDPOINT}:6379" \
  --from-literal=JWT_SECRET="$(openssl rand -base64 32)" \
  --from-literal=S3_VIDEOS_BUCKET="$(terraform output -raw videos_bucket_name)" \
  --from-literal=S3_THUMBNAILS_BUCKET="video-app-thumbnails-prod" \
  --from-literal=SQS_VIDEO_PROCESSING_QUEUE_URL="${SQS_URL}" \
  -n video-app-prod
```

### 5. データベースマイグレーション

```bash
cd shared/prisma

# DATABASE_URLを設定
export DATABASE_URL="postgresql://dbadmin:${TF_VAR_db_password}@${RDS_ENDPOINT}:5432/videoapp?schema=public"

# マイグレーション実行
npx prisma migrate deploy
```

### 6. Dockerイメージのビルドとプッシュ

```bash
# ECRにログイン
aws ecr get-login-password --region us-east-1 | \
  docker login --username AWS --password-stdin \
  ${AWS_ACCOUNT_ID}.dkr.ecr.us-east-1.amazonaws.com

# 各サービスのビルドとプッシュ
services=(user-service video-service video-worker feed-service like-comment-service)

for service in "${services[@]}"; do
  echo "Building $service..."
  cd services/$service
  docker build -t video-app-$service:latest .
  docker tag video-app-$service:latest \
    ${AWS_ACCOUNT_ID}.dkr.ecr.us-east-1.amazonaws.com/video-app-$service:latest
  docker push ${AWS_ACCOUNT_ID}.dkr.ecr.us-east-1.amazonaws.com/video-app-$service:latest
  cd ../..
done
```

### 7. Kubernetesマニフェストの更新

`k8s/base/*.yaml`のイメージURLを更新:

```yaml
image: ${AWS_ACCOUNT_ID}.dkr.ecr.us-east-1.amazonaws.com/video-app-user-service:latest
```

### 8. アプリケーションのデプロイ

```bash
kubectl apply -k k8s/overlays/prod
```

### 9. デプロイメントの確認

```bash
# Podの状態確認
kubectl get pods -n video-app-prod

# サービスの状態確認
kubectl get services -n video-app-prod

# Ingressの確認
kubectl get ingress -n video-app-prod

# ログの確認
kubectl logs -f deployment/user-service -n video-app-prod
```

### 10. ALBのDNS名を取得

```bash
kubectl get ingress video-app-ingress -n video-app-prod \
  -o jsonpath='{.status.loadBalancer.ingress[0].hostname}'
```

## CI/CDの設定

### 1. GitHub Secretsの設定

GitHubリポジトリの Settings > Secrets and variables > Actions で以下を設定:

- `AWS_ACCESS_KEY_ID`: AWSアクセスキーID
- `AWS_SECRET_ACCESS_KEY`: AWSシークレットアクセスキー
- `AWS_ACCOUNT_ID`: AWSアカウントID
- `AWS_REGION`: us-east-1
- `DB_PASSWORD`: データベースパスワード
- `DATABASE_URL`: データベース接続URL

### 2. GitHub Actionsの有効化

`.github/workflows/`のワークフローが自動的に実行されます:

- `ci.yml`: PR時のテスト・ビルド
- `deploy.yml`: mainブランチへのpush時のデプロイ
- `terraform.yml`: Terraformの変更時のインフラ更新

### 3. 初回デプロイ

```bash
git add .
git commit -m "Initial deployment"
git push origin main
```

GitHub Actionsが自動的にビルド・デプロイを実行します。

## 運用

### スケーリングの調整

HPAの設定を変更:

```bash
kubectl edit hpa user-service-hpa -n video-app-prod
```

### ログの確認

```bash
# 特定のサービスのログ
kubectl logs -f deployment/video-service -n video-app-prod

# 全てのPodのログ
kubectl logs -l app=video-service -n video-app-prod --tail=100
```

### データベースバックアップ

RDSは自動的に7日間のバックアップを保持します。手動スナップショット:

```bash
aws rds create-db-cluster-snapshot \
  --db-cluster-snapshot-identifier video-app-prod-manual-snapshot-$(date +%Y%m%d) \
  --db-cluster-identifier video-app-prod
```

### アプリケーション更新

```bash
# イメージの更新
kubectl set image deployment/user-service \
  user-service=${AWS_ACCOUNT_ID}.dkr.ecr.us-east-1.amazonaws.com/video-app-user-service:v1.1.0 \
  -n video-app-prod

# ロールアウトの確認
kubectl rollout status deployment/user-service -n video-app-prod

# ロールバック
kubectl rollout undo deployment/user-service -n video-app-prod
```

## トラブルシューティング

### Podが起動しない

```bash
# Pod の詳細確認
kubectl describe pod <pod-name> -n video-app-prod

# イベントの確認
kubectl get events -n video-app-prod --sort-by='.lastTimestamp'
```

### データベース接続エラー

```bash
# セキュリティグループの確認
aws ec2 describe-security-groups --group-ids <rds-sg-id>

# 接続テスト
kubectl run -it --rm debug --image=postgres:15 --restart=Never -- \
  psql -h ${RDS_ENDPOINT} -U dbadmin -d videoapp
```

### S3アクセスエラー

```bash
# IAMロールの確認
kubectl describe serviceaccount video-app-sa -n video-app-prod

# バケットポリシーの確認
aws s3api get-bucket-policy --bucket video-app-videos-prod
```

### メモリ不足

```bash
# リソース使用状況の確認
kubectl top nodes
kubectl top pods -n video-app-prod

# リソース制限の調整
kubectl edit deployment video-service -n video-app-prod
```

## コスト最適化

1. **未使用リソースの削除**
   - 開発環境の夜間停止
   - 古い動画のGlacier移行

2. **リザーブドインスタンス**
   - RDS Reserved Instances
   - EKS Node Reserved Instances

3. **Spot Instances**
   - 動画処理ワーカーにSpot Instances使用

4. **CloudFront最適化**
   - キャッシュヒット率の向上
   - 圧縮の有効化

## セキュリティベストプラクティス

1. **シークレット管理**
   - AWS Secrets Manager使用を検討
   - シークレットの定期的なローテーション

2. **ネットワークセキュリティ**
   - VPCフローログの有効化
   - WAFの導入

3. **監査ログ**
   - CloudTrail有効化
   - Config Rules設定

4. **脆弱性スキャン**
   - ECRイメージスキャン有効化
   - 定期的な依存関係更新

## サポート

問題が発生した場合は、GitHubのIssueを作成してください。
