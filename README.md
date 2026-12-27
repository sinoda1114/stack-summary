# stack-summary

メモから技術を抽出し、自分の stack の全体図にする。

## 本番へ出す

1. 新しい migration があれば、先に本番の D1 へ適用する。

   ```bash
   npx wrangler d1 migrations list DB --remote
   WRANGLER_LOG=warn WRANGLER_WRITE_LOGS=false npx wrangler d1 export DB --remote --output ~/stack-summary-backup.sql
   npx wrangler d1 migrations apply DB --remote
   ```

   適用の前に、上のとおりバックアップを取る。メモの本文が入るので、このリポジトリの外に置く。先頭の 2 つの設定は、1 時間だけ誰でもバックアップを取れる URL を、画面とログに残さないために付ける。

2. `npm run deploy` を使う。

順番を逆にすると、新しいコードがまだ無い列を読み、全体図が開かなくなる。`npm run deploy` は、未適用の migration があるか一覧を読めなければ、何も配信せずに止まる。

`npm run deploy` は `vite build` をしてから、生成された資産を配信する。`wrangler deploy` だけだと `client-shell/index.html` が載り、`/src/client/main.tsx` は HTML になる。

## 文書

- [要件定義](docs/01_REQUIREMENTS.md)
- [仕様](docs/02_SPECIFICATION.md)
- [ストラクチャ](docs/03_STRUCTURE.md)
