-- 分類の作り直し(2027-01-02、本人が選んだ案)。小分類は「それを外したら、代わりに何を入れるか」だけで分ける。
-- 言語、会社、手元かクラウドかはタグで表す。
-- 利用者が変えた名前と、利用者が移した大分類には触れない。何度流しても同じ結果になる。
-- 技術をどの小分類へ移すかは本番のデータの話なので、ここでは扱わない。役目を終えた小分類も、技術が残っていれば消さない。

-- 「フロントエンド」から画面に置く部品と描くものを、「アプリ・機材」からデザインと映像の道具を分ける。
INSERT OR IGNORE INTO categories (id, name, sort_order, created_at)
VALUES
  ('ui', 'UI 部品・描画', 3, '2027-01-02T00:00:00.000Z'),
  ('design', 'デザイン・映像', 4, '2027-01-02T00:00:00.000Z');

WITH v (id, old_name, new_name) AS (
  VALUES
    ('language', '言語・実行環境・基本ライブラリ', '言語・実行環境・ライブラリ'),
    ('frontend', 'フロントエンド', 'フロントエンドの土台'),
    ('backend', 'バックエンド', 'バックエンド・組み込む機能'),
    ('app', 'アプリ・機材', 'ふだん使うアプリ'),
    ('reference', '用語・資料', '資料')
)
UPDATE OR IGNORE categories SET name = v.new_name FROM v WHERE categories.id = v.id AND categories.name = v.old_name;

-- 一覧に無い大分類(利用者が足したもの、「外部サービス・API」)は、今の順のまま後ろへ送る。
WITH listed AS (
  SELECT value AS id, key + 1 AS position
  FROM json_each('["language","frontend","ui","design",
    "app-build","backend","database","infra","devops","security",
    "dev-tools","ai-dev-tools","ai-app","ai-model","app","reference"]')
), placed AS (
  SELECT c.id, COALESCE(l.position, 100 + ROW_NUMBER() OVER (PARTITION BY l.id IS NULL ORDER BY c.sort_order, c.id)) AS position
  FROM categories c LEFT JOIN listed l ON l.id = c.id
)
UPDATE categories SET sort_order = placed.position FROM placed WHERE categories.id = placed.id;

-- 大分類だけが変わる小分類。決済、メール、地図は組み込む機能なので「バックエンド・組み込む機能」へ移す。
WITH v (id, old_category, new_category) AS (
  VALUES
    ('frontend.ui', 'frontend', 'ui'),
    ('frontend.headless', 'frontend', 'ui'),
    ('frontend.icon', 'frontend', 'ui'),
    ('frontend.ai-ui', 'frontend', 'ui'),
    ('frontend.motion', 'frontend', 'ui'),
    ('frontend.three', 'frontend', 'ui'),
    ('frontend.chart', 'frontend', 'ui'),
    ('frontend.diagram', 'frontend', 'ui'),
    ('frontend.table', 'frontend', 'ui'),
    ('app.design', 'app', 'design'),
    ('app.design-ref', 'app', 'design'),
    ('app.asset', 'app', 'design'),
    ('app.video', 'app', 'design'),
    ('app.record', 'app', 'design'),
    ('external-api.payment', 'external-api', 'backend'),
    ('external-api.mail', 'external-api', 'backend'),
    ('external-api.map', 'external-api', 'backend'),
    ('ai-app.personal', 'ai-app', 'app')
)
UPDATE OR IGNORE subcategories SET category_id = v.new_category
FROM v
WHERE subcategories.id = v.id AND subcategories.category_id = v.old_category
  AND EXISTS (SELECT 1 FROM categories WHERE id = v.new_category);

-- 中身と、置き換えの相手が分かる名前にする。
WITH v (id, old_name, new_name) AS (
  VALUES
    ('frontend.form', 'フォーム・入力', 'フォーム'),
    ('frontend.style', 'CSS の書き方', 'CSS の枠組み'),
    ('frontend.ai-ui', 'AI 向けの画面部品', 'AI チャットの UI 部品'),
    ('frontend.three', '3D・シェーダー', '3D'),
    ('app.video', '動画づくり', 'コードで動画を作る'),
    ('app.record', '画面の記録', '画面録画'),
    ('external-api.payment', '決済', '決済・課金'),
    ('external-api.mail', 'メール・通知', 'メール送信'),
    ('database.filesystem', 'ファイルとして使うしくみ', 'ストレージのマウント'),
    ('database.pipeline', 'データの加工・連携', '文書の読み取り(PDF など)'),
    ('infra.selfhost', 'セルフホスト', 'セルフホスト用の PaaS'),
    ('infra.sandbox', 'サンドボックス', 'クラウドのサンドボックス'),
    ('infra.network', 'CDN・ドメイン', '独自ドメインの管理'),
    ('devops.release', 'デプロイ・リリース', '段階リリース・見守り'),
    ('security.access', 'アクセス制御・通信の保護', 'アクセス制御'),
    ('dev-tools.history', '変更の履歴管理', 'Git に代わるバージョン管理'),
    ('ai-dev-tools.ade', 'ADE（AI 開発環境）', 'ADE(並列エージェントの作業環境)'),
    ('ai-dev-tools.cloud-fleet', 'クラウドで任せるエージェント群', 'クラウドで任せるエージェント'),
    ('ai-dev-tools.skill', 'スキル集', 'スキル集(開発の進め方)'),
    ('ai-dev-tools.understand', 'コード・ライブラリ文書の理解', 'コードベースの解説'),
    ('ai-app.kit', 'AI の SDK・ライブラリ', 'モデル呼び出しのライブラリ'),
    ('ai-app.framework', 'エージェントのフレームワーク', 'エージェントのフレームワーク・SDK'),
    ('ai-model.convert', '翻訳・変換のモデル', '翻訳のモデル'),
    ('app.meeting', '会議・通話', '会議メモ'),
    ('app.browser', 'ブラウザ・拡張機能', 'リンクのコピー(拡張機能)')
)
UPDATE OR IGNORE subcategories SET name = v.new_name
FROM v WHERE subcategories.id = v.id AND subcategories.name = v.old_name;

-- 置き換えの相手が違うのに、ほかの小分類に混ざっていたものの置き場を足す。
WITH v (id, category_id, name) AS (
  VALUES
    ('language.effect', 'language', 'エラー処理・非同期処理の土台'),
    ('language.image', 'language', '画像処理'),
    ('language.qr', 'language', 'QR・バーコードの生成'),
    ('frontend.classname', 'frontend', 'クラス名の結合'),
    ('frontend.css-feature', 'frontend', 'CSS の機能'),
    ('frontend.sheet', 'ui', 'ドロワー・ダイアログ'),
    ('frontend.input', 'ui', '入力欄の部品'),
    ('frontend.carousel', 'ui', 'カルーセル'),
    ('frontend.avatar', 'ui', 'アバター生成'),
    ('frontend.code-view', 'ui', 'コード・差分の表示'),
    ('frontend.gen-ui', 'ui', 'Generative UI'),
    ('frontend.shader', 'ui', 'シェーダー・GPU 描画'),
    ('design.video-ai', 'design', 'AI で動画を作る'),
    ('app-build.next-adapter', 'app-build', 'Next.js を Vercel 以外で動かす'),
    ('app-build.cross', 'app-build', '複数の端末向けを 1 つのコードで'),
    ('backend.agent-pay', 'backend', 'AI エージェントの決済'),
    ('backend.account', 'backend', '口座・送金の組み込み'),
    ('backend.mail-template', 'backend', 'メールの HTML 作成'),
    ('infra.sandbox-lib', 'infra', 'アプリ内のサンドボックス'),
    ('devops.ci-lint', 'devops', 'GitHub Actions の検査'),
    ('security.bot', 'security', 'ボット対策'),
    ('security.tls', 'security', 'TLS・暗号の診断'),
    ('security.bounty', 'security', 'バグ報奨金'),
    ('dev-tools.tsc', 'dev-tools', 'TypeScript コンパイラ'),
    ('ai-dev-tools.spec', 'ai-dev-tools', '仕様駆動開発'),
    ('ai-dev-tools.skill-knowledge', 'ai-dev-tools', 'スキル集(技術・デザインの知識)'),
    ('ai-dev-tools.lib-docs', 'ai-dev-tools', 'ライブラリ文書を AI に渡す'),
    ('ai-app.bot', 'ai-app', 'チャットボット開発'),
    ('ai-app.search', 'ai-app', 'エージェント用の検索・情報収集'),
    ('ai-app.cli', 'ai-app', '生成 AI の CLI'),
    ('ai-model.serve', 'ai-model', 'モデルの実行・学習サービス'),
    ('app.recall', 'app', '作業履歴の自動記録'),
    ('app.call-translate', 'app', '通話の翻訳')
)
INSERT OR IGNORE INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
SELECT v.id, v.category_id, v.name, 0, 'user', 1, '2027-01-02T00:00:00.000Z'
FROM v WHERE EXISTS (SELECT 1 FROM categories WHERE id = v.category_id);

-- 中身がほかの小分類に分かれて役目を終えたものと、本人が画面で消して以後使っていないものを消す。
-- 技術が入っているか、利用者が名前を変えていれば残す。
WITH v (id, old_name) AS (
  VALUES
    ('language.library', '処理を助けるライブラリ'),
    ('frontend.widget', '単体の UI 部品'),
    ('app-build.extension', 'ブラウザ拡張の開発'),
    ('devops.incident', '障害対応'),
    ('external-api.directory', 'AI 向けの Web 検索・サービス検索'),
    ('ai-dev-tools.autonomous', '任せて動くエージェント'),
    ('ai-dev-tools.orchestrate', '並列エージェントの作業環境'),
    ('ai-app.tool', 'エージェント用ツール'),
    ('dev-tools.cloud-dev', 'クラウドの開発環境'),
    ('app.chat-ai', 'AI チャット'),
    ('app.social', 'SNS・動画サイト'),
    ('app.own', '自作のアプリ'),
    ('app.device', 'パソコン・周辺機器')
)
DELETE FROM subcategories
WHERE EXISTS (SELECT 1 FROM v WHERE v.id = subcategories.id AND v.old_name = subcategories.name)
  AND NOT EXISTS (SELECT 1 FROM tech_subcategories WHERE subcategory_id = subcategories.id);

-- 大分類の中で、近い小分類を隣に置く。一覧に無い小分類は、今の順のまま後ろへ送る。
WITH lists (category_id, ids) AS (VALUES
  ('language',
    '["language.lang","language.ai-lang","language.formal","language.runtime",
      "language.effect","language.schema","language.http","language.image","language.qr"]'
  ),
  ('frontend',
    '["frontend.base","frontend.pattern","frontend.routing","frontend.state","frontend.fetch",
      "frontend.form","frontend.hooks","frontend.hotkey","frontend.i18n","frontend.style",
      "frontend.classname","frontend.css-feature"]'
  ),
  ('ui',
    '["frontend.ui","frontend.headless","frontend.sheet","frontend.input","frontend.carousel",
      "frontend.avatar","frontend.code-view","frontend.icon","frontend.ai-ui",
      "frontend.gen-ui","frontend.motion","frontend.shader","frontend.three","frontend.chart",
      "frontend.diagram","frontend.table"]'
  ),
  ('design',
    '["app.design","app.design-ref","app.asset","app.video","design.video-ai","app.record"]'
  ),
  ('app-build',
    '["app-build.fullstack","app-build.next-adapter","app-build.site","app-build.cross",
      "app-build.mobile","app-build.desktop","app-build.starter"]'
  ),
  ('backend',
    '["backend.web","backend.rpc","backend.job","backend.queue","backend.realtime",
      "backend.auth","external-api.payment","backend.agent-pay","backend.account",
      "external-api.mail","backend.mail-template","external-api.map"]'
  ),
  ('database',
    '["database.relational","database.distributed","database.kv","database.analytics",
      "database.vector","database.search","database.baas","database.stateful","database.sync",
      "database.orm","database.storage","database.filesystem","database.pipeline"]'
  ),
  ('infra',
    '["infra.hosting","infra.drop","infra.vps","infra.selfhost","infra.container",
      "infra.sandbox","infra.sandbox-lib","infra.network","infra.tunnel"]'
  ),
  ('devops',
    '["devops.ci","devops.ci-lint","devops.release","devops.flag","devops.iac",
      "devops.cloud-cli","devops.monitoring","devops.analytics"]'
  ),
  ('security',
    '["security.code","security.pentest","security.dependency","security.secret-scan",
      "security.secret","security.access","security.bot","security.tls","security.bounty",
      "security.vuln","security.ai-safety"]'
  ),
  ('dev-tools',
    '["dev-tools.editor","dev-tools.terminal","dev-tools.package","dev-tools.monorepo",
      "devtools.build","dev-tools.tsc","dev-tools.lint","dev-tools.health",
      "dev-tools.unit-test","dev-tools.browser-test","dev-tools.computer-use",
      "dev-tools.load-test","dev-tools.mock","dev-tools.git-host","dev-tools.history",
      "dev-tools.db-client","dev-tools.docs"]'
  ),
  ('ai-dev-tools',
    '["ai-dev-tools.cli","ai-dev-tools.assist","ai-dev-tools.ade","ai-dev-tools.cloud-fleet",
      "ai-dev-tools.teamwork","ai-dev-tools.factory","ai-dev-tools.harness",
      "ai-dev-tools.spec","ai-dev-tools.instruction","ai-dev-tools.skill-base",
      "ai-dev-tools.skill","ai-dev-tools.skill-knowledge","ai-dev-tools.review",
      "ai-dev-tools.understand","ai-dev-tools.lib-docs","ai-dev-tools.feedback",
      "ai-dev-tools.usage","ai-dev-tools.generate"]'
  ),
  ('ai-app',
    '["ai-app.kit","ai-app.framework","ai-app.bot","ai-app.gateway","ai-app.connect",
      "ai-app.search","ai-app.cli","ai-app.memory","ai-app.eval","ai-app.protocol",
      "ai-app.support"]'
  ),
  ('ai-model',
    '["ai-model.text","ai-model.image","ai-model.video","ai-model.voice","ai-model.decision",
      "ai-model.convert","ai-model.serve","ai-model.local","ai-model.efficiency",
      "ai-model.prompting","ai-model.benchmark"]'
  ),
  ('app',
    '["ai-app.personal","app.recall","app.note","app.task","app.meeting","app.call-translate",
      "app.ime","app.dictation","app.launcher","app.browser"]'
  ),
  ('reference',
    '["reference.article"]'
  )
), listed AS (
  SELECT lists.category_id, item.value AS id, item.key + 1 AS position FROM lists, json_each(lists.ids) AS item
), placed AS (
  SELECT s.id,
         COALESCE(l.position, 100 + ROW_NUMBER() OVER (
           PARTITION BY s.category_id, l.id IS NULL ORDER BY s.sort_order, s.id
         )) AS position
  FROM subcategories s LEFT JOIN listed l ON l.id = s.id AND l.category_id = s.category_id
  WHERE s.category_id IN (SELECT category_id FROM lists)
)
UPDATE subcategories SET sort_order = placed.position FROM placed WHERE subcategories.id = placed.id;

-- 大分類が変わった小分類の技術は、置いてある小分類の大分類に合わせる
-- (settleCategories と同じ決まり。今の大分類に置き場所が残っていれば変えない)。
UPDATE techs
SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    category_id = (
      SELECT s.category_id FROM tech_subcategories ts
      JOIN subcategories s ON s.id = ts.subcategory_id
      JOIN categories c ON c.id = s.category_id
      WHERE ts.tech_id = techs.id
      ORDER BY c.sort_order, c.id LIMIT 1
    )
WHERE id IN (
    SELECT tech_id FROM tech_subcategories WHERE subcategory_id IN (
      'frontend.ui', 'frontend.headless', 'frontend.icon', 'frontend.ai-ui',
      'frontend.motion', 'frontend.three', 'frontend.chart', 'frontend.diagram',
      'frontend.table', 'app.design', 'app.design-ref', 'app.asset',
      'app.video', 'app.record', 'external-api.payment', 'external-api.mail',
      'external-api.map', 'ai-app.personal'
    )
  )
  AND NOT EXISTS (
    SELECT 1 FROM tech_subcategories ts
    JOIN subcategories s ON s.id = ts.subcategory_id
    WHERE ts.tech_id = techs.id AND s.category_id = techs.category_id
  );

-- 中身が「バックエンド・組み込む機能」と「AI アプリ開発」に分かれたので、空になっていれば消す。
DELETE FROM categories
WHERE id = 'external-api' AND name = '外部サービス・API'
  AND NOT EXISTS (SELECT 1 FROM subcategories WHERE category_id = 'external-api')
  AND NOT EXISTS (SELECT 1 FROM techs WHERE category_id = 'external-api');
