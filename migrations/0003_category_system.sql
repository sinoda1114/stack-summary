-- 大分類 13 個と小分類 63 個にする(FR-21)。0001 の 9 個は id を残して名前と並びを変え、4 個を足す。
-- 技術の行には触れない。既存の技術は、別の作業で小分類へ振り分け直す。
WITH v (id, name, sort_order) AS (
  VALUES
    ('language', '言語・実行環境', 1),
    ('frontend', '画面', 2),
    ('backend', 'アプリの骨組み', 3),
    ('database', 'データ', 4),
    ('infra', '動かす場所', 5),
    ('external-api', '共通機能', 6),
    ('ai-model', 'AI モデル', 7),
    ('ai-dev-tools', 'AI コーディング', 8),
    ('dev-tools', '開発の道具', 10)
)
UPDATE categories SET name = v.name, sort_order = v.sort_order
FROM v
WHERE categories.id = v.id;

INSERT INTO categories (id, name, sort_order, created_at) VALUES
  ('ai-app', 'AI を組み込む', 9, '2026-12-25T00:00:00.000Z'),
  ('security', 'セキュリティ', 11, '2026-12-25T00:00:00.000Z'),
  ('app', 'アプリと機材', 12, '2026-12-25T00:00:00.000Z'),
  ('reference', '用語・資料', 13, '2026-12-25T00:00:00.000Z');

-- 本番にある小分類 4 個は、同じ意味の小分類の名前にそろえて使い続ける。
UPDATE subcategories SET name = 'UI 部品', sort_order = 2 WHERE id = 'frontend.ui';
UPDATE subcategories SET name = 'Web アプリ', sort_order = 1 WHERE id = 'backend.web';
UPDATE subcategories SET name = 'データベース', sort_order = 1 WHERE id = 'database.relational';
UPDATE subcategories SET name = 'ビルド・パッケージ', sort_order = 1 WHERE id = 'devtools.build';

-- 同じ名前の小分類がすでにあれば、その行を使う。
INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at) VALUES
  ('language.lang', 'language', '言語', 1, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('language.runtime', 'language', '実行環境', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('language.library', 'language', '共通ライブラリ', 3, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('frontend.base', 'frontend', '画面の土台', 1, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('frontend.ui', 'frontend', 'UI 部品', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('frontend.style', 'frontend', 'スタイル', 3, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('frontend.motion', 'frontend', 'アイコン・動き・演出', 4, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('frontend.state', 'frontend', '状態・データ取得', 5, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('frontend.routing', 'frontend', 'ルーティング', 6, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('frontend.form', 'frontend', 'フォーム・操作', 7, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('frontend.chart', 'frontend', 'グラフ・図・表', 8, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('backend.web', 'backend', 'Web アプリ', 1, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('backend.api', 'backend', 'API サーバー', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('backend.native', 'backend', 'スマホ・PC アプリ', 3, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('backend.job', 'backend', 'ジョブ・処理の流れ', 4, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('backend.starter', 'backend', 'ひな型', 5, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('database.relational', 'database', 'データベース', 1, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('database.baas', 'database', 'BaaS', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('database.orm', 'database', 'ORM・クエリ', 3, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('database.kv', 'database', 'KV・キャッシュ', 4, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('database.search', 'database', '検索・ベクトル', 5, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('database.storage', 'database', 'ファイル置き場', 6, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('infra.hosting', 'infra', 'ホスティング', 1, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('infra.sandbox', 'infra', '隔離した実行場所', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('infra.iac', 'infra', '構成管理', 3, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('infra.ci', 'infra', 'CI・配信', 4, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('infra.monitoring', 'infra', '監視・費用', 5, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('infra.network', 'infra', '公開・ネットワーク', 6, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('external-api.auth', 'external-api', '認証', 1, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('external-api.mail', 'external-api', 'メール・通知', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('external-api.payment', 'external-api', '決済', 3, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('external-api.cms', 'external-api', 'CMS', 4, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('external-api.data', 'external-api', '外部データの API', 5, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('ai-model.text', 'ai-model', '文章・コード', 1, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('ai-model.media', 'ai-model', '画像・動画・音声', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('ai-model.small', 'ai-model', '小型・専用', 3, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('ai-model.method', 'ai-model', 'しくみ・手法', 4, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('ai-model.benchmark', 'ai-model', '性能の比較', 5, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('ai-dev-tools.agent', 'ai-dev-tools', 'エージェント', 1, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('ai-dev-tools.skill', 'ai-dev-tools', 'スキル・指示書', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('ai-dev-tools.review', 'ai-dev-tools', 'コードレビュー', 3, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('ai-dev-tools.support', 'ai-dev-tools', '使用量・補助', 4, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('ai-app.kit', 'ai-app', '開発キット', 1, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('ai-app.personal', 'ai-app', '個人向けエージェント', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('ai-app.gateway', 'ai-app', 'モデルの中継', 3, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('ai-app.protocol', 'ai-app', 'つなぐ規格・連携', 4, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('devtools.build', 'dev-tools', 'ビルド・パッケージ', 1, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('dev-tools.lint', 'dev-tools', '整形・静的検査', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('dev-tools.test', 'dev-tools', 'テスト・ブラウザ操作', 3, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('dev-tools.editor', 'dev-tools', 'エディタ・端末', 4, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('dev-tools.git', 'dev-tools', 'Git・リポジトリ', 5, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('dev-tools.docs', 'dev-tools', '文書サイト', 6, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('security.scan', 'security', '検査ツール', 1, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('security.standard', 'security', '基準・守り方', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('security.secret', 'security', '秘密情報の管理', 3, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('app.work', 'app', '仕事のアプリ', 1, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('app.input', 'app', '文字入力・音声入力', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('app.creative', 'app', '動画・画像づくり', 3, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('app.device', 'app', '機材', 4, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('app.daily', 'app', '日常のアプリ・サイト', 5, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('reference.term', 'reference', '開発の用語', 1, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('reference.article', 'reference', '資料・まとめ', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('reference.vendor', 'reference', '会社・製品群の名前', 3, 'user', 1, '2026-12-25T00:00:00.000Z')
ON CONFLICT DO NOTHING;
