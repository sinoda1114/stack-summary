# stack-summary

メモから技術を抽出し、自分の stack の全体図にする。

本番へ出すときは `npm run deploy` を使う。先に `vite build` し、生成された資産を配信する。`wrangler deploy` だけだと `client-shell/index.html` が載り、`/src/client/main.tsx` は HTML になる。

- [要件定義](docs/01_REQUIREMENTS.md)
- [仕様](docs/02_SPECIFICATION.md)
- [ストラクチャ](docs/03_STRUCTURE.md)
