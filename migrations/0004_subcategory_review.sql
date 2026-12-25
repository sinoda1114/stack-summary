-- 「何をするものか」で分ける決まりに合わない「会社・団体・製品群」をなくす。技術が残っていれば消さない。
DELETE FROM subcategories
WHERE id = 'reference.vendor'
  AND NOT EXISTS (SELECT 1 FROM tech_subcategories WHERE subcategory_id = 'reference.vendor');

-- 何を比べる置き場かが名前で分かるようにする。利用者が変えた名前には触れない。
UPDATE subcategories SET name = 'GitHub とその代替'
WHERE id = 'dev-tools.git-host' AND name = 'Git ホスティング';

-- MCP やスキルをまとめて中継するもの(Executor、Composio など)の置き場にし、「モデルの中継」の隣に置く。
UPDATE subcategories SET name = 'MCP・スキルの中継'
WHERE id = 'ai-app.connect' AND name = '外部サービスとの連携';
UPDATE subcategories SET sort_order = 6 WHERE id = 'ai-app.connect';
UPDATE subcategories SET sort_order = 7 WHERE id = 'ai-app.protocol';
