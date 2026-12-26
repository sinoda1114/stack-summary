-- 小分類の見直し(2026-12-26、本人の指摘)。よく知られた技術を消したあとの中身に、名前を合わせる。
-- 利用者が変えた名前には触れず、同じ名前が既にあれば変えない。

-- 残っているのは SQLite を土台にしたもの(Turso、Cloudflare D1)だけなので、名前をそれに合わせる。
UPDATE OR IGNORE subcategories SET name = 'SQLite 系'
WHERE id = 'database.relational' AND name = 'リレーショナル DB';
-- NewSQL と呼ばれるものの置き場だと分かるようにする。
UPDATE OR IGNORE subcategories SET name = '分散 SQL(NewSQL)'
WHERE id = 'database.distributed' AND name = '分散 SQL';
-- サーバーレスの技術は残っていないので、名前から外す。
UPDATE OR IGNORE subcategories SET name = 'アプリのホスティング'
WHERE id = 'infra.hosting' AND name = 'ホスティング・サーバーレス';
UPDATE OR IGNORE subcategories SET name = 'セルフホスト'
WHERE id = 'infra.selfhost' AND name = '自分で動かすホスティング';
UPDATE OR IGNORE subcategories SET name = '静的サイトの公開'
WHERE id = 'infra.drop' AND name = 'お試し公開';
UPDATE OR IGNORE subcategories SET name = 'サイト制作・CMS'
WHERE id = 'app-build.site' AND name = 'サイト制作';

-- NoSQL は考え方の名前で、中も空なので消す。技術が入っているか、利用者が名前を変えていれば残す。
DELETE FROM subcategories
WHERE id = 'database.nosql' AND name = 'NoSQL'
  AND NOT EXISTS (SELECT 1 FROM tech_subcategories WHERE subcategory_id = 'database.nosql');

-- CMS はサイトを作る道具なので、「サイト制作・CMS」にまとめる。
-- まとめ先が無いか、利用者が CMS の名前を変えていれば何もしない。
-- アプリのまとめる操作と同じく、移した技術は並べた技術の後ろに置く。
INSERT OR IGNORE INTO tech_subcategories (tech_id, subcategory_id)
SELECT ts.tech_id, 'app-build.site' FROM tech_subcategories ts
WHERE ts.subcategory_id = 'external-api.cms'
  AND EXISTS (SELECT 1 FROM subcategories WHERE id = 'external-api.cms' AND name = 'CMS')
  AND EXISTS (SELECT 1 FROM subcategories WHERE id = 'app-build.site');
-- 移した技術の大分類は、もとの大分類にほかの置き場が残っていないときだけ、まとめ先に合わせる。
UPDATE techs SET category_id = (SELECT category_id FROM subcategories WHERE id = 'app-build.site')
WHERE id IN (SELECT tech_id FROM tech_subcategories WHERE subcategory_id = 'external-api.cms')
  AND EXISTS (SELECT 1 FROM subcategories WHERE id = 'external-api.cms' AND name = 'CMS')
  AND EXISTS (SELECT 1 FROM subcategories WHERE id = 'app-build.site')
  AND NOT EXISTS (
    SELECT 1 FROM tech_subcategories ts JOIN subcategories s ON s.id = ts.subcategory_id
    WHERE ts.tech_id = techs.id AND s.category_id = techs.category_id AND s.id <> 'external-api.cms'
  );
DELETE FROM subcategories
WHERE id = 'external-api.cms' AND name = 'CMS'
  AND EXISTS (SELECT 1 FROM subcategories WHERE id = 'app-build.site');
