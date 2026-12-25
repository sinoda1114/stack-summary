-- 分類の見直し(2026-12-25 のレビュー)。項目は増やさず、名前、組み替え、並びを整える。
-- 技術の置き場所は、小分類をまとめる所と大分類を移す所でだけ動かす。

-- 中に手法(考えさせ方、文脈の渡し方)やライブラリ(検証、HTTP)が入っていることを、大分類の名前で分かるようにする。
UPDATE categories SET name = 'AI モデル・手法' WHERE id = 'ai-model' AND name = 'AI モデル';
UPDATE categories SET name = '言語・実行環境・基本ライブラリ' WHERE id = 'language' AND name = '言語・実行環境';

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

-- 大分類の中で、性質の近い小分類を隣に置く。消された小分類の行は無いので、あるものだけ動く。
WITH v (id, sort_order) AS (
  VALUES
    ('language.lang', 1), ('language.ai-lang', 2), ('language.formal', 3), ('language.runtime', 4),
    ('language.schema', 5), ('language.http', 6), ('language.library', 7),
    ('frontend.base', 1), ('frontend.pattern', 2), ('language.markup', 3), ('frontend.ui', 4),
    ('frontend.headless', 5), ('frontend.widget', 6), ('frontend.ai-ui', 7), ('frontend.style', 8),
    ('frontend.icon', 9), ('frontend.motion', 10), ('frontend.three', 11), ('frontend.chart', 12),
    ('frontend.table', 13), ('frontend.diagram', 14), ('frontend.state', 15), ('frontend.fetch', 16),
    ('frontend.routing', 17), ('frontend.form', 18), ('frontend.hooks', 19), ('frontend.hotkey', 20),
    ('frontend.i18n', 21),
    ('database.relational', 1), ('database.distributed', 2), ('database.nosql', 3), ('database.kv', 4),
    ('database.analytics', 5), ('database.vector', 6), ('database.search', 7), ('database.orm', 8),
    ('database.baas', 9), ('database.sync', 10), ('database.stateful', 11), ('database.storage', 12),
    ('database.filesystem', 13), ('database.pipeline', 14),
    ('infra.hosting', 1), ('infra.vps', 2), ('infra.selfhost', 3), ('infra.drop', 4),
    ('infra.container', 5), ('infra.sandbox', 6), ('infra.network', 7), ('infra.tunnel', 8),
    ('devops.ci', 1), ('devops.release', 2), ('devops.flag', 3), ('devops.iac', 4),
    ('devops.cloud-cli', 5), ('devops.monitoring', 6), ('devops.incident', 7), ('devops.analytics', 8),
    ('security.dependency', 1), ('security.code', 2), ('security.secret-scan', 3), ('security.pentest', 4),
    ('security.secret', 5), ('security.access', 6), ('security.vuln', 7), ('security.ai-safety', 8),
    ('security.standard', 9),
    ('ai-model.text', 1), ('ai-model.image', 2), ('ai-model.video', 3), ('ai-model.voice', 4),
    ('ai-model.decision', 5), ('ai-model.convert', 6), ('ai-model.local', 7), ('ai-model.efficiency', 8),
    ('ai-model.prompting', 9), ('ai-model.context', 10), ('ai-model.benchmark', 11),
    ('ai-dev-tools.ade', 1), ('ai-dev-tools.cli', 2), ('ai-dev-tools.assist', 3),
    ('ai-dev-tools.autonomous', 4), ('ai-dev-tools.generate', 5), ('ai-dev-tools.orchestrate', 6),
    ('ai-dev-tools.harness', 7), ('ai-dev-tools.instruction', 8), ('ai-dev-tools.skill-base', 9),
    ('ai-dev-tools.skill', 10), ('ai-dev-tools.review', 11), ('ai-dev-tools.understand', 12),
    ('ai-dev-tools.feedback', 13), ('ai-dev-tools.usage', 14),
    ('dev-tools.editor', 1), ('dev-tools.terminal', 2), ('dev-tools.cloud-dev', 3), ('devtools.build', 4),
    ('dev-tools.package', 5), ('dev-tools.monorepo', 6), ('dev-tools.lint', 7), ('dev-tools.health', 8),
    ('dev-tools.unit-test', 9), ('dev-tools.browser-test', 10), ('dev-tools.load-test', 11),
    ('dev-tools.mock', 12), ('dev-tools.history', 13), ('dev-tools.git-host', 14),
    ('dev-tools.db-client', 15), ('dev-tools.docs', 16)
)
UPDATE subcategories SET sort_order = v.sort_order FROM v WHERE subcategories.id = v.id;

-- 小分類の大分類が変わった技術は、置いてある小分類の大分類に合わせる(settleCategories と同じ決まり)。
UPDATE techs
SET updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
    category_id = (
      SELECT s.category_id FROM tech_subcategories ts
      JOIN subcategories s ON s.id = ts.subcategory_id
      JOIN categories c ON c.id = s.category_id
      WHERE ts.tech_id = techs.id
      ORDER BY c.sort_order, c.id LIMIT 1
    )
WHERE id IN (SELECT tech_id FROM tech_subcategories)
  AND NOT EXISTS (
    SELECT 1 FROM tech_subcategories ts
    JOIN subcategories s ON s.id = ts.subcategory_id
    WHERE ts.tech_id = techs.id AND s.category_id IS techs.category_id
  );
