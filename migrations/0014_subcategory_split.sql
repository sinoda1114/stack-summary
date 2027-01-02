-- 小分類の見直し(2027-01-02、本人の了承)。性質の違う技術が混ざっていた小分類を分け、名前を中身に合わせる。
-- 利用者が変えた名前には触れない。同じ名前の小分類が既にあれば、足さない。何度流しても同じ結果になる。
-- 技術をどの小分類へ移すかは本番のデータの話なので、ここでは扱わない。
-- 足す小分類は、もとの小分類のすぐ後ろに置く。もとの小分類が無ければ、大分類の末尾に置く。

-- 「画像・デザイン」には、画面を設計するキャンバス、見本を集めたサイト、宣伝用の画像を作る道具が混ざっていた。
UPDATE OR IGNORE subcategories SET name = 'UI デザインツール'
WHERE id = 'app.design' AND name = '画像・デザイン';
-- どちらも「UI デザインツール」のすぐ後ろに入れるので、後から足すほうが前に来る。並びは UI デザインツール、デザインの実例集、画像・素材づくり。
UPDATE subcategories SET sort_order = sort_order + 1
WHERE category_id = 'app'
  AND sort_order > (SELECT sort_order FROM subcategories WHERE id = 'app.design')
  AND NOT EXISTS (SELECT 1 FROM subcategories WHERE id = 'app.asset' OR (category_id = 'app' AND name = '画像・素材づくり'));
INSERT OR IGNORE INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
SELECT 'app.asset', 'app', '画像・素材づくり',
       COALESCE((SELECT sort_order + 1 FROM subcategories WHERE id = 'app.design'),
                (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM subcategories WHERE category_id = 'app')),
       'user', 1, '2027-01-02T00:00:00.000Z';
UPDATE subcategories SET sort_order = sort_order + 1
WHERE category_id = 'app'
  AND sort_order > (SELECT sort_order FROM subcategories WHERE id = 'app.design')
  AND NOT EXISTS (SELECT 1 FROM subcategories WHERE id = 'app.design-ref' OR (category_id = 'app' AND name = 'デザインの実例集'));
INSERT OR IGNORE INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
SELECT 'app.design-ref', 'app', 'デザインの実例集',
       COALESCE((SELECT sort_order + 1 FROM subcategories WHERE id = 'app.design'),
                (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM subcategories WHERE category_id = 'app')),
       'user', 1, '2027-01-02T00:00:00.000Z';

-- 「複数エージェントの管理」には、手元で並べて動かす道具、クラウドのまとめ役に任せる機能、
-- 人とエージェントが同じ場所で働く道具、開発の工程を自動で回す道具が混ざっていた。
-- もとの小分類は、いちばん件数の多い「手元で並べて動かす道具」の置き場にする。
UPDATE OR IGNORE subcategories SET name = '並列エージェントの作業環境'
WHERE id = 'ai-dev-tools.orchestrate' AND name = '複数エージェントの管理';
-- 後から足すほうが前に来る。並びは 並列エージェントの作業環境、クラウドで任せるエージェント群、人とエージェントの共同作業。
UPDATE subcategories SET sort_order = sort_order + 1
WHERE category_id = 'ai-dev-tools'
  AND sort_order > (SELECT sort_order FROM subcategories WHERE id = 'ai-dev-tools.orchestrate')
  AND NOT EXISTS (SELECT 1 FROM subcategories WHERE id = 'ai-dev-tools.teamwork' OR (category_id = 'ai-dev-tools' AND name = '人とエージェントの共同作業'));
INSERT OR IGNORE INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
SELECT 'ai-dev-tools.teamwork', 'ai-dev-tools', '人とエージェントの共同作業',
       COALESCE((SELECT sort_order + 1 FROM subcategories WHERE id = 'ai-dev-tools.orchestrate'),
                (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM subcategories WHERE category_id = 'ai-dev-tools')),
       'user', 1, '2027-01-02T00:00:00.000Z';
UPDATE subcategories SET sort_order = sort_order + 1
WHERE category_id = 'ai-dev-tools'
  AND sort_order > (SELECT sort_order FROM subcategories WHERE id = 'ai-dev-tools.orchestrate')
  AND NOT EXISTS (SELECT 1 FROM subcategories WHERE id = 'ai-dev-tools.cloud-fleet' OR (category_id = 'ai-dev-tools' AND name = 'クラウドで任せるエージェント群'));
INSERT OR IGNORE INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
SELECT 'ai-dev-tools.cloud-fleet', 'ai-dev-tools', 'クラウドで任せるエージェント群',
       COALESCE((SELECT sort_order + 1 FROM subcategories WHERE id = 'ai-dev-tools.orchestrate'),
                (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM subcategories WHERE category_id = 'ai-dev-tools')),
       'user', 1, '2027-01-02T00:00:00.000Z';
-- 開発の工程そのものを自動で回す道具(Archon、Cezar)の置き場。
-- 同じ名前の小分類が AI コーディングに既にあれば(本番は利用者が画面から作成済み)、足さない。
UPDATE subcategories SET sort_order = sort_order + 1
WHERE category_id = 'ai-dev-tools'
  AND sort_order > (SELECT sort_order FROM subcategories WHERE id = 'ai-dev-tools.harness')
  AND NOT EXISTS (SELECT 1 FROM subcategories WHERE id = 'ai-dev-tools.factory' OR (category_id = 'ai-dev-tools' AND name = 'Software Factory'));
INSERT OR IGNORE INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
SELECT 'ai-dev-tools.factory', 'ai-dev-tools', 'Software Factory',
       COALESCE((SELECT sort_order + 1 FROM subcategories WHERE id = 'ai-dev-tools.harness'),
                (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM subcategories WHERE category_id = 'ai-dev-tools')),
       'user', 1, '2027-01-02T00:00:00.000Z';

-- 「エージェント開発キット」には、エージェントを一から組んで動かす枠組みと、モデルや既製のエージェントを呼ぶ部品が混ざっていた。
UPDATE OR IGNORE subcategories SET name = 'AI の SDK・ライブラリ'
WHERE id = 'ai-app.kit' AND name = 'エージェント開発キット';
UPDATE subcategories SET sort_order = sort_order + 1
WHERE category_id = 'ai-app'
  AND sort_order > (SELECT sort_order FROM subcategories WHERE id = 'ai-app.kit')
  AND NOT EXISTS (SELECT 1 FROM subcategories WHERE id = 'ai-app.framework' OR (category_id = 'ai-app' AND name = 'エージェントのフレームワーク'));
INSERT OR IGNORE INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
SELECT 'ai-app.framework', 'ai-app', 'エージェントのフレームワーク',
       COALESCE((SELECT sort_order + 1 FROM subcategories WHERE id = 'ai-app.kit'),
                (SELECT COALESCE(MAX(sort_order), 0) + 1 FROM subcategories WHERE category_id = 'ai-app')),
       'user', 1, '2027-01-02T00:00:00.000Z';

-- 通りのよい名前にする。ベンチマークの中身は、モデルよりもエージェントや開発ツールを比べるものが多い。
UPDATE OR IGNORE subcategories SET name = 'エージェント用ツール'
WHERE id = 'ai-app.tool' AND name = 'エージェントに持たせる道具';
UPDATE OR IGNORE subcategories SET name = 'AI ベンチマーク'
WHERE id = 'ai-model.benchmark' AND name = '性能の比較';

-- 「画面の書き方の記法」は 1 件だけなので、「画面の設計・書き方」にまとめる。
-- まとめ先が無いか、利用者がどちらかの名前を変えていれば何もしない。大分類は同じなので、技術の大分類は変えない。
INSERT OR IGNORE INTO tech_subcategories (tech_id, subcategory_id)
SELECT ts.tech_id, 'frontend.pattern' FROM tech_subcategories ts
WHERE ts.subcategory_id = 'language.markup'
  AND EXISTS (SELECT 1 FROM subcategories WHERE id = 'language.markup' AND name = '画面の書き方の記法' AND category_id = 'frontend')
  AND EXISTS (SELECT 1 FROM subcategories WHERE id = 'frontend.pattern' AND name = '画面の設計・書き方' AND category_id = 'frontend');
DELETE FROM subcategories
WHERE id = 'language.markup' AND name = '画面の書き方の記法' AND category_id = 'frontend'
  AND EXISTS (SELECT 1 FROM subcategories WHERE id = 'frontend.pattern' AND name = '画面の設計・書き方' AND category_id = 'frontend');

-- よく知られた技術を消して空になり、珍しい道具が入る見込みも薄い置き場を消す。
-- 技術が入っているか、利用者が名前を変えていれば残す。
DELETE FROM subcategories
WHERE ((id = 'backend.auth-spec' AND name = '認証の規格')
    OR (id = 'security.standard' AND name = '監査・規制の基準')
    OR (id = 'ai-model.context' AND name = '文脈の渡し方')
    OR (id = 'reference.term' AND name = '開発の用語')
    OR (id = 'reference.principle' AND name = '設計の考え方'))
  AND NOT EXISTS (SELECT 1 FROM tech_subcategories WHERE subcategory_id = subcategories.id);
