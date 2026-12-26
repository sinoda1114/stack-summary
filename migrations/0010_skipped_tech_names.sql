-- 消した技術の名前。取り込みは、ここにある名前を技術として作り直さず、メモの言及に留める。
-- メモの画面から登録し直すか、消した操作を取り消すと、名前はここから外れる。
CREATE TABLE skipped_tech_names (
  name_key    TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
