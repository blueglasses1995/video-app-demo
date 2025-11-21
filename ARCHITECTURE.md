# アーキテクチャドキュメント

## システム概要

本システムは、Instagram風の動画配信プラットフォームで、100万人規模のユーザーに対応可能なマイクロサービスアーキテクチャを採用しています。

## アーキテクチャ原則

1. **マイクロサービス** - 各機能を独立したサービスとして分離
2. **スケーラビリティ** - 水平スケーリング対応
3. **非同期処理** - 重い処理（動画エンコーディング）は非同期化
4. **高可用性** - マルチAZ配置、自動フェイルオーバー
5. **セキュリティ** - VPC、セキュリティグループ、IAMによる多層防御

## サービス構成

### 1. User Service (Port: 3001)

**責務**: ユーザー認証・プロフィール管理

**主な機能**:
- ユーザー登録・ログイン (JWT認証)
- プロフィール管理
- フォロー・アンフォロー機能

**依存関係**:
- PostgreSQL (ユーザーデータ)
- Redis (セッション管理)

**スケーリング**: 3-20 レプリカ (CPU 70%, メモリ 80%)

### 2. Video Service (Port: 3002)

**責務**: 動画アップロード・管理

**主な機能**:
- 動画アップロード (S3)
- 動画メタデータ管理
- 動画CRUD操作
- プリサインドURL生成

**依存関係**:
- PostgreSQL (動画メタデータ)
- S3 (動画ファイル)
- SQS (処理キュー)

**スケーリング**: 3-20 レプリカ

### 3. Video Worker

**責務**: 動画の非同期処理

**主な機能**:
- SQSからのジョブ取得
- FFmpegによるトランスコーディング
  - 1080p (5000kbps)
  - 720p (2500kbps)
  - 480p (1000kbps)
  - 360p (600kbps)
- サムネイル生成
- 処理完了後のステータス更新

**依存関係**:
- PostgreSQL (ジョブステータス)
- S3 (動画入出力)
- SQS (ジョブキュー)

**スケーリング**: 2-10 レプリカ (CPU 75%, メモリ 80%)

**リソース**: CPU 1-2コア、メモリ 2-4GB

### 4. Feed Service (Port: 3003)

**責務**: フィード配信・レコメンデーション

**主な機能**:
- トレンディングフィード
- パーソナライズドフィード (フォロー中のユーザー)
- 発見フィード
- Redisキャッシング (5分TTL)

**依存関係**:
- PostgreSQL (動画・ユーザーデータ)
- Redis (キャッシュ)

**スケーリング**: 3-20 レプリカ

### 5. Like/Comment Service (Port: 3004)

**責務**: ユーザーインタラクション

**主な機能**:
- いいね・いいね解除
- コメントCRUD
- カウント管理 (トランザクション)

**依存関係**:
- PostgreSQL (いいね・コメントデータ)

**スケーリング**: 3-20 レプリカ

## インフラストラクチャ

### ネットワーク構成

```
VPC (10.0.0.0/16)
├── Public Subnets (10.0.0.0/24, 10.0.1.0/24, 10.0.2.0/24)
│   ├── NAT Gateway
│   └── ALB
└── Private Subnets (10.0.3.0/24, 10.0.4.0/24, 10.0.5.0/24)
    ├── EKS Nodes
    ├── RDS (Aurora)
    └── ElastiCache (Redis)
```

### データストア

#### PostgreSQL (Aurora Serverless v2)
- **構成**: プライマリ + リードレプリカ
- **スケーリング**: 2-16 ACU
- **バックアップ**: 7日間保持
- **暗号化**: at-rest, in-transit

**テーブル設計**:
- `users` - ユーザー情報
- `videos` - 動画メタデータ
- `video_variants` - トランスコード済み動画
- `video_processing_jobs` - 処理ジョブ
- `likes` - いいね
- `comments` - コメント
- `follows` - フォロー関係

#### Redis (ElastiCache)
- **構成**: マルチAZ、自動フェイルオーバー
- **ノードタイプ**: cache.r6g.large
- **レプリカ**: 2台
- **用途**: セッション、キャッシュ

#### S3
- **バケット**:
  - `video-app-videos-{env}` - 動画ファイル
  - `video-app-thumbnails-{env}` - サムネイル
  - `video-app-avatars-{env}` - アバター

- **ライフサイクル**:
  - 0-30日: Standard
  - 31-90日: Intelligent-Tiering
  - 91日以降: Glacier

### CDN (CloudFront)

**Origin**:
- S3 (動画、サムネイル、アバター)

**キャッシュ設定**:
- デフォルトTTL: 86400秒 (1日)
- 最大TTL: 31536000秒 (1年)
- 圧縮: 有効

**セキュリティ**:
- OAI (Origin Access Identity)
- HTTPS強制

### メッセージキュー (SQS)

**キュー**:
1. **video-processing** - 動画処理
   - Visibility timeout: 3600秒 (1時間)
   - DLQ: 3回リトライ後

2. **thumbnail-generation** - サムネイル生成
   - Visibility timeout: 300秒 (5分)
   - DLQ: 3回リトライ後

3. **notifications** - 通知
   - Visibility timeout: 60秒
   - DLQ: 3回リトライ後

## データフロー

### 動画アップロードフロー

```
1. クライアント → Video Service: POST /api/videos/upload
2. Video Service → S3: 動画アップロード
3. Video Service → PostgreSQL: メタデータ保存 (status: UPLOADING)
4. Video Service → PostgreSQL: ジョブレコード作成
5. Video Service → SQS: ジョブメッセージ送信
6. Video Service → PostgreSQL: ステータス更新 (status: PROCESSING)
7. Video Service → クライアント: レスポンス返却

--- 非同期処理 ---

8. Video Worker → SQS: メッセージ取得
9. Video Worker → S3: 元動画ダウンロード
10. Video Worker: FFmpegでトランスコード (1080p, 720p, 480p, 360p)
11. Video Worker: サムネイル生成
12. Video Worker → S3: 各解像度の動画アップロード
13. Video Worker → S3: サムネイルアップロード
14. Video Worker → PostgreSQL: variantsレコード作成
15. Video Worker → PostgreSQL: 動画ステータス更新 (status: READY)
16. Video Worker → PostgreSQL: ジョブステータス更新 (status: COMPLETED)
17. Video Worker → SQS: メッセージ削除
```

### フィード取得フロー

```
1. クライアント → Feed Service: GET /api/feed/trending
2. Feed Service → Redis: キャッシュ確認
   - ヒット → クライアントにレスポンス
   - ミス → 3へ
3. Feed Service → PostgreSQL: 動画クエリ実行
4. Feed Service → Redis: 結果をキャッシュ (TTL: 5分)
5. Feed Service → クライアント: レスポンス返却
```

## セキュリティ

### 認証・認可

**JWT トークン**:
- アルゴリズム: HS256
- 有効期限: 7日
- ペイロード: { userId, email }

**パスワード**:
- bcrypt (12 rounds)

### ネットワークセキュリティ

**セキュリティグループ**:
- ALB: 80, 443 (インターネット)
- EKS Nodes: ALBからのみ
- RDS: EKS Nodesからのみ (5432)
- Redis: EKS Nodesからのみ (6379)

**VPC**:
- プライベートサブネット: データベース、キャッシュ、EKS
- パブリックサブネット: ALB、NAT Gateway

### データ保護

- **at-rest暗号化**: RDS, S3, ElastiCache
- **in-transit暗号化**: TLS/SSL
- **S3バケット**: パブリックアクセスブロック有効

## モニタリング・ロギング

### メトリクス

**CloudWatch Metrics**:
- CPU使用率
- メモリ使用率
- リクエスト数
- レスポンスタイム
- エラー率

**アラート**:
- CPU > 80%
- メモリ > 85%
- エラー率 > 5%
- レスポンスタイム > 1秒

### ログ

**CloudWatch Logs**:
- アプリケーションログ (JSON形式)
- EKS Control Plane ログ
- VPCフローログ

**ログレベル**:
- Production: INFO
- Development: DEBUG

## パフォーマンス最適化

### データベース

**インデックス**:
- `users`: email, username
- `videos`: userId, status, publishedAt
- `likes`: userId, videoId (複合ユニーク)
- `comments`: videoId, createdAt
- `follows`: followerId, followingId (複合ユニーク)

**クエリ最適化**:
- `SELECT` に必要なカラムのみ指定
- `JOIN` の最小化
- リードレプリカ活用

### キャッシング戦略

**Redis**:
- セッション (TTL: 7日)
- トレンディングフィード (TTL: 5分)

**CloudFront**:
- 動画 (TTL: 1年)
- サムネイル (TTL: 1日)

### 非同期処理

**SQS + Worker**:
- 動画エンコーディング
- サムネイル生成
- 通知送信

## ディザスタリカバリ

### バックアップ

**RDS**:
- 自動バックアップ: 7日間
- スナップショット: 手動作成可能

**S3**:
- バージョニング: 有効
- クロスリージョンレプリケーション: オプション

### 復旧手順

1. RDSスナップショットから復元
2. S3バケットからオブジェクト復元
3. EKSクラスター再作成
4. アプリケーション再デプロイ

**目標**:
- RTO (Recovery Time Objective): 4時間
- RPO (Recovery Point Objective): 1時間

## スケーラビリティ計画

### 100万人対応

**想定負荷**:
- アクティブユーザー: 100万人
- 同時接続: 10万人
- 動画アップロード: 1万本/日
- 動画視聴: 100万回/日

**スケーリング戦略**:
1. HPAによる自動スケール
2. データベースのリードレプリカ増設
3. Redisクラスター化
4. CloudFrontによる配信最適化

**コスト見積もり** (月額):
- EKS: $500 (クラスター) + $1,500 (ノード)
- RDS: $1,000
- ElastiCache: $300
- S3: $500 (100TB)
- CloudFront: $1,000
- SQS: $100
- **合計**: 約 $4,900/月

## 将来の拡張

1. **機械学習レコメンド**: SageMakerで動画推薦
2. **リアルタイム通知**: WebSocket, SNS
3. **動画分析**: QuickSightでアナリティクス
4. **CDNエッジコンピューティング**: Lambda@Edge
5. **グローバル展開**: マルチリージョン対応
