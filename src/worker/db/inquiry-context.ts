import { selectForQuestion } from "./relevance";
import { loadStatusNames, STATUS_OF_T } from "./statuses";

const MEMO_LIMIT = { total: 40, newest: 10 };
const TECH_LIMIT = { total: 80, newest: 20 };
// 質問に当たった場所が切れにくいよう、分割の 1 区切り（約 2000 字）までは渡す。
const BODY_LIMIT = 2000;
const REASON_LIMIT = 200;

export type InquiryMemo = {
  title: string;
  body: string;
  memoDate: string | null;
};

export type InquiryTech = {
  name: string;
  category: string | null;
  status: string;
  reason: string | null;
};

export type InquiryContext = {
  memos: InquiryMemo[];
  techs: InquiryTech[];
  memoTotal: number;
  techTotal: number;
  memoTruncated: boolean;
  techTruncated: boolean;
  detailTruncated: boolean;
};

export async function loadInquiryContext(
  db: D1Database,
  question: string,
): Promise<InquiryContext> {
  const memos = await db
    .prepare(
      `SELECT title, body, memo_date
       FROM memos
       ORDER BY memo_date DESC, created_at DESC, id ASC`,
    )
    .all<{ title: string; body: string; memo_date: string | null }>();
  const techs = await db
    .prepare(
      `SELECT t.name, ${STATUS_OF_T} AS status, t.reason,
              (SELECT group_concat(a.alias, ' ') FROM tech_aliases a WHERE a.tech_id = t.id) AS aliases,
              COALESCE(
                (SELECT group_concat(c.name || ' > ' || s.name, '、' ORDER BY s.sort_order, s.name)
                 FROM tech_subcategories ts
                 JOIN subcategories s ON s.id = ts.subcategory_id
                 JOIN categories c ON c.id = s.category_id
                 WHERE ts.tech_id = t.id),
                (SELECT c.name FROM categories c WHERE c.id = t.category_id)
              ) AS category
       FROM techs t
       ORDER BY t.updated_at DESC, t.name ASC`,
    )
    .all<{
      name: string;
      status: string;
      reason: string | null;
      aliases: string | null;
      category: string | null;
    }>();
  const statusNames = await loadStatusNames(db);
  const statusName = (id: string) => statusNames.get(id) ?? id;
  const chosenMemos = selectForQuestion(
    question,
    memos.results,
    (memo) => `${memo.title}\n${memo.body}`,
    MEMO_LIMIT,
  );
  const chosenTechs = selectForQuestion(
    question,
    techs.results,
    (tech) => `${tech.name}\n${tech.aliases ?? ""}\n${tech.category ?? ""}\n${statusName(tech.status)}\n${tech.reason ?? ""}`,
    TECH_LIMIT,
  );
  let detailTruncated = false;
  const clippedMemos = chosenMemos.map((memo) => {
    const body = clip(memo.body, BODY_LIMIT);
    detailTruncated = detailTruncated || body.clipped;
    return {
      title: memo.title,
      body: body.text,
      memoDate: memo.memo_date,
    };
  });
  const clippedTechs = chosenTechs.map((tech) => {
    const reason = tech.reason === null ? null : clip(tech.reason, REASON_LIMIT);
    detailTruncated = detailTruncated || (reason?.clipped ?? false);
    return {
      name: tech.name,
      category: tech.category,
      status: statusName(tech.status),
      reason: reason === null ? null : reason.text,
    };
  });
  return {
    memos: clippedMemos,
    techs: clippedTechs,
    memoTotal: memos.results.length,
    techTotal: techs.results.length,
    memoTruncated: memos.results.length > MEMO_LIMIT.total,
    techTruncated: techs.results.length > TECH_LIMIT.total,
    detailTruncated,
  };
}

function clip(text: string, max: number): { text: string; clipped: boolean } {
  if (text.length <= max) {
    return { text, clipped: false };
  }
  return { text: `${text.slice(0, max)}…`, clipped: true };
}
