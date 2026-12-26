-- 利用者が全体図で付けるスター。評価の強さで、0 は付けていない。
ALTER TABLE techs ADD COLUMN stars INTEGER NOT NULL DEFAULT 0 CHECK (stars BETWEEN 0 AND 5);
