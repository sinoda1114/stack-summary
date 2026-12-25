-- 小分類の中で利用者が並べた順。NULL はまだ並べていない技術で、並べた技術の後ろに自動の順で出す。
ALTER TABLE tech_subcategories ADD COLUMN sort_order INTEGER;
