-- 「ブラウザのテスト・操作」は何の置き場か伝わりにくいので、通りのよい「E2E テスト」にする。
-- 利用者が名前を変えていたら、そのままにする。
UPDATE OR IGNORE subcategories SET name = 'E2E テスト'
WHERE id = 'dev-tools.browser-test' AND name = 'ブラウザのテスト・操作';

-- AI がブラウザや画面を操作するための道具は、テストとは使い道が違うので、置き場を分ける。
-- 「E2E テスト」のすぐ後ろに並べる。あとの小分類は 1 つずつ後ろへ送る。
UPDATE subcategories SET sort_order = sort_order + 1
WHERE category_id = 'dev-tools'
  AND sort_order > (SELECT sort_order FROM subcategories WHERE id = 'dev-tools.browser-test')
  AND NOT EXISTS (SELECT 1 FROM subcategories WHERE id = 'dev-tools.computer-use');
INSERT OR IGNORE INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
SELECT 'dev-tools.computer-use', 'dev-tools', 'コンピュータユース',
       COALESCE((SELECT sort_order + 1 FROM subcategories WHERE id = 'dev-tools.browser-test'), 0),
       'user', 1, '2026-12-26T00:00:00.000Z';
