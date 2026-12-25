-- 利用者が全体図で付ける印。スターは評価の強さ(0 から 5)、注目とお気に入りはオンかオフ。
ALTER TABLE techs ADD COLUMN stars INTEGER NOT NULL DEFAULT 0 CHECK (stars BETWEEN 0 AND 5);
ALTER TABLE techs ADD COLUMN following INTEGER NOT NULL DEFAULT 0 CHECK (following IN (0, 1));
ALTER TABLE techs ADD COLUMN favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1));
