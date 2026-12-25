import { z } from "zod";
import { CHOICE_RULES } from "../classification-choices";
import type { ClassifierInput } from "../classifier";

export const CLASSIFY_CHOICE_PROMPT_VERSION = "classify-choice.v1";

/** 一覧に無い ID を返せないよう、選べる ID だけを受け付ける。先に技術が何かを書かせる。 */
export function classifyChoiceSchema(choices: Record<string, string>) {
  return z.strictObject({
    whatItIs: z.string(),
    choice: z.enum(Object.keys(choices)),
  });
}

export const classifyChoiceSystemPrompt = [
  "あなたは技術の分類係です。tech.name の技術そのものが何であるかを考え、一覧の id から1つ選ぶ。",
  "tech.context は、その技術が出てきたメモの抜粋です。メモの話題やほかの技術ではなく、tech.name の技術を分類する。知っている技術なら、その知識を優先する。抜粋は、知らない技術と、同じ名前の技術を見分ける手がかりに使う。",
  "同じ小分類の技術同士が、どちらを使うかと比べられる関係になるように選ぶ。",
  CHOICE_RULES,
].join("\n");

export function classifyChoiceContents(
  tech: ClassifierInput["tech"],
  choices: Record<string, string>,
): string {
  return [
    "# 分類の一覧(id: 説明)",
    ...Object.entries(choices).map(([id, text]) => `${id}: ${text}`),
    "# 技術",
    JSON.stringify({ tech: { name: tech.name, context: excerptAround(tech.context, nameInMemo(tech)) } }),
  ].join("\n");
}

const EXCERPT_CHARS = 600;
const EXCERPT_LEAD = 100;

function nameInMemo(tech: ClassifierInput["tech"]): string {
  return tech.context.toLowerCase().includes(tech.name.toLowerCase())
    ? tech.name
    : (tech.calledAs ?? tech.name);
}

// メモには複数の技術が並び、全文を渡すとメモの話題に引かれる。名前が出てくる行とその次の行だけを渡す。
export function excerptAround(context: string, name: string): string {
  const lines = context.split("\n").filter((line) => line.trim().length > 0);
  const wanted = name.toLowerCase();
  const picked = lines.filter(
    (line, index) =>
      line.toLowerCase().includes(wanted) ||
      (lines[index - 1]?.toLowerCase().includes(wanted) ?? false),
  );
  const text = picked.length > 0 ? picked.join("\n") : context;
  // 長い行の後ろに名前があるときは、名前が切れないように始まりをずらす。
  const at = text.toLowerCase().indexOf(wanted);
  const start = at + wanted.length > EXCERPT_CHARS ? Math.max(0, at - EXCERPT_LEAD) : 0;
  return text.slice(start, start + EXCERPT_CHARS);
}
