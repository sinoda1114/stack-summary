-- 分類の見直し(2026-12-25 のレビュー)。項目は増やさず、名前、組み替え、並びを整える。
-- 技術の置き場所は、小分類をまとめる所と大分類を移す所でだけ動かす。
-- 並びは本人が選んだ順にそろえるので、画面で並べ替えた大分類の順も上書きする。

-- 中に手法(考えさせ方、文脈の渡し方)やライブラリ(検証、HTTP)が入っていることを、大分類の名前で分かるようにする。
UPDATE OR IGNORE categories SET name = 'AI モデル・手法' WHERE id = 'ai-model' AND name = 'AI モデル';
UPDATE OR IGNORE categories SET name = '言語・実行環境・基本ライブラリ' WHERE id = 'language' AND name = '言語・実行環境';

-- 性質の近い大分類を隣に置く。外部サービスはデータの隣、開発ツールは AI コーディングの隣。
WITH v (id, sort_order) AS (
  VALUES
    ('language', 1), ('frontend', 2), ('app-build', 3), ('backend', 4), ('database', 5),
    ('external-api', 6), ('infra', 7), ('devops', 8), ('security', 9), ('dev-tools', 10),
    ('ai-dev-tools', 11), ('ai-app', 12), ('ai-model', 13), ('app', 14), ('reference', 15)
)
UPDATE categories SET sort_order = v.sort_order FROM v WHERE categories.id = v.id;

-- 利用者が変えた名前には触れず、同じ名前が既にあれば変えない。
UPDATE OR IGNORE subcategories SET name = 'バックエンドフレームワーク'
WHERE id = 'backend.web' AND name = 'API フレームワーク';
UPDATE OR IGNORE subcategories SET name = 'フルスタック Web(メタフレームワーク)'
WHERE id = 'app-build.fullstack' AND name = 'フルスタック Web';
UPDATE OR IGNORE subcategories SET name = 'パッケージ・バージョン管理'
WHERE id = 'dev-tools.package' AND name = 'パッケージ管理';
UPDATE OR IGNORE subcategories SET name = 'スキーマ・入力値の検証'
WHERE id = 'language.schema' AND name = '入力値の検証';
UPDATE OR IGNORE subcategories SET name = 'ターミナル・コマンド実行'
WHERE id = 'dev-tools.terminal' AND name = 'ターミナル';
UPDATE OR IGNORE subcategories SET name = 'AI 向けの Web 検索・サービス検索'
WHERE id = 'external-api.directory' AND name = 'サービス・Web の検索 API';
UPDATE OR IGNORE subcategories SET name = 'コード・ライブラリ文書の理解'
WHERE id = 'ai-dev-tools.understand' AND name = 'コードの理解';
UPDATE OR IGNORE subcategories SET name = '秘密情報・パスワードの管理'
WHERE id = 'security.secret' AND name = '秘密情報の管理';
UPDATE OR IGNORE subcategories SET name = '監視・ログ・エラー追跡'
WHERE id = 'devops.monitoring' AND name = '監視・エラー追跡';
UPDATE OR IGNORE subcategories SET name = 'ホスティング・サーバーレス'
WHERE id = 'infra.hosting' AND name = 'ホスティング';

-- ログは監視と同じ製品が担うことが多いので、1 つにまとめる。まとめ先が無ければ何もしない。
-- アプリのまとめる操作と同じく、移した技術は並べた技術の後ろに置く。
INSERT OR IGNORE INTO tech_subcategories (tech_id, subcategory_id)
SELECT ts.tech_id, 'devops.monitoring' FROM tech_subcategories ts
WHERE ts.subcategory_id = 'devops.log'
  AND EXISTS (SELECT 1 FROM subcategories WHERE id = 'devops.monitoring');
DELETE FROM subcategories
WHERE id = 'devops.log' AND EXISTS (SELECT 1 FROM subcategories WHERE id = 'devops.monitoring');

-- サーバーを借りて自分で組む基盤(VPS、IaaS)を、置くだけで動くホスティングと分ける。
-- 画面で消された「プログラミング言語」は、TypeScript などの置き場が他に無いので戻す。
INSERT OR IGNORE INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
VALUES
  ('infra.vps', 'infra', 'VPS・クラウド基盤', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('language.lang', 'language', 'プログラミング言語', 1, 'user', 1, '2026-12-25T00:00:00.000Z');

-- JSX などは画面を書くための記法なので、フロントエンドに置く。
UPDATE OR IGNORE subcategories SET category_id = 'frontend' WHERE id = 'language.markup';

-- 大分類の中で、性質の近い小分類を隣に置く。大分類ごとに、並べたい順で id を書く。消された小分類は無いので飛ばされる。
-- 一覧に無い小分類(あとから足されたもの、別の大分類から移されたもの)は、同じ番号にならないよう後ろへ送る。
WITH lists (category_id, ids) AS (VALUES
  ('language',
    '["language.lang","language.ai-lang","language.formal","language.runtime","language.schema",
      "language.http","language.library"]'
  ),
  ('frontend',
    '["frontend.base","frontend.pattern","language.markup","frontend.ui","frontend.headless",
      "frontend.widget","frontend.ai-ui","frontend.style","frontend.icon","frontend.motion",
      "frontend.three","frontend.chart","frontend.table","frontend.diagram","frontend.state",
      "frontend.fetch","frontend.routing","frontend.form","frontend.hooks","frontend.hotkey",
      "frontend.i18n"]'
  ),
  ('database',
    '["database.relational","database.distributed","database.nosql","database.kv",
      "database.analytics","database.vector","database.search","database.orm","database.baas",
      "database.sync","database.stateful","database.storage","database.filesystem",
      "database.pipeline"]'
  ),
  ('infra',
    '["infra.hosting","infra.vps","infra.selfhost","infra.drop","infra.container","infra.sandbox",
      "infra.network","infra.tunnel"]'
  ),
  ('devops',
    '["devops.ci","devops.release","devops.flag","devops.iac","devops.cloud-cli",
      "devops.monitoring","devops.incident","devops.analytics"]'
  ),
  ('security',
    '["security.dependency","security.code","security.secret-scan","security.pentest",
      "security.secret","security.access","security.vuln","security.ai-safety","security.standard"]'
  ),
  ('ai-model',
    '["ai-model.text","ai-model.image","ai-model.video","ai-model.voice","ai-model.decision",
      "ai-model.convert","ai-model.local","ai-model.efficiency","ai-model.prompting",
      "ai-model.context","ai-model.benchmark"]'
  ),
  ('ai-dev-tools',
    '["ai-dev-tools.ade","ai-dev-tools.cli","ai-dev-tools.assist","ai-dev-tools.autonomous",
      "ai-dev-tools.generate","ai-dev-tools.orchestrate","ai-dev-tools.harness",
      "ai-dev-tools.instruction","ai-dev-tools.skill-base","ai-dev-tools.skill",
      "ai-dev-tools.review","ai-dev-tools.understand","ai-dev-tools.feedback","ai-dev-tools.usage"]'
  ),
  ('dev-tools',
    '["dev-tools.editor","dev-tools.terminal","dev-tools.cloud-dev","devtools.build",
      "dev-tools.package","dev-tools.monorepo","dev-tools.lint","dev-tools.health",
      "dev-tools.unit-test","dev-tools.browser-test","dev-tools.load-test","dev-tools.mock",
      "dev-tools.history","dev-tools.git-host","dev-tools.db-client","dev-tools.docs"]'
  )
), listed AS (
  SELECT lists.category_id, item.value AS id, item.key + 1 AS position FROM lists, json_each(lists.ids) AS item
)
UPDATE subcategories SET sort_order = sort_order + 100
WHERE category_id IN (SELECT category_id FROM lists)
  AND NOT EXISTS (
    SELECT 1 FROM listed WHERE listed.id = subcategories.id AND listed.category_id = subcategories.category_id
  );

WITH lists (category_id, ids) AS (VALUES
  ('language',
    '["language.lang","language.ai-lang","language.formal","language.runtime","language.schema",
      "language.http","language.library"]'
  ),
  ('frontend',
    '["frontend.base","frontend.pattern","language.markup","frontend.ui","frontend.headless",
      "frontend.widget","frontend.ai-ui","frontend.style","frontend.icon","frontend.motion",
      "frontend.three","frontend.chart","frontend.table","frontend.diagram","frontend.state",
      "frontend.fetch","frontend.routing","frontend.form","frontend.hooks","frontend.hotkey",
      "frontend.i18n"]'
  ),
  ('database',
    '["database.relational","database.distributed","database.nosql","database.kv",
      "database.analytics","database.vector","database.search","database.orm","database.baas",
      "database.sync","database.stateful","database.storage","database.filesystem",
      "database.pipeline"]'
  ),
  ('infra',
    '["infra.hosting","infra.vps","infra.selfhost","infra.drop","infra.container","infra.sandbox",
      "infra.network","infra.tunnel"]'
  ),
  ('devops',
    '["devops.ci","devops.release","devops.flag","devops.iac","devops.cloud-cli",
      "devops.monitoring","devops.incident","devops.analytics"]'
  ),
  ('security',
    '["security.dependency","security.code","security.secret-scan","security.pentest",
      "security.secret","security.access","security.vuln","security.ai-safety","security.standard"]'
  ),
  ('ai-model',
    '["ai-model.text","ai-model.image","ai-model.video","ai-model.voice","ai-model.decision",
      "ai-model.convert","ai-model.local","ai-model.efficiency","ai-model.prompting",
      "ai-model.context","ai-model.benchmark"]'
  ),
  ('ai-dev-tools',
    '["ai-dev-tools.ade","ai-dev-tools.cli","ai-dev-tools.assist","ai-dev-tools.autonomous",
      "ai-dev-tools.generate","ai-dev-tools.orchestrate","ai-dev-tools.harness",
      "ai-dev-tools.instruction","ai-dev-tools.skill-base","ai-dev-tools.skill",
      "ai-dev-tools.review","ai-dev-tools.understand","ai-dev-tools.feedback","ai-dev-tools.usage"]'
  ),
  ('dev-tools',
    '["dev-tools.editor","dev-tools.terminal","dev-tools.cloud-dev","devtools.build",
      "dev-tools.package","dev-tools.monorepo","dev-tools.lint","dev-tools.health",
      "dev-tools.unit-test","dev-tools.browser-test","dev-tools.load-test","dev-tools.mock",
      "dev-tools.history","dev-tools.git-host","dev-tools.db-client","dev-tools.docs"]'
  )
), listed AS (
  SELECT lists.category_id, item.value AS id, item.key + 1 AS position FROM lists, json_each(lists.ids) AS item
)
UPDATE subcategories SET sort_order = listed.position FROM listed
WHERE subcategories.id = listed.id AND subcategories.category_id = listed.category_id;

-- 「画面の書き方の記法」と、まとめ先の「監視・ログ・エラー追跡」にある技術は、置いてある小分類の大分類に合わせる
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
    SELECT tech_id FROM tech_subcategories WHERE subcategory_id IN ('language.markup', 'devops.monitoring')
  )
  AND NOT EXISTS (
    SELECT 1 FROM tech_subcategories ts
    JOIN subcategories s ON s.id = ts.subcategory_id
    WHERE ts.tech_id = techs.id AND s.category_id = techs.category_id
  );
