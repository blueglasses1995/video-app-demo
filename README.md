# Video Streaming App - Instagram風動画配信プラットフォーム

TypeScript、EKS、Terraformで構築された、100万人規模のユーザーに対応できるエンタープライズグレードの動画配信アプリケーションです。

## 主な機能

- **ユーザー認証・プロフィール管理** - JWT認証、ユーザープロフィール、フォロー機能
- **動画アップロード・管理** - S3への動画アップロード、非同期トランスコーディング
- **マルチ解像度配信** - 1080p、720p、480p、360pへの自動変換
- **CDN配信** - CloudFrontによる高速・低レイテンシー配信
- **フィード・レコメンド** - トレンディング、パーソナライズドフィード
- **インタラクション** - いいね、コメント機能
- **自動スケーリング** - HPAによる自動スケール、最大100万人対応

## アーキテクチャ

### マイクロサービス構成

```
┌─────────────────────────────────────────────────────────────┐
│                        CloudFront CDN                        │
└─────────────────────────────────────────────────────────────┘
                              │
              ┌───────────────┴───────────────┐
              │                               │
         ┌────▼─────┐                   ┌────▼─────┐
         │   ALB    │                   │    S3    │
         └────┬─────┘                   └──────────┘
              │                          Videos/Thumbnails
    ┌─────────┴─────────┐
    │                   │
┌───▼────┐      ┌──────▼──────┐
│  EKS   │      │   Aurora    │
│Cluster │◄─────┤ PostgreSQL  │
└───┬────┘      └─────────────┘
    │
    ├─► User Service (認証・プロフィール)
    ├─► Video Service (アップロード・CRUD)
    ├─► Feed Service (タイムライン・レコメンド)
    ├─► Like/Comment Service (インタラクション)
    └─► Video Worker (非同期トランスコーディング)
         ▲
         │
    ┌────┴────┐
    │   SQS   │
    └─────────┘
```

### 技術スタック

#### バックエンド
- **言語**: TypeScript / Node.js 20
- **フレームワーク**: Express.js
- **ORM**: Prisma
- **認証**: JWT
- **バリデーション**: Joi

#### インフラストラクチャ
- **IaC**: Terraform
- **コンテナ**: Docker
- **オーケストレーション**: Amazon EKS (Kubernetes)
- **データベース**: Amazon Aurora PostgreSQL (Serverless v2)
- **キャッシュ**: Amazon ElastiCache (Redis)
- **ストレージ**: Amazon S3 + CloudFront
- **メッセージキュー**: Amazon SQS
- **CI/CD**: GitHub Actions

#### 動画処理
- **トランスコーディング**: FFmpeg
- **解像度**: 1080p, 720p, 480p, 360p
- **コーデック**: H.264 (libx264)
- **ストリーミング最適化**: faststart有効化

## ディレクトリ構造

```
video-app-demo/
├── services/                    # マイクロサービス
│   ├── user-service/           # ユーザー管理サービス
│   ├── video-service/          # 動画管理サービス
│   ├── video-worker/           # 動画処理ワーカー
│   ├── feed-service/           # フィード配信サービス
│   └── like-comment-service/   # いいね・コメントサービス
├── shared/                      # 共有コード
│   └── prisma/                 # Prismaスキーマ
├── terraform/                   # インフラコード
│   ├── modules/                # Terraformモジュール
│   │   ├── vpc/
│   │   ├── eks/
│   │   ├── rds/
│   │   ├── s3/
│   │   ├── cloudfront/
│   │   ├── sqs/
│   │   └── elasticache/
│   └── environments/           # 環境別設定
│       ├── dev/
│       └── prod/
├── k8s/                        # Kubernetesマニフェスト
│   ├── base/                   # ベース設定
│   └── overlays/               # 環境別オーバーレイ
│       ├── dev/
│       └── prod/
├── .github/workflows/          # CI/CDパイプライン
└── docker-compose.yml          # ローカル開発環境
```

## セットアップ

### 前提条件

- Node.js 20+
- Docker & Docker Compose
- AWS CLI
- kubectl
- Terraform 1.6+
- PostgreSQL 15 (ローカル開発)
- Redis 7 (ローカル開発)

### ローカル開発環境

1. **リポジトリのクローン**

```bash
git clone https://github.com/your-org/video-app-demo.git
cd video-app-demo
```

2. **依存関係のインストール**

```bash
npm install
```

3. **環境変数の設定**

各サービスの`.env.example`を`.env`にコピーして編集:

```bash
cp services/user-service/.env.example services/user-service/.env
cp services/video-service/.env.example services/video-service/.env
# 他のサービスも同様に...
```

4. **データベースのセットアップ**

```bash
cd shared/prisma
npm install
npx prisma migrate dev
npx prisma generate
```

5. **Docker Composeで起動**

```bash
docker-compose up -d
```

サービスは以下のポートで起動します：
- User Service: `http://localhost:3001`
- Video Service: `http://localhost:3002`
- Feed Service: `http://localhost:3003`
- Like/Comment Service: `http://localhost:3004`

## デプロイ

詳細は [DEPLOYMENT.md](./DEPLOYMENT.md) を参照してください。

### クイックデプロイ

1. **AWSインフラストラクチャの構築**

```bash
cd terraform/environments/prod
terraform init
terraform plan -var="db_password=YOUR_SECURE_PASSWORD"
terraform apply -var="db_password=YOUR_SECURE_PASSWORD"
```

2. **EKSクラスターへの接続**

```bash
aws eks update-kubeconfig --name video-app-prod --region us-east-1
```

3. **シークレットの設定**

```bash
kubectl create secret generic video-app-secrets \
  --from-literal=DATABASE_URL="postgresql://..." \
  --from-literal=REDIS_URL="redis://..." \
  --from-literal=JWT_SECRET="..." \
  -n video-app-prod
```

4. **アプリケーションのデプロイ**

```bash
kubectl apply -k k8s/overlays/prod
```

## API エンドポイント

### 認証 (`/api/auth`)
- `POST /api/auth/register` - ユーザー登録
- `POST /api/auth/login` - ログイン
- `GET /api/auth/verify` - トークン検証

### ユーザー (`/api/users`)
- `GET /api/users/:username` - プロフィール取得
- `PATCH /api/users/me` - プロフィール更新
- `GET /api/users/:username/videos` - ユーザーの動画一覧
- `POST /api/users/:username/follow` - フォロー
- `DELETE /api/users/:username/follow` - アンフォロー

### 動画 (`/api/videos`)
- `POST /api/videos/upload` - 動画アップロード
- `GET /api/videos/:videoId` - 動画取得
- `PATCH /api/videos/:videoId` - 動画更新
- `DELETE /api/videos/:videoId` - 動画削除
- `POST /api/videos/presigned-url` - プリサインドURL取得

### フィード (`/api/feed`)
- `GET /api/feed/trending` - トレンディング動画
- `GET /api/feed/for-you` - パーソナライズドフィード
- `GET /api/feed/discover` - 発見フィード

### いいね (`/api/likes`)
- `POST /api/likes/:videoId` - いいね
- `DELETE /api/likes/:videoId` - いいね解除
- `GET /api/likes/:videoId/check` - いいね状態確認

### コメント (`/api/comments`)
- `GET /api/comments/:videoId` - コメント一覧
- `POST /api/comments/:videoId` - コメント投稿
- `PATCH /api/comments/:commentId` - コメント編集
- `DELETE /api/comments/:commentId` - コメント削除

## スケーラビリティ

### 100万人対応の設計

1. **水平スケーリング**
   - HPAによる自動スケール (CPU 70%, メモリ 80%)
   - 最小3レプリカ、最大20レプリカ

2. **データベース最適化**
   - Aurora Serverless v2 (2-16 ACU)
   - リードレプリカによる読み取り分散
   - インデックス最適化

3. **キャッシング戦略**
   - Redisによるセッションキャッシュ
   - フィードデータのキャッシング (5分)
   - CloudFrontによるCDNキャッシング

4. **非同期処理**
   - SQSによる動画処理の非同期化
   - バックグラウンドワーカーの独立スケーリング

5. **ストレージライフサイクル**
   - 0-30日: S3 Standard
   - 31-90日: S3 Intelligent-Tiering
   - 91日以降: S3 Glacier (90%コスト削減)

## モニタリング

- CloudWatch Logs: アプリケーションログ
- CloudWatch Metrics: メトリクス収集
- EKS Control Plane Logs: Kubernetesログ
- Performance Insights: データベースパフォーマンス

## セキュリティ

- JWT認証
- bcryptパスワードハッシング
- Helmet.jsセキュリティヘッダー
- S3バケットのプライベート設定
- VPC内プライベートサブネット
- セキュリティグループによるアクセス制御
- IAMロールベースアクセス制御

## ライセンス

MIT

## 貢献

プルリクエストを歓迎します！
