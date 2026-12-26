-- 「ブラウザのテスト・操作」は何の置き場か伝わりにくいので、通りのよい「E2E テスト」にする。
-- 利用者が名前を変えていたら、そのままにする。
UPDATE OR IGNORE subcategories SET name = 'E2E テスト'
WHERE id = 'dev-tools.browser-test' AND name = 'ブラウザのテスト・操作';
