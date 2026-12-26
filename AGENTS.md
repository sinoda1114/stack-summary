<!-- sweeper（sinoda1114/ci-standard）が配布した骨格。自由に編集してよい（sweeper は無いときに置くだけで、以後は触らない） -->
# AGENTS.md — AI エージェント向けプロジェクト指示

Claude Code / Codex / Cursor 共通の入口です。運用ルールの詳細は作者のグローバル設定にあり、
ここには他ツールでも守れる最小限の要約と、このリポ固有の値だけを置きます。
この骨格より前からある指示ファイル（`CLAUDE.md` `.cursorrules` 等）に固有の内容がある場合は、そちらを正とします（この骨格は後から自動で置かれたものです。同時に置かれた骨格の `CLAUDE.md` はこのファイルを指すだけです）。

## 運用ルール（要約）

- 既定ブランチ（`origin/HEAD`。多くは main）に直接 commit / push しない。`feat|fix|chore/<topic>` ブランチ → PR → squash マージ。
- ブランチは `git fetch origin` の後に既定ブランチ（`origin/HEAD`）起点で切る。並行作業は 1 エージェント = 1 worktree。
- 計画・設計・テスト・検証・レビューの進め方は作者のグローバル設定（pstack）に従う。他ツールでは、テストで振る舞いを固めてから実装し、push 前に差分のレビューを通す。
- CI がある場合は緑になってからマージする。デプロイがある場合は git 駆動（既定ブランチへのマージ = 本番）で、手動デプロイしない。
- タスクと PR の状態は GitHub（Issue / Project / `gh pr view`）を正とし、記憶で語らない。
- 検証は AI 自身が実行して PASS / FAIL を示す。ユーザーをテスターにしない。
- lockfile をコミットし、依存は lockfile どおりに入れる（`npm ci` / `pnpm install --frozen-lockfile` / `uv sync --frozen` 等）。秘密情報をログ・出力・コミットに出さない。

## このプロジェクト固有の値

| 項目 | 値 |
|---|---|
| 目的 | メモから技術を抽出し、自分の stack の全体図にする（`docs/01_REQUIREMENTS.md`） |
| 技術スタック | Cloudflare Workers（Hono、D1、Workflows、Workers AI）、React、Mantine、Vite、Vitest |
| デプロイ先 / 本番 URL | Cloudflare Workers / https://stack-summary.sinoda.workers.dev 。main へのマージでは反映されず、手元の `npm run deploy` と D1 のマイグレーションで出す |
| タスク管理（Project 板） | GitHub の Issue と PR |

## ローカルのテストとビルド

Claude Code、Grok、Codex、Threadbear は、このリポジトリのテストに
`npm test`、ビルドに `npm run build` を使う。macOS ではこれらが
Python 3 とユーザー単位のファイルロックを使い、ワークツリーをまたいで
同時に1件だけ実行する。待機の表示が出たら同じコマンドの完了を待つ。
Vitest は各設定で最大2ワーカー。ローカルの検証には `npm run deploy` を使わない。
