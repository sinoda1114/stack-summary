-- 状態の名前とアイコンを、利用者が変えたり足したりできるようにする。未評価は「何も付けていない」なので、行を持たない。
CREATE TABLE tech_statuses (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL UNIQUE,
  icon        TEXT NOT NULL,
  sort_order  INTEGER NOT NULL
);

INSERT INTO tech_statuses (id, name, icon, sort_order)
VALUES
  ('adopted', '採用中', 'check', 0),
  ('want_to_try', '試したい', 'flask', 1),
  ('watching', '様子見', 'eye', 2),
  ('rejected', '見送り', 'ban', 3);

-- 利用者が足した状態。付いている間、techs.status は 'unrated' にする。
-- status の CHECK を広げるには techs の作り直しが要り、外部キーでつながる行を巻き込むので、列を足す。
ALTER TABLE techs ADD COLUMN own_status TEXT REFERENCES tech_statuses(id) ON DELETE SET NULL;
