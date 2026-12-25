import { TECH_STATUS_LABELS, type TechStatus } from "../../shared/labels";
import { rankByQuestion } from "./relevance";

const MEMO_LIMIT = 40;
const TECH_LIMIT = 80;
const BODY_LIMIT = 2000;
const REASON_LIMIT = 200;

export type InquiryMemo = {
  title: string;
  body: string;
  memoDate: string | null;
};

export type InquiryTech = {
  name: string;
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

/** 質問に近いメモと技術を上限まで選ぶ。近いものが足りなければ、新しい順で埋める。 */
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
      `SELECT t.name, t.status, t.reason,
              (SELECT group_concat(a.alias, ' ') FROM tech_aliases a WHERE a.tech_id = t.id) AS aliases
       FROM techs t
       ORDER BY t.updated_at DESC, t.name ASC`,
    )
    .all<{
      name: string;
      status: TechStatus;
      reason: string | null;
      aliases: string | null;
    }>();
  const rankedMemos = rankByQuestion(
    question,
    memos.results,
    (memo) => `${memo.title}\n${memo.body}`,
  );
  const rankedTechs = rankByQuestion(
    question,
    techs.results,
    (tech) => `${tech.name}\n${tech.aliases ?? ""}\n${tech.reason ?? ""}`,
  );
  let detailTruncated = false;
  const clippedMemos = rankedMemos.slice(0, MEMO_LIMIT).map((memo) => {
    const body = clip(memo.body, BODY_LIMIT);
    detailTruncated = detailTruncated || body.clipped;
    return {
      title: memo.title,
      body: body.text,
      memoDate: memo.memo_date,
    };
  });
  const clippedTechs = rankedTechs.slice(0, TECH_LIMIT).map((tech) => {
    const reason = tech.reason === null ? null : clip(tech.reason, REASON_LIMIT);
    detailTruncated = detailTruncated || (reason?.clipped ?? false);
    return {
      name: tech.name,
      status: TECH_STATUS_LABELS[tech.status],
      reason: reason === null ? null : reason.text,
    };
  });
  return {
    memos: clippedMemos,
    techs: clippedTechs,
    memoTotal: memos.results.length,
    techTotal: techs.results.length,
    memoTruncated: memos.results.length > MEMO_LIMIT,
    techTruncated: techs.results.length > TECH_LIMIT,
    detailTruncated,
  };
}

function clip(text: string, max: number): { text: string; clipped: boolean } {
  if (text.length <= max) {
    return { text, clipped: false };
  }
  return { text: `${text.slice(0, max)}…`, clipped: true };
}
