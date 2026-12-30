This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## 本番公開・運用時のセキュリティ設定チェックリスト

インターネットへ公開・運用する際は、次の設定もあわせて確認してください。

1. **Firebase Firestore ルールの反映**
   - リポジトリの `firestore.rules` の内容を、Firebase コンソールの「Firestore Database → ルール」に貼り付けて公開してください。
   - 自分専用・家族専用に限定したい場合は、`firestore.rules` 内の `isOwner(userId)` のコメントに従って許可するUIDを追加してください。
2. **Firebase 公開APIキーの制限と予算アラート（無料枠保護）**
   - Google Cloud Console の「APIとサービス → 認証情報」で、`NEXT_PUBLIC_FIREBASE_API_KEY` に該当するキーの「ウェブサイトの制限（HTTPリファラー）」を設定し、ご自身の公開URL（例：`https://your-app.vercel.app/*`）からのみ利用できるようにしてください。
   - Firebase / Google Cloud の「お支払い → 予算とアラート」で、無料枠を超える前に通知が届くアラートを設定しておくと安心です。
3. **環境変数の設定（Vercel 等）**
   - `UNLIMITED_ARCHIVE_SECRET_CODE`：無制限モード解除用のコード（12文字以上の推測されにくい文字列を推奨）。
   - `UNLIMITED_UNLOCK_CAPABILITY_TOKEN`：`.env.local` に設定されたサーバー専用の確認用トークン（同じ値を公開サーバーの環境変数にも設定してください）。
4. **Google スプレッドシート連携（GAS）**
   - `gas-bridge/設定手順.md` の手順に従い、必ず**新しいGASプロジェクト**に `gas-bridge/StockSyncBridge.gs` を貼り付け、12文字以上の合言葉で新バージョンをデプロイしてください。
5. **定期的な点検コマンド**
   - 動作確認テスト：`npm test`
   - 使用している外部部品の脆弱性チェック（インターネット接続のある環境で定期実行）：`npm audit`

