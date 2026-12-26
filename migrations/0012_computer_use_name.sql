-- 「コンピュータユース」を英語の「Computer Use」に改名する。
-- 画面で別の名前に変えられていたら、その名前を残す。
UPDATE OR IGNORE subcategories SET name = 'Computer Use'
WHERE id = 'dev-tools.computer-use' AND name = 'コンピュータユース';
