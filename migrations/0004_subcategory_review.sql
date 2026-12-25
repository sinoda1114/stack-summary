-- 「何をするものか」で分ける決まりに合わない「会社・団体・製品群」をなくす。技術が残っていれば消さない。
DELETE FROM subcategories
WHERE id = 'reference.vendor'
  AND NOT EXISTS (SELECT 1 FROM tech_subcategories WHERE subcategory_id = 'reference.vendor');

-- 何を比べる置き場かが名前で分かるようにする。利用者が変えた名前には触れず、同じ名前が既にあれば変えない。
UPDATE OR IGNORE subcategories SET name = 'GitHub とその代替'
WHERE id = 'dev-tools.git-host' AND name = 'Git ホスティング';

-- MCP やスキルをまとめて中継するもの(Executor、Composio など)の置き場にし、「モデルの中継」の隣に置く。
UPDATE OR IGNORE subcategories SET name = 'MCP・スキルの中継'
WHERE id = 'ai-app.connect' AND name = '外部サービスとの連携';
UPDATE subcategories SET sort_order = 6 WHERE id = 'ai-app.connect' AND sort_order = 7;
UPDATE subcategories SET sort_order = 7 WHERE id = 'ai-app.protocol' AND sort_order = 6;

-- AI が書くこと、AI の書いたコードを確かめることを重視した言語と、証明で正しさを確かめる道具を分ける。
INSERT OR IGNORE INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
VALUES
  ('language.ai-lang', 'language', 'AI 向けプログラミング言語', 2, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('language.formal', 'language', '形式検証', 3, 'user', 1, '2026-12-25T00:00:00.000Z'),
  ('devops.analytics', 'devops', 'アクセス解析', 9, 'user', 1, '2026-12-25T00:00:00.000Z');
-- 並び順は 0003 の値のままのときだけ直し、本番に先に入れた SQL と重ねても動かないようにする。
UPDATE subcategories SET sort_order = 4 WHERE id = 'language.markup' AND sort_order = 2;
UPDATE subcategories SET sort_order = 5 WHERE id = 'language.runtime' AND sort_order = 3;
UPDATE subcategories SET sort_order = 6 WHERE id = 'language.schema' AND sort_order = 4;
UPDATE subcategories SET sort_order = 7 WHERE id = 'language.http' AND sort_order = 5;
UPDATE subcategories SET sort_order = 8 WHERE id = 'language.library' AND sort_order = 6;
