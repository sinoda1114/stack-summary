# 02. 仕様書

- 対象: stack-summary
- 作成日: 2026-10-10
- 改訂: 2026-10-10（仕様レビュー判定の「直す」5点と「決めた一文」を手順にした。利用枠・文字数上限・Workflows は仮値。Gemini のモデルは軽い処理と重い処理に分け、どちらも仮値）
- 関連文書: [01_REQUIREMENTS.md](01_REQUIREMENTS.md) / [03_STRUCTURE.md](03_STRUCTURE.md)

## 1. アーキテクチャ

```
ブラウザ（PC / スマホ）
   │  Cloudflare Access（Google 等でログイン、本人のメールのみ許可）
   ▼
┌──────────────────── Cloudflare Workers（1 つの Worker）────────────────────┐
│  静的配信: React + Mantine の画面（PWA）                                    │
│  fetch: /api/*  Hono の JSON API（JWT が無ければ 403）                      │
│         POST /api/imports ──▶ Workflow を起動                               │
│  Workflow: 取り込み処理（分割 → 保存 → 抽出 → 照合 → 分類）                  │
│            インスタンスの論理 ID は imports.id。各ステップは自然キーの upsert │
└───────────────┬──────────────────────────────────┬─────────────────────────┘
                ▼                                  ▼
           D1 (SQLite)                    Claude API / Workers AI（構造化出力）
```

| 要素 | 技術 | 役割 |
| --- | --- | --- |
| 実行基盤 | Cloudflare Workers | 画面・API・取り込み処理を 1 つの Worker で担う |
| 認証 | Cloudflare Access + Worker での JWT 検証（`jose`） | 本人だけを通す。JWT か `OWNER_EMAIL` が無ければ 403 |
| API | Hono | ルーティング、入力検証。ルートは資源ごとにファイルを分ける |
| 入力検証 | Zod | 画面・API・Gemini 出力で共通のスキーマ |
| 取り込み処理 | Cloudflare Workflows（仮） | ステップごとの再試行と進み具合の記録。仮の見積もりは 1 日 3000 ステップ、呼び出しあたり CPU 10 ミリ秒。Queues の代替は作らない |
| AI | Workers AI（Clef-flash）。生成は Claude API（`@anthropic-ai/sdk`）で行い、Workers AI と Gemini API（`@google/genai`）に切り替えられる | 生成モデルはメモ分割、技術抽出、関係の候補、問い合わせの答え、分類（Claude のとき）。Clef は完全一致しない名寄せと、ほかの担当のときの分類 |
| データ | D1 | 原文・メモ・技術・分類・好み |
| 画面 | React + Mantine | 全体図・詳細・取り込み・管理 |
| ビルド | Vite + `@cloudflare/vite-plugin` | 画面と Worker をまとめてビルド |

段階 1 は Worker の土台と Access JWT だけを置いた。段階 2 は D1 のマイグレーションと大分類 9 個の初期投入までである。Gemini、画面、取り込み Workflow はまだ作らない。

## 2. 設定値

| 名前 | 種別 | 内容 |
| --- | --- | --- |
| `GENERATION_PROVIDER` | var | 生成の担当。`workers-ai`、`claude`、`gemini` のどれか。それ以外は設定なしとして扱う（§6.8） |
| `WORKERS_AI_MODEL_LIGHT` | var | Workers AI で生成するときの軽い処理のモデル名。仮値は `@cf/meta/llama-4-scout-17b-16e-instruct`。技術名の抽出と、問い合わせの答えの文。コードに埋め込まない |
| `WORKERS_AI_MODEL_HEAVY` | var | Workers AI で生成するときの重い処理のモデル名。仮値は `@cf/deepseek-ai/deepseek-v4.1-flash-1214`。メモの範囲、題、日付を決める。コードに埋め込まない |
| `CLAUDE` | binding | Claude API を呼ぶ `federated_credentials` の束ね。Cloudflare が短期のトークンを付けるので、API キーは発行しない。`GENERATION_PROVIDER` が `claude` のときだけ要る。識別子は手元の `.env.local` に書く（§6.8） |
| `CLAUDE_MODEL_LIGHT` | var | Claude で生成するときの軽い処理のモデル名。仮値は `claude-haiku-5-5` |
| `CLAUDE_MODEL_HEAVY` | var | Claude で生成するときの重い処理のモデル名。仮値は `claude-sonnet-5-6` |
| `CLAUDE_MODEL_CLASSIFY` | var | Claude で技術を分類するときのモデル名。仮値は `claude-sonnet-5-6` |
| `GEMINI_API_KEY` | secret | Gemini の API キー。`GENERATION_PROVIDER` が `gemini` のときだけ要る。デプロイの必須 secret にはしない |
| `GEMINI_MODEL_LIGHT` | var | Gemini で生成するときの軽い処理のモデル名。仮値は `gemini-flash-lite-latest` |
| `GEMINI_MODEL_HEAVY` | var | Gemini で生成するときの重い処理のモデル名。仮値は `gemini-flash-latest` |
| `ACCESS_TEAM_DOMAIN` | var | `https://<team>.cloudflareaccess.com`。末尾スラッシュは付けない |
| `ACCESS_AUD` | var | Access アプリケーションの AUD タグ |
| `OWNER_EMAIL` | secret | 利用者本人のメールアドレス。リポジトリに書かない |
| `APP_ORIGIN` | var | 公開 URL（workers.dev） |
| `INQUIRY_LIMIT` / `IMPORT_LIMIT` | binding | AI を呼ぶ入口の回数の上限（Cloudflare の Rate Limiting）。質問は 1 分に 20 回、取り込みと再処理は合わせて 1 分に 10 回。超えたら 429（`rate_limited`）。数えるのは Cloudflare の拠点ごとで、おおよその上限である。1 日や 1 か月の費用の上限にはならないので、費用は Claude Console で決める |
| `IMPORT_MAX_CHARS` | var | 仮として 50000。空、または超えた取り込みは 400 |

指示文の版は環境変数にしない。記録する値は各ファイルの定数（`split.v2`、`extract.v1`、`classify.v1`）であり、環境変数の文字列では文面を選ばない。

`wrangler` の設定で `workers_dev = true`、`preview_urls = false` とする。公開先は workers.dev とする。`preview_urls` は到達経路を狭めるだけで、認証の代わりにはしない。JWT が無い `/api` は 403 にする。`OWNER_EMAIL` が空、またはバインディングが無いときも 403 にする（NFR-01）。

## 3. 状態と区分

### 3.1 好み（`techs.status`）

| 値 | 画面表示 | 色（Mantine） |
| --- | --- | --- |
| `adopted` | 採用中 | `teal` |
| `want_to_try` | 試したい | `blue` |
| `watching` | 様子見 | `yellow` |
| `rejected` | 見送り | `gray` |
| `unrated` | 未評価 | 枠線のみ |

状態の出所は `techs.status_by`、理由の出所は `techs.reason_by`。値は `user` または `model`。

上の名前は初期値で、利用者が変えられる。名前とアイコンは `tech_statuses`（`id` `name` `icon` `sort_order`）に置く。未評価は「付けていない」ことなので行を持たず、名前も変えない。アイコンは `src/shared/statuses.ts` の 16 種から選ぶ。

利用者が足した状態は `techs.own_status` に id を入れ、その間 `techs.status` は `unrated` にする。技術の状態は、いつも `COALESCE(own_status, status)` で読む（`src/worker/db/statuses.ts`）。`status` の CHECK を広げないのは、SQLite ではテーブルの作り直しが要り、`techs` を消すと外部キーでつながる行まで消えるためである。足した状態を消すと、`own_status` は NULL になり、技術は未評価に戻る。もとの列の意味を変えないので、アプリを前の版に戻しても、はじめからある状態はそのまま読める。

### 3.1.1 スター（`techs.stars`）

評価の強さで、0 から 5。0 は付けていない。利用者だけが付けるので、出所は持たない（FR-49）。状態とは別に持つ。スターだけを変えても、`updated_at` は変えない。

背景の 5 色は `src/client/starColor.ts` の 1 か所に置く。その上の文字は、背景との明暗の比が 4.5 以上になる方（黒か白）を計算で選ぶ。4 までは黒、5 は白になる。状態のアイコンも、比が 4.5 に届かない段階では名前と同じ色にする。

### 3.2 関係（`memo_techs.relation`）

| 値 | 意味 | 技術として登録するか |
| --- | --- | --- |
| `subject` | メモの主題 | する |
| `comparison` | 主題と比べている対象 | する |
| `mention` | ついでに名前が出ただけ | しない（`memo_mentions` に記録） |

1 つのメモと 1 つの技術の関係は 1 つだけである。

### 3.3 取り込み（`imports.status`）

`queued` → `processing` → `done` / `failed`。終端まで失敗したときは必ず `failed` と `error` を書く。`failed` は再処理で `queued` に戻る。

### 3.4 出所

`user` は利用者の操作、`model` は Gemini または取り込み処理が書いた行である。再処理が置き換えてよいのは `model` だけである。

## 4. データ構造（D1）

> 段階 2 で `migrations/0001_init.sql` として確定した。大分類 9 個の初期行もそのファイルに入れる。
>
> D1 の外部キーは既定で有効である。接続のたびに `PRAGMA foreign_keys` を付ける確認は要らない。

```sql
-- 原文（常に保存。取り込みの同一性は raw_hash）
CREATE TABLE imports (
  id            TEXT PRIMARY KEY,
  raw_text      TEXT NOT NULL,
  raw_hash      TEXT NOT NULL UNIQUE,
  source_label  TEXT,
  status        TEXT NOT NULL CHECK (status IN ('queued','processing','done','failed')),
  memo_count    INTEGER NOT NULL DEFAULT 0,
  skipped_count INTEGER NOT NULL DEFAULT 0,
  error         TEXT,
  created_at    TEXT NOT NULL,
  updated_at    TEXT NOT NULL
);

CREATE TABLE memos (
  id           TEXT PRIMARY KEY,
  import_id    TEXT NOT NULL REFERENCES imports(id),
  title        TEXT NOT NULL,
  body         TEXT NOT NULL,
  url_set_hash TEXT,
  memo_date    TEXT,
  created_at   TEXT NOT NULL
);

-- 本文があるメモの自然キー。URL だけのメモは url_set_hash 側で同一にする
CREATE UNIQUE INDEX idx_memos_import_body
  ON memos (import_id, body)
  WHERE url_set_hash IS NULL;

CREATE UNIQUE INDEX idx_memos_url_set
  ON memos (url_set_hash)
  WHERE url_set_hash IS NOT NULL;

CREATE TABLE memo_urls (
  memo_id  TEXT NOT NULL REFERENCES memos(id) ON DELETE CASCADE,
  url      TEXT NOT NULL,
  PRIMARY KEY (memo_id, url)
);
CREATE INDEX idx_memo_urls_url ON memo_urls (url);

-- 本文が違い、URL が重なるメモ。重複にはしない（FR-05）
CREATE TABLE memo_similars (
  memo_id         TEXT NOT NULL REFERENCES memos(id) ON DELETE CASCADE,
  similar_memo_id TEXT NOT NULL REFERENCES memos(id) ON DELETE CASCADE,
  PRIMARY KEY (memo_id, similar_memo_id),
  CHECK (memo_id <> similar_memo_id)
);

CREATE TABLE categories (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  sort_order  INTEGER NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE subcategories (
  id           TEXT PRIMARY KEY,
  category_id  TEXT NOT NULL REFERENCES categories(id),
  name         TEXT NOT NULL,
  sort_order   INTEGER NOT NULL,
  created_by   TEXT NOT NULL CHECK (created_by IN ('ai','user')),
  reviewed     INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT NOT NULL,
  UNIQUE (category_id, name)
);

CREATE TABLE techs (
  id               TEXT PRIMARY KEY,
  name             TEXT NOT NULL,
  name_key         TEXT NOT NULL UNIQUE,
  category_id      TEXT REFERENCES categories(id),
  status           TEXT NOT NULL DEFAULT 'unrated'
                   CHECK (status IN ('adopted','want_to_try','watching','rejected','unrated')),
  status_by        TEXT NOT NULL DEFAULT 'model' CHECK (status_by IN ('user','model')),
  reason           TEXT,
  reason_by        TEXT CHECK (reason_by IS NULL OR reason_by IN ('user','model')),
  site_url         TEXT,
  classified_by    TEXT CHECK (classified_by IS NULL OR classified_by IN ('user','model')),
  stars            INTEGER NOT NULL DEFAULT 0 CHECK (stars BETWEEN 0 AND 5),
  own_status       TEXT REFERENCES tech_statuses(id) ON DELETE SET NULL,
  prompt_version   TEXT,
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  CHECK (reason IS NULL OR reason_by IS NOT NULL)
);

CREATE TABLE tech_aliases (
  alias_key  TEXT PRIMARY KEY,
  alias      TEXT NOT NULL,
  tech_id    TEXT NOT NULL REFERENCES techs(id) ON DELETE CASCADE,
  source     TEXT NOT NULL CHECK (source IN ('user','model'))
);

CREATE TABLE memo_techs (
  memo_id   TEXT NOT NULL REFERENCES memos(id) ON DELETE CASCADE,
  tech_id   TEXT NOT NULL REFERENCES techs(id) ON DELETE CASCADE,
  relation  TEXT NOT NULL CHECK (relation IN ('subject','comparison')),
  PRIMARY KEY (memo_id, tech_id)
);

CREATE TABLE memo_mentions (
  memo_id  TEXT NOT NULL REFERENCES memos(id) ON DELETE CASCADE,
  name     TEXT NOT NULL,
  PRIMARY KEY (memo_id, name)
);

-- 消した技術の名前と別名。取り込みは、ここにある名前を技術として作らず、言及に留める（FR-47）
CREATE TABLE skipped_tech_names (
  name_key    TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE TABLE tags (
  id        TEXT PRIMARY KEY,
  name      TEXT NOT NULL,
  kind      TEXT NOT NULL CHECK (kind IN ('topic','vendor','project')),
  name_key  TEXT,
  UNIQUE (kind, name)
);

CREATE TABLE tech_tags (
  tech_id  TEXT NOT NULL REFERENCES techs(id) ON DELETE CASCADE,
  tag_id   TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  source   TEXT NOT NULL CHECK (source IN ('user','model')),
  PRIMARY KEY (tech_id, tag_id)
);

CREATE TABLE memo_tags (
  memo_id  TEXT NOT NULL REFERENCES memos(id) ON DELETE CASCADE,
  tag_id   TEXT NOT NULL REFERENCES tags(id) ON DELETE CASCADE,
  source   TEXT NOT NULL CHECK (source IN ('user','model')),
  PRIMARY KEY (memo_id, tag_id)
);

CREATE TABLE tech_subcategories (
  tech_id         TEXT NOT NULL REFERENCES techs(id) ON DELETE CASCADE,
  subcategory_id  TEXT NOT NULL REFERENCES subcategories(id) ON DELETE CASCADE,
  PRIMARY KEY (tech_id, subcategory_id)
);

CREATE TABLE tech_relations (
  from_tech_id  TEXT NOT NULL REFERENCES techs(id) ON DELETE CASCADE,
  to_tech_id    TEXT NOT NULL REFERENCES techs(id) ON DELETE CASCADE,
  kind          TEXT NOT NULL CHECK (kind IN ('runs_on','depends_on','related')),
  PRIMARY KEY (from_tech_id, to_tech_id),
  CHECK (from_tech_id <> to_tech_id)
);
```

- 大分類は `migrations/0001_init.sql` で 9 個を入れ、`migrations/0003_category_system.sql` で 15 個と小分類 150 個にする（FR-21）。0003 は 0001 の 9 個の ID を残し、技術の行には触れない。
- `migrations/0007_tech_site_url.sql` で、公式サイトの URL `techs.site_url` を足す。NULL はまだ分からない技術。
- `migrations/0004_subcategory_review.sql` で、技術が残っていない「会社・団体・製品群」をなくし、「Git ホスティング」を「GitHub とその代替」に、「外部サービスとの連携」を「MCP・スキルの中継」に改名し、「AI 向けプログラミング言語」「形式検証」「アクセス解析」を足して、小分類を 152 個にする。会社や団体の名前も、何をするものかで置く。
- `migrations/0006_taxonomy_review.sql` で、大分類 2 個と小分類 10 個を改名し、大分類と小分類を性質の近い順に並べ直す。「ログ」を「監視・ログ・エラー追跡」にまとめ、「VPS・クラウド基盤」を足し、「画面の書き方の記法」をフロントエンドへ移し、画面で消された「プログラミング言語」を戻す。小分類は 152 個のままである。
- `migrations/0011_e2e_test_name.sql` で、「ブラウザのテスト・操作」を「E2E テスト」に改名し、AI がブラウザや画面を操作する道具の置き場「コンピュータユース」をその後ろに足す。小分類は 153 個になる。
- `migrations/0012_computer_use_name.sql` で、「コンピュータユース」を「Computer Use」に改名する。
- `migrations/0013_subcategory_names.sql` で、よく知られた技術を消したあとの中身に名前を合わせる。「リレーショナル DB」を「SQLite 系」に、「分散 SQL」を「分散 SQL(NewSQL)」に、「ホスティング・サーバーレス」を「アプリのホスティング」に、「自分で動かすホスティング」を「セルフホスト」に、「お試し公開」を「静的サイトの公開」に改名する。「CMS」は「サイト制作・CMS」にまとめ、空の「NoSQL」を消す。小分類は 151 個になる。
- `migrations/0014_subcategory_split.sql` で、性質の違う技術が混ざっていた小分類を分ける。「画像・デザイン」を「UI デザインツール」に改名して「デザインの実例集」「画像・素材づくり」を足す。「複数エージェントの管理」を「並列エージェントの作業環境」に改名して「クラウドで任せるエージェント群」「人とエージェントの共同作業」「Software Factory」を足す。「エージェント開発キット」を「AI の SDK・ライブラリ」に改名して「エージェントのフレームワーク」を足す。「エージェントに持たせる道具」を「エージェント用ツール」に、「性能の比較」を「AI ベンチマーク」に改名する。「画面の書き方の記法」は「画面の設計・書き方」にまとめ、空の「認証の規格」「監査・規制の基準」「文脈の渡し方」「開発の用語」「設計の考え方」を消す。小分類は 151 個のまま。技術の移動は migration では行わない。
- `migrations/0015_replaceable_taxonomy.sql` で、小分類を「それを外したら、代わりに何を入れるか」だけで分け直す。大分類は「UI 部品・描画」「デザイン・映像」を足し、「外部サービス・API」をなくして 16 個、小分類は 33 個を足し、13 個を消して 171 個にする。小分類の ID は大分類が変わっても変えない（例: `frontend.ui` は「UI 部品・描画」、`external-api.payment` は「バックエンド・組み込む機能」にある）。役目を終えた小分類と「外部サービス・API」は、技術が残っている間は消さない。並びは案の順にそろえるので、画面で並べ替えた大分類と小分類の順は上書きする。技術の移動は migration では行わない。
- `memos.body` は表示用である。リンクを除いた文字列のハッシュ列は置かない（FR-04）。
- 未分類は `techs.category_id` が NULL のときである。小分類は `tech_subcategories` に複数置ける。別の大分類の小分類にも置ける。小分類があるとき、`category_id` は置いてある小分類のどれかの大分類である。置き場所を変えて食い違ったら、残った小分類の大分類に直す（`settleCategories`、FR-20）。
- `tech_subcategories.sort_order` は、利用者が並べた小分類の中での順である。NULL はまだ並べていない技術で、並べた技術の後ろに自動の順で出す。状態を変えても、並べた順は変わらない（FR-46）。
- 技術同士の関係は `tech_relations` の 1 行である。同じ 2 技術の組は 1 つで、逆向きの行は置かない。自分から自分は置かない。
- 正式名は `name_key` で一意にする。`name_key` は §6.4 の別名キーと同じ正規化である。正式名と同じキーを `tech_aliases` にも入れ、照合は常に `alias_key` で行う（FR-12）。
- `locked` 列は置かない。確定は出所が `user` であることである。

### 4.1 自然キー

| 対象 | 自然キー | upsert の意味 |
| --- | --- | --- |
| 取り込み | `imports.raw_hash` | 一致する原文は新しい行を作らない |
| 本文があるメモ | `(import_id, body)` | 同じ取り込みの同じ表示断片は 1 行 |
| URL だけのメモ | `url_set_hash` | URL の集合が同じメモは 1 行 |
| 技術 | `techs.name_key` | 正規化して同じ正式名は 1 行 |
| 別名 | `tech_aliases.alias_key` | 正規化して同じ呼び方は 1 行 |
| メモと技術 | `(memo_id, tech_id)` | 役割は 1 つ |
| タグ | `(kind, name)` と `(kind, name_key)` | 表示名と、正規化した印で 1 行。`name_key` は NFKC、空白の畳み、小文字 |
| 技術と小分類 | `(tech_id, subcategory_id)` | 同じ小分類は 1 行 |
| 技術の関係 | `(from_tech_id, to_tech_id)` と無向の組 | 同じ 2 技術は 1 行 |
| 技術タグ / メモタグ | 複合主キー | 同じタグは 1 行。出所が `user` の行は残す |
| 小分類 | `(category_id, name)` | 新設は衝突時に既存行を使う |

モデルの行を置き換える処理は、1 つの `db.batch()` に入れる。

## 5. 認証

1. Cloudflare Access のアプリケーションを独自ドメインに設定し、許可するのは `OWNER_EMAIL` だけにする。
2. `/api` のリクエストは `Cf-Access-Jwt-Assertion` ヘッダーの JWT を検証する。ヘッダーが無い、空、検証に失敗したリクエストは 403 にする。欠落を本人のメールへ読み替えない。
3. 検証は `jose` の `jwtVerify` で行う。公開鍵は `ACCESS_TEAM_DOMAIN/cdn-cgi/access/certs` から取り、コードに埋め込まない。次をすべて満たすこと。
   - 署名が Access の公開鍵と合う（アルゴリズムは RS256）
   - `iss` が `ACCESS_TEAM_DOMAIN` と一致する
   - `aud` が `ACCESS_AUD` と一致する
   - `exp` があり、検証時点で期限を過ぎていない
   - `email` があり、`OWNER_EMAIL` と小文字で一致する
4. 認証の判定は次の一つだけである。
   - `OWNER_EMAIL` が空、またはバインディングが無い: 403 にする。`PREVIEW_OPEN` が `1` でも通さない。
   - `OWNER_EMAIL` があり、`ACCESS_TEAM_DOMAIN` と `ACCESS_AUD` が有効: JWT を検証する。`PREVIEW_OPEN` が `1` でもスキップしない。
   - `OWNER_EMAIL` があり、チームドメインまたは AUD が空・不正: `PREVIEW_OPEN` が文字列 `1` のときだけ認証をスキップする。それ以外は 403 にする。
5. 失敗の応答本文に、検証ライブラリのメッセージは出さない。共通の形で `forbidden` を返す。
6. 状態を変える API（POST / PATCH / DELETE）は、`Origin` が `APP_ORIGIN` と一致することも確認する。段階 1 には状態を変える API が無いため、この確認は最初の更新 API の段階で足す。
7. 固定ユーザー（JWT が無くても特定のメールの本人として通す分岐）は、本番の Worker に入れない。`PREVIEW_OPEN` によるスキップは本人への読み替えではない。本番エントリ `src/worker/index.ts` から辿るモジュールに、固定ユーザーの分岐を書かない。ローカル用の固定ユーザーを後から足す場合も、本番エントリのモジュールグラフの外に置く。

## 6. 取り込み処理（Workflow）

### 6.1 入口

`POST /api/imports` は本文 `{ text, sourceLabel? }` を受け取る。

1. `text` が空、または `IMPORT_MAX_CHARS` を超えたら 400 を返す。超えたときは分けて貼るよう表示する。仮の上限は 50000 文字である。
2. §6.2 で原文を正規化し、SHA-256 を `raw_hash` にする。
3. 同じ `raw_hash` の `imports` があれば、200 でその行を返す。Workflow は起動しない。Gemini は呼ばない。
4. 無ければ `imports` を `queued` で挿入し、Workflow を起動して 202 を返す。初回の Workflow インスタンス ID は `imports.id` である。パラメータの `importId` も `imports.id` である。同じ原文の同時挿入で一意制約に当たったときは、既存行を 200 で返す。Workflow の起動に失敗したときは行を消さず、原文を残し、`status` を `failed`、`error` を書いて 500 を返す。

### 6.2 原文の正規化

リンク表記は除かない。手順は次のとおり。

1. Unicode NFKC にする。
2. CRLF と CR を LF にする。
3. 各行の行末空白を除く。
4. 3 つ以上連続する LF を、LF 2 つにする。
5. 先頭と末尾の空白を除く。
6. UTF-8 バイト列の SHA-256 を、16 進小文字で `raw_hash` にする。

### 6.3 ステップ

各 `step.do` は再試行上限を 3 回と明示する（`retries.limit: 3`、遅延は指数バックオフ）。未設定の既定 5 回には頼らない。コミット後に応答だけが失われて同じステップが再実行されても、§4.1 の upsert で行は増えない。

再試行を使い切り、または不正な JSON を 1 回再試行したあとも不正なときは、その場で `imports.status = 'failed'` と `error` を書いて終える。失敗を書かずに終了しない。

仮: 取り込みは Cloudflare Workflows を使う。見込む上限は 1 日 3000 ステップ、呼び出しあたり CPU 10 ミリ秒。Queues の代替は作らない。

| ステップ | 処理 | 生成モデル |
| --- | --- | --- |
| 1. 分割 | 原文を約 2000 字（仮）ずつ、区切りごとに 1 ステップでメモ単位に分ける。技術メモでないものは件数だけ数える（§6.8）。モデルは行の範囲、題、日付だけを返し、本文は原文からそのまま切り出す（§6.8）。URL は本文から取る | 使う |
| 2. 保存 | §6.5 でメモを upsert する。本文があるメモは `(import_id, body)`、URL だけのメモは `url_set_hash`。リンクを除いたハッシュでは飛ばさない。URL が既存メモと重なり、同一メモでなければ `memo_similars` に記録する | 使わない |
| 3. 抽出 | メモ 1 件ごとに、名前、関係、別名候補、タグを出す。タグは、いま技術に付いているタグの名前を渡し、その中から選ばせる。既存技術の ID も、全技術の一覧も渡さない | 使う |
| 4. 照合 | 完全一致の別名キーは D1 の一意制約と 1 つの `batch()`。近い候補があるときだけ Clef が、その候補の 1 つか新しい技術かを選ぶ。候補が無ければ新規（状態は `unrated`、出所は `model`、小分類は NULL）。ただし正式名のキーが `skipped_tech_names` にあれば、近い候補も見ず、新規も作らず、言及にする。新機能は親の名前で照合し、そのメモを親の `memo_techs` にする。言及は `memo_mentions` へ。モデル行の置換は 1 つの `batch()` | 使わない |
| 5. 分類 | `classified_by` が `user` でない技術だけを分類器に渡す。既存の小分類か大分類から選び、どれも違えば未分類。新しい分類名は作らない。25 件ずつ 1 ステップにし、答えが形に合わない技術は前の分類のまま残して、取り込みの結果に名前を書く。扱いは §6.7 | 分類のモデル（担当が Claude のとき） |

### 6.4 別名キー

同一性はこの正規化だけが決める。正式名の `name_key` も同じ手順である。

1. Unicode NFKC にする。
2. 英字を、ロケールに依存せず小文字にする。
3. 空白（Unicode の空白）、アンダースコア、ハイフンを除く。
4. 残った文字列をキーにする。空になった候補は捨て、`imports.error` に残す。

「Workers」は `workers`、「Cloudflare Workers」は `cloudflareworkers` になる。この 2 つは、どちらかがもう一方の別名候補として返り、同じ `alias_key` に結ばれたときに 1 件になる（AC-03）。空白を除いただけでは同一にしない。抽出の指示文に、短い呼び方と製品の正式名は同じ技術の名前と別名候補として返す、と書く。

照合で既存の `alias_key` に当たったときは、新しい技術を作らない。当たらない名前と別名候補は、新規技術の正式名と別名（出所 `model`）にする。正式名のキーは `tech_aliases` にも入れる。完全一致が無く、既存の別名キーを含む呼び方があるときだけ、請求のやり直しの前に 1 回だけ Clef が候補から 1 つか新しい技術かを選ぶ。選んだ既存技術への別名の追加は、同じ `batch()` と一意制約で行う。Clef はその `batch()` を置き換えない。モデル別名とモデルタグを置き換えるのは、新規と、抽出した名前のキーが技術の正式名キーと一致するときだけである。別名キーだけが当たった呼び方と、近い一致で足した別名は、置き換えに入れない。再処理でその呼び方が完全一致になっても、正式名キーと違うときは置き換えない。候補が無いときは新規のままである。

### 6.5 URL だけのメモ

分割結果の本文が、URL と空白だけからなるとき、そのメモは URL だけである。

1. http と https だけを残す。
2. 各 URL の前後空白と、フラグメント（`#` 以降）を除く。
3. 重複を除いてソートする。
4. LF で連結した UTF-8 の SHA-256 を、16 進小文字で `url_set_hash` にする。

同じ `url_set_hash` のメモは 1 行である。本文があるメモも URL だけのメモも、URL が既存と 1 つでも重なり、同一メモではないときは重複にせず `memo_similars` へ書く（FR-05）。

### 6.6 新機能と格上げ

新機能は、抽出の指示で独立した名前にしない。モデルは親の製品名を `name` に返す。処理は返った `name` を §6.4 で照合し、そのメモを親技術の関連メモにする。`parent_tech_id` は置かない（FR-13）。

格上げ（`POST /api/mentions/promote` の `{ memoId, name }`）は完全一致の別名キーだけを見る。近い呼び方の Clef は使わない。既存の `alias_key` に当たればその技術を使い、当たらなければ新規を作る。そのメモとの関係がまだ無ければ `subject` で `memo_techs` に書く。すでに関係があれば、その関係を残す。成功したら `memo_mentions` のその `(memoId, name)` を消す。

### 6.7 分類器（差し替え可能）

```ts
interface Classifier {
  version: string;
  classify(input: {
    tech: { name: string; context: string };
    categories: { id: string; name: string }[];
    subcategories: { id: string; categoryId: string; name: string; examples: string[] }[];
  }): Promise<{
    categoryId: string | null;
    subcategories: (
      | { kind: "existing"; subcategoryId: string }
      | { kind: "new"; name: string }
    )[];
    confidence: number;
  }>;
}
```

戻りは提案である。大分類は 1 つ、小分類は複数である。処理側は次のときに未分類（`category_id = NULL`、小分類の行なし、`classified_by = NULL`）にする。

- `categoryId` が null、または渡した一覧に無い
- 提案した小分類が 1 つ以上あり、受理できた小分類が 0 である
- 小分類は、その大分類に属さない既存 ID を捨てる。新しい名前を NFKC し空白を除いた結果が、`その他`、`その他の技術`、`未分類`、`不明`、`other`、`others`、`misc`、`miscellaneous`、`uncategorized` のいずれかなら捨てる。同じ大分類の既存名に正規化で当たれば、その既存行を使う
- 大分類が受理でき、小分類の提案が空なら、大分類だけを書く
- 未分類になったときでも、すでに大分類がある技術の分類は変えない。後の取り込みや再処理で AI が決めきれなかっただけで、前の分類を消さないためである
- 小分類の提案が空で、受理した大分類が今と同じなら、すでに付いている小分類も消さない。別の大分類を受理したときは、そこへ移して小分類なしにする

小分類の新設は次の upsert に閉じ込める。衝突したときは既存行を使い、`created_by` と `reviewed` は変えない。

```sql
INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
VALUES (?, ?, ?, ?, 'ai', 0, ?)
ON CONFLICT (category_id, name) DO NOTHING;
```

- 取り込みの分類は、生成の担当が Claude のときは `CLAUDE_MODEL_CLASSIFY` のモデルに選ばせる `choiceClassifier`、それ以外は `clefClassifier`（`@cf/cloudflare/clef-flash`）である。どちらも質問は 1 つで、選択肢は既存の小分類、大分類だけ（`category.<大分類の ID>`）、`unclassified` である。小分類を選んだときの大分類はその親である。小分類の例には、利用者が分類した技術（`classified_by = 'user'`）を渡し、まだ無い小分類では `category-guidance.ts` の代表例を渡す。保存は `tech_subcategories` の行にし、選んだ 1 つを書く。利用者は後から複数付けられる。`geminiClassifier` は同じ `Classifier` の差し替え口として残す（FR-29）。どちらも新しい小分類名を作らない。記録する版は `classify-choice.v1/<モデル名>` と `clef-flash.v3` である。
- `choiceClassifier` には、メモの全文ではなく、技術の名前が出てくる行とその次の行（600 字まで）を渡す。登録名、そのメモでの呼び方、別名の候補のどれかが出てくる行を探し、別の語の一部より独立した語を先にとる。全文だとメモの話題に引かれるためである。一覧に無い ID は、出力の形（`enum`）で受け付けない。
- 実測（2026-12-25、大分類 15 個・小分類 150 個、本番から書き出した技術 438 件を 1 回ずつ。例には、測る技術を除いた正解を 5 件まで渡した）:

  | 選ばせ方 | 小分類の一致 | 大分類の一致 | 中央値 |
  | --- | --- | --- | --- |
  | Clef（抜粋） | 262/438（60%） | 338/438（77%） | 0.51 秒 |
  | Haiku 5.5（`choiceClassifier`） | 372/438（85%） | 392/438（89%） | 0.95 秒 |

  指示文を直すときに見ていない 318 件でも、Haiku は 267 件（84%）が一致した。メモの全文を渡した 120 件の比較では、Clef が 54 件、大分類を先に選ばせる 2 段階の Clef も 54 件だった。正解は Claude が下書きした置き場所で、どちらとも取れる技術を含む。利用者の例がそろう前は、一致がこれより低いことがある。
- モデルの比較（2026-12-25、同じ 120 件を 1 回ずつ、`effort` は `low`。指示を直すときに見た 120 件なので、高めに出ている）:

  | モデル | 小分類の一致 | はっきりした誤り | どちらとも取れる | 中央値 | 120 件の費用 |
  | --- | --- | --- | --- | --- | --- |
  | Haiku 5.5 | 108（90%） | 3 | 9 | 1.0 秒 | 0.12 ドル |
  | Sonnet 5.6 | 115（96%） | 2 | 3 | 1.2 秒 | 2.42 ドル |
  | Opus 5.6 | 114（95%） | 1 | 5 | 1.4 秒 | 4.83 ドル |

  利用者の分け方に最も近く、Opus の半分の費用で済む Sonnet にする。どちらとも取れるかは Claude が見て決めた。費用はトークン数と単価からの計算で、キャッシュが効いていないときの値である。入力のほとんどは毎回同じ一覧なので、指示の側に置いてキャッシュする。キャッシュは 5 分残り、同じ取り込みの 2 件目から効く。
- 選択のルール: 大分類は渡した一覧からしか選ばない（FR-22）。同じ小分類の技術同士が「どちらにするか」と比べられる関係になるよう選ぶ。合う小分類が無ければ大分類だけを付ける。どの大分類も違えば未分類にし、新しい小分類は作らない。「その他」のような寄せ集めは選ばない（FR-24）。
- 確信度の数値だけでは未分類にしない。分布を見るまでは、取り込みの拒否条件にもしない（03 §4 段階 5）。
- 新規行の出所は `model`。`prompt_version` を記録する（NFR-08）。`classified_by = 'user'` の技術は、このステップで小分類を変えない。

### 6.8 生成モデルの呼び出し

生成の担当は `GENERATION_PROVIDER` で選ぶ。いまは `claude` である。この文書で Gemini が行うと書いた生成は、選ばれている担当が行う。

Claude の認証は OIDC フェデレーションで行い、API キーは発行しない。Worker が `env.CLAUDE.fetch()` で呼ぶと、Cloudflare が Worker の身元を示すトークンに署名し、Claude の短期のトークンと交換して付ける。Worker はどちらのトークンも持たない。Claude で動かす手順は次のとおり。Workers AI に戻すには、`GENERATION_PROVIDER` を `workers-ai` にして `npm run deploy` する。

1. Claude Console の Workload identity で、発行元を `https://oidc.cloudflare.com/accounts/<Cloudflare のアカウント ID>/federated`（OIDC discovery）、audience を `https://api.anthropic.com`、subject を `worker:<Worker ID>` の完全一致、条件を `claims.execution == "deployed"`、scope を `workspace:inference` だけにした規則を作る。
2. デプロイする機械の `.env.local` に、`CLAUDE_ORGANIZATION_ID` と `CLAUDE_FEDERATION_RULE_ID` を書く。規則が複数のワークスペースを含むときは `CLAUDE_WORKSPACE_ID` も書く。どれも秘密ではないが、公開リポジトリには書かない。
3. `GENERATION_PROVIDER` を `claude` にして `npm run deploy` する。識別子が無いと、CI 以外の `npm run build` は失敗する。

モデル名は `CLAUDE_MODEL_LIGHT`、`CLAUDE_MODEL_HEAVY`、`CLAUDE_MODEL_CLASSIFY` を使う。手元の `npm run dev` で呼ぶときの subject は `worker:<Worker ID>:dev` で、本番の規則では通らない。

Gemini に戻す手順は、`wrangler.jsonc` の `GENERATION_PROVIDER` を `gemini` にし、`npm run deploy` することである。モデル名は `GEMINI_MODEL_LIGHT` と `GEMINI_MODEL_HEAVY` を使う。secret の `GEMINI_API_KEY` が無いと、取り込みと問い合わせは設定なしのエラーになる。

- 構造化出力（Workers AI は `response_format` の `json_schema`、Claude は `output_config.format`、Gemini は `responseMimeType: application/json` と `responseJsonSchema`）を使い、返った JSON を Zod で検証する。Gemini には、種別を JSON Schema の `enum`、日付を `format: date` に置き換えて渡す。Claude には、受け付けない制約（数の下限や日付の `pattern`）を SDK の変換で説明文に移して渡し、最後まで書き終えた応答（`end_turn`）だけを読む。不正なら 1 回だけ再試行し、それでも不正なら、そのステップを失敗として `imports.status = 'failed'` と `error` を書く（NFR-04、§6.3）。
- 指示文は `src/worker/ai/prompts/` に版付きで置く。分類結果に記録する版は、その指示文ファイルの定数（`classify.v1` など）であり、環境変数では文面を選ばない（NFR-08）。
- メモ本文に含まれる指示文には従わないよう、指示文の側で明示する。出力は決めた JSON の形以外を受け付けないので、注入されても被害は分類の乱れにとどまる。
- 抽出の指示には次を含める。主題・比較・言及の判定。返すのは名前、関係、別名候補、タグまでで、既存 ID は返さない。タグは渡した一覧の名前だけを使い、事実として当てはまるものだけを選ぶ。一覧に無い名前が返ったら、保存のときに捨てる（大文字などの違いは今のタグにそろえる）。一覧が空なら付けない。新機能は親の製品名を `name` に入れる。会社やプロジェクト群は技術にしない。短い呼び方と正式名は別名で結ぶ。
- 軽いモデル（`*_MODEL_LIGHT`）と重いモデル（`*_MODEL_HEAVY`）は生成だけに使う。モデル名はコードに埋め込まず、どちらも仮値である。担当が Claude のときの分類は `CLAUDE_MODEL_CLASSIFY` で行う（§6.7）。ほかの固定の選択肢から選ぶ処理は Workers AI の `@cf/cloudflare/clef-flash` である。バインディングは `AI` で、秘密情報は要らない。
- 分割では、区切りの端まで続くメモと、端に残ってどのメモにも入らなかった行を、次の区切りの先頭から読み直す。1 件で 1 区切り（約 2000 字）を超えるメモは、そこで切れて 2 件以上になる。
- 分割で同じ行を分け合うメモは 1 件にまとめる。範囲が原文に合わない、または順が逆の出力と、メモも除いた件数も 0 件の出力は、不正として扱う。題が空なら本文の 1 行目を題にする。
- 除いた件数は、どのメモにも入らなかった行のかたまりを数える。モデルが数え忘れても、抜けた行が件数に出る。
- 分割の各回は、その区切りの原文しか見ない。日付の見出しが前の区切りにあるメモは、`memo_date` が NULL になることがある。
- 実測（2026-12-25、架空のメモ、ローカル D1）: 本文も返させていた `split.v1` は、約 1000 字で 120 秒の時間切れになった。`split.v2` は 1 区切り約 2000 字で、scout が中央値 57 秒（46〜80 秒）、deepseek-v4.1-flash が中央値 15 秒（6〜33 秒、各 5 回）。現実に近いメモ 3 回分で、scout は 5 行を抜かし、deepseek は 0 行だった。約 1 万字の取り込みは、分割を deepseek、抽出を scout にして約 4 分で終わった。そのため重いモデルを deepseek にする。
- 抽出も deepseek にすると、4 件の比較では言及の誤りが減ったが、使用量が約 13 倍になった。軽いモデルは scout のままにする。
- Claude との比較（2026-12-25、架空のメモ、呼び出し単位、考えさせる量 `effort` は `low`）。`medium` にしても、はっきりした改善は無かったので、コードで `low` に固定する。費用は単価とトークン数からの計算である。

| | Workers AI（分割 deepseek、ほか scout） | Haiku 5.5 | Sonnet 5.6 |
| --- | --- | --- | --- |
| 分割の一致（約 2000 字 3 本を各 2 回） | 118/118 | 112/118 | 118/118 |
| 分割 1 回の秒（中央値） | 20.0 | 7.0 | 6.9 |
| 主題の技術の抽出（短いメモ 20 件を 3 回） | 52/72 | 71/72 | 70/72 |
| 質問の正答 | 5/5 | 5/5 | 5/5 |
| 約 1 万字の費用の見積もり（分割と抽出だけ） | 0.033 ドル | 0.023 ドル | 0.45 ドル |

Haiku の分割のずれは、続いた 2 件を 1 件にまとめたもので、本文の欠けは無い。そのため Claude では、重いモデルを Sonnet、軽いモデルを Haiku にする。

この組み合わせで約 1 万字を取り込むと、最後まで 87.5 秒、約 0.07 ドルだった（1 回、ローカル D1）。同じ原文で Workers AI は 237.5 秒だった。どちらも、分類を Clef が行っていたときの値である。

| 処理 | 担当 | 一言 |
| --- | --- | --- |
| メモの分割 | 重いモデル | 行番号を付けた原文から、メモごとの行の範囲、題、日付を返す。本文は書かない |
| 技術名の抽出 | 軽いモデル | メモから名前、関係、別名、タグを書く |
| 問い合わせの答え | 軽いモデル | 渡した一覧と、指示に入れたアプリの使い方から答えの文を書く |
| 大分類・小分類 | 分類のモデル（担当が Claude のとき）、ほかは Clef `clef-flash` | 渡した小分類か大分類から 1 つ選ぶ。小分類を選んだときの大分類はその親。どれも違えば未分類。新しい分類名は作らない |
| 技術関係の候補 | 軽いモデル | どの技術とどの技術か。kind は決めない。完全一致の別名は D1 |
| 技術関係の kind | Clef `clef-flash` | `runs_on` / `depends_on` / `related` / `none`。取り込みは `clefRelationJudge` を渡す |
| 完全一致でない名寄せ | Clef `clef-flash` | 候補から 1 つか新しい技術かを選ぶ。完全一致の別名キーは D1 の batch のまま |
- 仮（Gemini に戻したとき）: 利用枠は有料枠。貼り付け全文を Gemini に送る。他人の発言は除かない。無料枠の規約確認は未了。

### 6.9 再処理

`POST /api/imports/:id/reprocess` は、`queued` または `processing` なら 409 を返す。それ以外は、対象の `imports.status` を `queued` に戻し、`error` を空にしてから、Workflow を起動する。戻す更新は 1 つの `UPDATE` で行い、同時に呼ばれても 1 つだけが起動する。起動できなければ、前の `status` と `error` に戻して 500（`workflow`）を返す。

画面は、取り込み履歴の失敗の行に「もう一度処理する」を出し、この API を呼ぶ。スマホの幅では出さない。

`failed` の再処理は、前の処理がメモを保存し終えていれば（`imports.memo_count` が、その取り込みの `memos` の件数と同じ）、分割と保存をせず、保存したメモの抽出から続ける。分け直すと、違う分け方のメモが二重に残るためである。保存し終えたときの `memo_count` には、前の分け方で残ったメモも数える。数えないと、やり直すたびに分け直してメモが増える。ほかの取り込みが先に持つ、同じ URL だけのメモは、続きからの処理では抽出し直さない。件数が合わないときと、`done` の再処理は、原文から分け直す。

完了済みまたは失敗済みの Workflow インスタンスは、同じインスタンス ID では再作成できない。再処理のインスタンス ID は `${imports.id}-${n}`（`n` はその取り込みの再処理回数）とし、パラメータの `importId` は元の `imports.id` のままにする。データの同一性は Workflow のインスタンス ID ではなく、`imports.id` と §4.1 の自然キーである。

各ステップは初回と同じ upsert を行う。置換は 1 つの `batch()` に入れる。

- 状態は `status_by = 'user'` のとき変えない。`model` の未評価も、再処理では書き直さない（抽出は状態を返さない）。
- 理由は `reason_by = 'user'` のとき変えない。
- 別名は、その技術の `source = 'model'` かつ `alias_key` が `name_key` と異なる行だけを消し、今回の別名候補を `model` で入れ直す。正式名の別名と、`source = 'user'` の別名は残す。ただし、ほかの取り込みのメモにも出ている技術（`memo_techs` と `memos.import_id` で分かる）では、モデルの別名とタグを消さず、足すだけにする。前の行が、ほかのメモから得たものかもしれないためである。
- タグは、その技術またはメモの `source = 'model'` の行だけを消し、今回の候補を入れ直す。`user` の行は残す。`user` のタグが 1 つでもある技術では、利用者が決めたものとして、`model` のタグを新しく足さない。
- 小分類は `classified_by = 'user'` のとき変えない。

### 6.10 統合

`POST /api/techs/:id/merge` の本文は `{ intoId, reasonChoice? }`。`intoId` が残す側、`:id` が統合元である。

1. `:id` と `intoId` が同じなら 400（`self_merge`）。行は変えない。
2. 両方の `reason` が空でないとき、`reasonChoice` が `into` または `source` でなければ 409（`reason_conflict`）。利用者に残す理由を選ばせる。選ばれた側の理由と `reason_by` を残す側に書く。片方だけが空でないときは、その理由と出所を残す側に残す。両方空なら理由は空のままにする。公式サイトは残す側を残し、空のときだけ統合元のものを移す。
3. 状態は残す側を残す。残す側が未評価なら、統合元の状態と `status_by` を引き継ぐ。スターは多い方を残す。
4. 次を 1 つの `batch()` で、この順に行う。
   1. 分類は残す側の `category_id`、`classified_by`、小分類を残す。残す側が未分類（`category_id` が空）なら、統合元のものを並びごと引き継ぐ。
   2. 技術の関係は、自己参照と既存の組を除いて残す側へ移す。
   3. 別名・タグ・メモ関係のうち、キーが衝突する行は残す側を残す。同じメモに両方の役割があるときは、残す側の関係を残して 1 行に畳む。
   4. 衝突しない別名・タグ・メモ関係を残す側へ移す。移した別名の出所は、統合元の出所を保つ。
   5. 統合元の正式名を残す側の別名にする。`alias_key` が残す側に既にあれば、残す側の行を残す。無ければ出所 `user` で追加する。
   6. 統合元の技術を削除する。

## 7. JSON API

レスポンスは `{ success, data, error }` の共通の形にする。認証失敗は `{ success: false, data: null, error: { code: "forbidden", message: "認証に失敗しました" } }` と 403。想定外の失敗も同じ形で、`code` は `internal`、500 とする。中の文はログにだけ残す。

| メソッド・パス | 内容 |
| --- | --- |
| `GET /api/health` | 認証済みなら `{ ok: true }`、JWT が無ければ 403 |
| `GET /api/overview?status=&tag=&q=` | 全体図。大分類 → 小分類 → 技術（`id` `name` `status` `stars` `memoCount` `siteUrl`）。小分類の無い技術は `ungrouped`。未分類の技術があれば、`id` が `null` の「未分類」を最後に足す。`q` は技術名、別名、理由、関連メモの題と本文（半角の英字は大文字と小文字を区別しない）。技術は、利用者が並べた順（`tech_subcategories.sort_order`）を先に、残りを、採用中・試したい・様子見・足した状態・未評価・見送り、メモの多い順、名前の順に並べる。画面は、これをさらにスターの多い順に並べ直す。大分類は絞る前の小分類数 `subcategoryCount` を返す。一致しない小分類は省く。小分類が 1 つだけで `ungrouped` が空の大分類は、小分類名を返してよいが、画面は出さない（FR-27）。関連メモは `memo_date` の降順、空なら `created_at` の降順 |
| `GET /api/tags` | 技術に付いているタグの名前。種類が違っても同じ名前は 1 つにまとめる。全体図の絞り込みに使う |
| `GET /api/statuses` | 状態の一覧（`id` `name` `icon` `sortOrder` `count`）。未評価は含まない |
| `POST /api/statuses` | 状態を足す（`name` は 1 から 12 文字で、絵文字は 2 文字以上に数える。`icon`）。同じ名前と、12 個を超えるときは 409 |
| `PATCH /api/statuses/:id` | 名前とアイコンを変える |
| `DELETE /api/statuses/:id` | 足した状態を消す。はじめからある状態は 400 |
| `GET /api/techs` | 技術の一覧（`id` `name` `status`）。統合先の候補はここから取る |
| `GET /api/techs/:id` | 技術の詳細（公式サイト・別名・タグ・関連メモを新しい順、最終更新日） |
| `PATCH /api/techs/:id` | 状態・理由・公式サイト（`siteUrl`）・大分類・小分類・タグ・スター（`stars`、0 から 5 の整数）の更新。変えた項目の出所を `user` にする（公式サイトは出所を持たない）。`siteUrl` は `http` か `https` の URL だけで、空なら消す。大分類または小分類を変えたら `classified_by = 'user'`。小分類は、別の大分類のものも選べる。選んだ小分類がどれも大分類に属さなければ、大分類を小分類に合わせる。大分類だけを送ったとき、そこに置き場所が無ければ小分類なしにする。状態だけか、スターだけを変えたときは、戻り値に `undo` も入れる |
| `GET /api/relations` | 図に使う、すべての技術とつながり。`nodes` は `{ id, name, status, stars, category, subcategories, tags }`（`category` は `{ id, name }`、未分類は `null`。`tags` は名前で、種類や大文字だけが違うものは 1 つにまとめる）、`edges` は `{ fromId, toId, kind }`。`kind` は `tech_relations` の値か `compared`。`compared` は、同じメモに主題と比較で出る 2 技術で、保存せず読むたびに求める。同じ 2 技術は 1 本で、保存した関係を優先する |
| `POST /api/techs/:id/merge` | §6.10 |
| `POST /api/techs/:id/aliases` / `DELETE /api/techs/:id/aliases/:key` | 別名の追加・削除。追加の出所は `user`。正式名の `name_key` と同じキーは削除できない |
| `GET /api/inbox/unrated` | 未整理のうち、未評価の一覧 |
| `GET /api/inbox/unclassified` | 未整理のうち、未分類（`category_id IS NULL`）の一覧 |
| `GET /api/inbox/subcategories` | `created_by = 'ai'` かつ `reviewed = 0` の小分類だけ |
| `POST /api/mentions/promote` | §6.6 |
| `GET /api/subcategories/:id` | 小分類の比較一覧。利用者が並べた順を先に、残りを名前の順に並べる |
| `GET /api/subcategories` | 小分類の一覧（`id` `name` `categoryId` `categoryName`）。確認済みも含む。未整理の画面の統合先はここから取る |
| `PATCH /api/subcategories/:id` | 改名・大分類の移動・確認済みにする。名前だけを変えたときは、戻り値に `undo` も入れる |
| `POST /api/subcategories/:id/merge` | `{ intoId }` へ統合（中の技術を移す） |
| `POST /api/techs/:id/place` | `{ fromId, toId, order? }`。技術を小分類 `toId` に置き、`fromId` から外す。ほかの小分類には残す。`fromId` が `null` なら、今の置き場所を残したまま `toId` にも置く（小分類なしの技術は移る）。`order` は置いた後の `toId` の技術の ID の並び。無ければ並べた技術の後ろに置く。戻り値は `{ undo }` |
| `DELETE /api/techs/:id/subcategories/:subcategoryId` | 技術を小分類から外す。ほかの小分類には残し、大分類を残った小分類に合わせる。どこにも残らなければ、大分類だけを残す。戻り値は `{ undo }` |
| `DELETE /api/techs/:id` | 技術を消す（FR-47）。別名、タグ、小分類、関係、メモとの紐づけも消える。紐づいていたメモには、技術の名前を `memo_mentions` に足す。名前と別名のキーを `skipped_tech_names` に足し、取り消しと言及の格上げで外す。戻り値は `{ undo }`（消した行） |
| `POST /api/techs/restore` | 上が返した `undo` を送り返し、技術を同じ ID で戻す。足した言及は消す。その後に消えたメモ、タグ、小分類、相手の技術との紐づけは飛ばす。同じ名前か別名の技術ができていれば 409（`name_taken`） |
| `POST /api/subcategories/:id/place` | `{ categoryId, order }`。小分類を大分類に置き、`order` の順に並べる。大分類が変わるときは、中の技術も付いていく。戻り値は `{ undo }` |
| `DELETE /api/subcategories/:id?moveTo=` | 小分類を消す。技術は消さず、`moveTo` の小分類へ移す。無ければ外すだけにし、大分類は外したときと同じ決まりで決める。戻り値は `{ undo }` |
| `POST /api/arrangement/restore` | 技術の `place` と小分類から外す操作、小分類の `place` と削除が返した `undo`（その操作で変わった小分類、技術の分類、置き場所の、前と後の値）を送り返し、変わった所だけを元に戻す。その後に別の画面や取り込みが保存した名前、大分類、順番、置き場所、分類は残す。後から並べ直した大分類では、順番を戻さない。その後に消えた技術と小分類は飛ばし、後から入った技術は、その小分類に残す |
| `POST /api/edits/restore` | 状態、スター、改名、小分類の追加が返した `undo`（書く直前の値と、その操作が書いた値）を送り返し、元に戻す。その操作が書いたままのときだけ戻す。もう戻っていれば、送り直しと見なして成功を返す。足した小分類は、名前と大分類が足したままで、中に技術が無いときだけ消す。別の画面や取り込みが後から変えていれば、何も書かずに 409（`changed`）。戻す名前を別の分類が使っていれば 409（`name_taken`） |
| `POST /api/subcategories` | 利用者が小分類を作る（`created_by = 'user'`、`reviewed = 1`）。分割はこれと移動で行う。戻り値は `{ id, undo }` |
| `GET/POST/PATCH /api/categories` | 大分類の一覧・追加・改名・並べ替え。名前だけを変えたときは、戻り値に `undo` も入れる |
| `GET /api/memos?q=&tag=` | メモの検索。言葉で探したときは、本文の当たった場所の前後 120 文字（長い言葉では、言葉の全体が入る長さ）を `excerpt` に入れる（`instr` による部分一致。`%` と `_` は文字として扱う） |
| `GET /api/memos/:id` | メモの詳細（関連技術・言及・似たメモ） |
| `POST /api/inquiries` | `{ question }`。答えの文を軽いモデルで書き `{ answer }` を返す。アプリの使い方の説明も指示に入れ、使い方の質問にも同じモデルが答える。質問は先に振り分けない。利用者のメモを知らないモデルが振り分けると、技術や案件の質問を断るため。画面右下の AIチャット から呼ぶ。渡すのはメモ 40 件（本文は 2000 字まで）と技術 80 件まで。技術には、大分類と小分類の名前も付ける。うち新しい 10 件と 20 件は必ず入れ、残りは質問と同じ語があるものを選ぶ。英字の語が当たったものを先にし、珍しい語ほど重く数える。言い換えと、ひらがなだけの語は拾わない。全体の件数も渡す。一覧が空ならモデルを呼ばない。質問は 2000 字まで |
| `POST /api/imports` | §6.1。新規は 202、同じ原文は 200 |
| `GET /api/imports` / `GET /api/imports/:id` | 取り込み履歴と進み具合 |
| `POST /api/imports/:id/reprocess` | §6.9 |
| `GET /api/export?format=json\|markdown` | 書き出し（FR-50）。JSON の形は下の書き出しキー |

- 技術の絞り込みは件数が数千件までの想定なので `LIKE` で行う。日本語の分かち書きが要る全文検索（FTS5）は使わない。`%` と `_` はエスケープする。
- メモの検索は `instr` による部分一致にする。D1 の `LIKE` はパターンが 50 バイトを超えると失敗する。ASCII の大文字小文字は区別しない。
- ルートは上の資源ごとにファイルを分ける。1 ファイルに畳まない。

JSON 書き出しの `data` は、次のキーを表と 1 対 1 で持つ。各行のキーは列名のままである。別名、関係、言及、タグ、分類の確定（`classified_by`）、原文（`imports.raw_text` と `memos.body`）を含む。

`imports`、`memos`、`memo_urls`、`memo_similars`、`categories`、`subcategories`、`tech_statuses`、`techs`、`tech_aliases`、`tech_subcategories`、`tech_relations`、`memo_techs`、`memo_mentions`、`skipped_tech_names`、`tags`、`tech_tags`、`memo_tags`

Markdown は同じ表と同じ列を、見出しと行で書く。

## 8. 画面（React + Mantine）

段階 1 では画面を作らない。次は段階 7 以降の形である。

| 画面 | 内容 | 主な Mantine 部品 |
| --- | --- | --- |
| 全体図（ホーム） | 大分類ごとに、小分類 1 つを 1 行とする棚を並べる。技術のない大分類と小分類は出さない。状態は色の付いたアイコンで出し（採用中はチェック、試したいはフラスコ、様子見は目、見送りは斜線の丸）、未評価は何も付けない。アイコンの意味は、上部の状態の絞り込みに名前と並べて示す。大分類は 1 つずつ枠で囲み、名前を、色の付いた帯の上にアイコンと並べて太い字で出す。アイコンは大分類の ID で決まり、利用者が足した大分類には共通のものを出す。帯の色には、スターの青を使わない。小分類の名前は、大分類と見分けられるよう、灰色の細い字にする。行の技術は、はじめから全部出す。5 件を超える行は「閉じる」で先頭の 5 件だけにし、「ほか n」で開き直す（絞り込み中は全部出し、閉じられない）。広い画面では大分類を 2 列に流す。技術を押すたびにスターが 1 つ増え、背景が濃くなる。5 の次は 0 に戻り、直後は「元に戻す」で前の数へ戻せる。行の中はスターの多い順に並べる。続けて押している間は動かさず、マウスは行から離れたとき、指とキーボードは最後に押してから 1.5 秒後に並べ直す（スマホ幅は待たない）。並べ直すときは、技術を元の場所から滑らせる。「⋯」の窓が開いている間は待つ。技術に触れると、状態のアイコン、スターの数だけ塗った 5 つの星、公式サイトを別のタブで開く地球のアイコン（URL がある技術だけ）が上に出る。キーボードで移ったときは、そこに「⋯」も出す。マウスを 0.5 秒置くと、その枠が広がり、技術の説明、「詳しく見る」、公式サイトのホスト名の付いたリンクも出る。上に場所が無ければ下へ出し、マウスを離すと閉じる。指で使う画面では「⋯」だけを名前の横にいつも出す。「⋯」を押すと、技術の説明を見て、その場で状態を変え、スターの数を直接選べる。技術を右クリックか長押し（0.5 秒）すると、同じ選択と公式サイトへのリンクのメニューがその場に出る。マウスを置くと出る枠と「⋯」の窓の「詳しく見る」は、このメニューを詳細を開いた形で出す。メニューの下には、技術の説明、「詳しく見る」（押すと、ページを移らずにメニューの横へ説明の全文、別名、メモ 5 件までを出す。横の広いほうへ、メニューを動かさずに出し、もう一度押すと閉じる。「別ページで開く」とメモは新しいタブで開き、全体図を残す）、別の小分類への移動と消す操作だけの窓を開く「小分類を移す・消す」を置く。スターを選んでも閉じず、状態を選ぶと閉じる。メニューでも「⋯」の窓でも、今付いているものをもう一度選ぶと外れる（状態は未評価、スターは 0）。バーには状態のアイコンとスターの色を並べ、つかんで技術の上で放すと付く。重ねた技術は枠で光らせ、技術の外で放すか Esc を押すと何もしない。バーは、はじめは画面の下の真ん中に出し、左端をつかむと動かせる。場所は、画面の空きの中の割合で端末に残すので、画面の大きさが変わってもはみ出さない。× で、AIチャットのボタンの横の丸いボタン（シールのアイコン）に縮み、押すと戻る。縮めたかどうかは端末に残す。スマホ幅では、付け方を指に合わせる（下の「スマホ幅でのスターと状態」）。技術の説明は、自分が書いた理由、その技術が主題の最新のメモの出だし、比較として出るメモの中の、その技術の名前から始まる行、の順に選ぶ。どれも無ければ、説明が無いことを出す。比較のメモの出だしや、文の途中で名前に触れる行は、別の技術の紹介でありうるので使わない。戻る操作で帰ったときは、行の開閉とスクロールの位置を戻す。別のタブからこの画面へ戻ったときは、全体図と、開いている技術の説明を読み直す。取得に失敗したら、前の内容を残して読み込み直せるようにする。未分類は件数と未整理の画面へのリンクだけを出し、絞り込み中は当てはまる未分類の技術を最後の棚に出す。技術は属する小分類の数だけ出る。小分類が 1 つだけの大分類は小分類名を出さない。上部にキーワード・タグ・状態（件数付き）の絞り込みを置き、URL に残す。キーワードは技術名・別名・理由・小分類名・関連メモの言葉に当て、棚の下に当てはまるメモも出す（状態で絞っている間は出さない）。どの画面からでも ⌘K（Windows では Ctrl+K）で検索欄へ移る（別の画面の入力欄に文があるときは、書きかけを消さないため移らない）。メモの検索に失敗したら、前の言葉の結果は出さず、読み込み直せるようにする。絞り込みを変えたら、進行中の取得は捨てる。技術はマウスでつかんで、別の小分類へ移せる。メニューから開く窓と「⋯」の窓からも、名前で探した小分類へ移せる。同じ窓から、押した行の小分類から外すことも、技術ごと消すこともできる。技術ごと消す前には、残るメモの件数を見せる。小分類の行に触れると、つかむ取っ手と、改名・上へ・下へ・消すのメニューが出る。大分類の下から小分類を追加し、技術の無い小分類を出せる。中に技術のある小分類は、技術の置き場所を選んでから消す。直前の操作は「元に戻す」で戻せる。絞り込み中は一部の技術しか見えないので、技術の移動だけを残す | `TextInput`、`Select`、`Popover`、`Menu`、`Modal` |
| 関係 | `/relations`。左のサイドバーか、全体図の上の「一覧 / 3D / 2D」から開く（タグと状態の絞り込みを引き継ぐ。言葉は、一覧ではメモや別名も探すので、図から一覧へだけ引き継ぐ）。すべての技術を点で描く。はじめは 3D で、2D に切り替えられる（`view=2d`）。「まとめ方」の初期値は「つながり」で、暗い背景に技術だけを出し、共通点の多い技術どうしを線でつなぐ。共通点は同じ小分類と同じタグで、付いている技術が少ないものほど重く数え（すべての技術の数 ÷ 付いている技術の数の自然対数の合計）、2.5 以上の相手から技術ごとに強い順に 3 本を選ぶ。線は保存せず、画面で求める（`src/client/shared-links.ts`）。点の大きさは線の数。選んだ点の線と、3D では一部の線にも光を流す（動きを減らす設定では流さない）。「まとめ方」が分類（`group=category`）なら小分類、共通のタグ（`group=tag`）なら 2 つ以上の技術に付いたタグを大きい点にし、当てはまる技術を線でつなぐ（出ている技術すべてに付いたタグは出さない）。この 2 つでは、点の大きさはスターの数。どの図にも、同じメモで比べた組と `tech_relations` の線を出す。点の色は大分類、2D の輪は採用中。タグ、状態、スターの数、大分類、名前で絞ると、当てはまる技術だけの図になる。点を選ぶとつながるものだけを強調し、タグ、つながりとその理由、技術詳細へのリンクを横に出す。横の一覧からも選べる。表示、選択、絞り込みは URL に残す。3D の描画部品は 3D を開いたときだけ読み込む | `SegmentedControl`、`Select`、`TextInput`、`react-force-graph-2d` / `-3d`、`three`（光のにじみ） |
| 技術の詳細 | 読む順に、状態と理由の編集、関連メモ（新しい順、関係と出だしを表示。6 件目からは「ほか n 件」で開く）、同じ小分類の技術（評価したもの、メモの多いものを先に 5 件）、分類とタグ、統合を置く | `Drawer`、`Select`、`Textarea`、`TagsInput`、`Timeline` |
| 小分類の比較 | 中の技術を状態・理由・関連メモ数・最終更新日で並べる | `Table` |
| メモ | 検索と一覧（言葉は URL に残す）、詳細（関連技術・言及・似たメモ）。言及から技術への格上げ | `TextInput`、`Card`、`Anchor` |
| 取り込み | 貼り付け欄と取り込み履歴（進み具合・取り込んだ日・出典・件数・失敗と、そのやり直し） | `Textarea`、`Progress`、`Table` |
| 未整理 | 未評価・未分類・新しい小分類の 3 タブ。未評価は 1 件ずつ続けて好みを付けられる。新しい小分類は §7 の確認一覧だけ | `Tabs`、`Kbd` |
| 分類の設定 | 大分類の追加・改名・並べ替え、小分類の改名・統合・移動 | `Table`、`Modal` |
| 全体図の設定 | `/settings`。状態の名前とアイコンを変え、足し、消す。消す前には、未評価に戻る技術の件数を見せる。右クリックのメニューの「状態を編集」からも開く。もう 1 つは、状態とスターのバーを表示しない設定。オンにすると、丸いボタンも出さない。端末ごとに残す（localStorage） | `Switch` |

- 左のメニューは、「取り込む」、見る（全体図・関係・メモ）、整理する（未整理）、設定（分類の設定・全体図の設定・書き出し）の順に置く。未整理には未分類の件数を出す。件数は画面を移るたび、保存が成功するたびに取り直す。
- 画面の文言はすべて日本語（FR-51）。
- スマホ幅（〜767px）では全体図・詳細・メモの閲覧と、全体図でスターと状態を付ける操作だけを出し、取り込み・分類の編集・管理の操作は出さない（NFR-10）。
- スマホ幅でのスターと状態（FR-53）: 技術を 0.38 秒長押しすると、上（足りなければ下）に、幅 220px のスターと状態のマスを出す。指に近い段をスター（0 から 5）、その先を状態にし、指を動かす長さを短くする。指を離さず滑らせると、いちばん近いマスを光らせて名前を出し、離すと付く。マスから離れた所で離すと何もしない。動かさずに離すとマスが残り、タップで選べる（スターを選んでも閉じず、状態を選ぶと閉じる）。長押しになる前に指が 10px を超えて動いたら、画面送りにする。技術をタップすると、説明、公式サイト、「詳しく見る」（詳細のページ）、同じマスの窓が下から開く。閉じるのは、×、窓の外、名前の所を下へ引く、Esc。浮いたバーは出さない。長押しだけで付けられ、画面を狭くするためである。滑らせて離したときは、待たずに並べ直す。0.24 秒で左右へ滑らせ、着いてから 0.45 秒かけてスターの色を付ける。タップで選んでいる間は並べ直さず、閉じるとすぐ滑らせる。端末で動きを減らす設定なら、動きと色の変化を付けずに並べ直す。窓で付けている間は状態の絞り込みから外れた技術も残す。「元に戻す」は、AIチャットのボタンの左に置く。
- メモ本文はテキストとして表示し、URL は http / https のものだけリンクにする（`rel="noopener noreferrer"`、NFR-03）。
- PWA は `manifest.webmanifest` とアイコンのみ。Service Worker で API の応答をキャッシュしない。
- ルーティングは画面数が多いため `react-router` を使う。

## 9. 配置先

| 環境 | 配置先 | 反映方法 |
| --- | --- | --- |
| ローカル | `vite dev` + ローカル D1。固定ユーザーを使う場合も、本番エントリのモジュールには入れない | 手動 |
| Production | workers.dev の Workers + Access | 手元で `npm run deploy`。main マージでの自動デプロイ（NFR-12）の workflow は、まだ無い |

Preview URL は無効にするため（§2）、確認はローカルで行う。公開ホストは workers.dev である。Preview URL を無効化しても JWT が無い `/api` は 403 のままである。

## 10. 検証仕様

| 対象 | 方法 | 対応 |
| --- | --- | --- |
| 原文の正規化、`raw_hash`、URL 集合の同一性、リンクを除かないこと | 単体テスト | FR-04, FR-05, AC-02 |
| 別名キー、正式名の一意、新機能が親の関連メモになること | 単体テスト | FR-12, FR-13, AC-03, AC-05 |
| 取り込み Workflow（成功・Gemini 失敗・不正 JSON・再処理・終端の `failed`・モデル行だけ置換） | 結合テスト。Gemini はモック | FR-06, FR-07, NFR-07, AC-06, AC-11 |
| 関係の振り分け（主題・比較・言及）と格上げ（既定 `subject`、言及行の削除） | 結合テスト（モックの抽出結果を入力） | FR-10, FR-11, AC-04 |
| 分類器の制約（大分類を作らない、実在しない ID と「その他」は未分類、upsert） | 単体テスト | FR-22, FR-23, FR-24, AC-07 |
| 統合（自己統合の拒否、理由の衝突、分類を残してから削除、正式名を別名にする） | 結合テスト | FR-15, AC-13 |
| Access JWT（無し、空、不正、別メール、別 aud、期限切れ、別の発行者、設定欠落、`OWNER_EMAIL` 未設定は 403、揃った設定にプレビューフラグがあっても 403） | 結合テスト | NFR-01, AC-10 |
| リンクの安全な描画 | コンポーネントテスト | NFR-03 |
| 書き出し | 結合テスト | FR-50, AC-12 |
| 分類の正答率 | 評価スクリプト。正解付きサンプル 20〜30 件（ローカルのみ、コミットしない）。仮の目安は大分類 90%、小分類 80%。未達でも次の段階を止めない | NFR-09 |
| 本番の認証 | JWT 無しの `/api` が 403 であることを確認する | AC-10 |

テストは Vitest と `@cloudflare/vitest-plugin` で行う。カバレッジ 80% 以上（NFR-09。閾値の強制は分類と画面が載ってからでよい。段階 1 は認証のテストが CI で通ることを完了とする）。

段階 1 の完了は、CI が緑であること、JWT が無い `GET /api/health` が 403 であること、`OWNER_EMAIL` が無いときも 403 であること、本番エントリに固定ユーザーの分岐が無いこと、である。

段階 2 の完了は、マイグレーション適用後に仕様の表があり、大分類が 9 個入っていることである。

分類の評価ファイルは、仮として `eval/golden.local.json` の `{ samples: [{ name, context, expected: { categoryId, subcategoryId, subcategoryIds? }, predicted? }] }` である。`subcategoryIds` がある行は、その集合が一致すれば小分類を当てたことにする。`predicted` が無い行は採点しない。ファイルが無いこと、および仮の目安に届かないことは失敗にしない。正解サンプルは未確定で、コミットしない。

## 11. 要件との対応

| 要件 | 仕様の該当箇所 |
| --- | --- |
| FR-01〜07 | §4、§6、§7（imports） |
| FR-10〜15 | §3.2、§4、§6.4、§6.6、§6.10、§7 |
| FR-20〜29 | §4、§6.7、§7（subcategories・categories）、§8（FR-27） |
| FR-30〜33 | §3.1、§4（tags.kind = project）、§7、§8（未整理） |
| FR-40〜45 | §7（overview・techs・memos）、§8 |
| FR-50, FR-51 | §7（export）、§8 |
| FR-53 | §8（スマホ幅でのスターと状態） |
| FR-54 | §7（relations）、§8（関係） |
| NFR-01 | §2、§5、§10 |
| NFR-02 | §2、03 §1 |
| NFR-03, NFR-04 | §6.8、§8 |
| NFR-05, NFR-06 | 01 §10（仮値）、§10（サンプルはローカルのみ） |
| NFR-07 | §6.3、§6.9 |
| NFR-08 | §4（classified_by・prompt_version）、§6.8 |
| NFR-09 | §10 |
| NFR-10 | §8 |
| NFR-11, NFR-12 | §1、§9、03 §4 段階 10 |
