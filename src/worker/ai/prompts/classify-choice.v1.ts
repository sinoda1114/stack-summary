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

const INSTRUCTIONS = [
  "あなたは技術の分類係です。tech.name の技術そのものが何であるかを考え、一覧の id から1つ選ぶ。",
  "tech.context は、その技術が出てきたメモの抜粋です。メモの話題やほかの技術ではなく、tech.name の技術を分類する。知っている技術なら、その知識を優先する。抜粋は、知らない技術と、同じ名前の技術を見分ける手がかりに使う。",
  "同じ小分類の技術同士が、どちらを使うかと比べられる関係になるように選ぶ。",
  CHOICE_RULES,
].join("\n");

/** 一覧はどの技術でも同じなので、キャッシュが効くよう、技術と分けて指示の側に置く。 */
export function classifyChoiceSystem(choices: Record<string, string>): string {
  return [
    INSTRUCTIONS,
    "# 分類の一覧(id: 説明)",
    ...Object.entries(choices).map(([id, text]) => `${id}: ${text}`),
  ].join("\n");
}

export function classifyChoiceContents(tech: ClassifierInput["tech"]): string {
  return [
    "# 技術",
    JSON.stringify({ tech: { name: tech.name, context: excerptAround(tech.context, [tech.name, ...(tech.otherNames ?? [])]) } }),
  ].join("\n");
}

const EXCERPT_CHARS = 600;
const EXCERPT_LEAD = 100;

// メモには複数の技術が並び、全文を渡すとメモの話題に引かれる。名前が出てくる行とその次の行だけを渡す。
export function excerptAround(context: string, names: readonly string[]): string {
  const lines = context.split("\n").filter((line) => line.trim().length > 0);
  // Go を MongoDB の一部として拾わないよう、独立した語を先に探す。
  for (const pattern of [namePattern(names, true), namePattern(names, false)]) {
    const picked = lines.filter(
      (line, index) => pattern.test(line) || pattern.test(lines[index - 1] ?? ""),
    );
    if (picked.length > 0) {
      const text = picked.join("\n");
      // 長い行の後ろに名前があるときは、名前が切れないように始まりをずらす。
      const found = pattern.exec(text);
      const end = found === null ? 0 : found.index + found[0].length;
      const start = found !== null && end > EXCERPT_CHARS ? Math.max(0, found.index - EXCERPT_LEAD) : 0;
      return text.slice(start, start + EXCERPT_CHARS);
    }
  }
  return context.slice(0, EXCERPT_CHARS);
}

function namePattern(names: readonly string[], wholeWord: boolean): RegExp {
  const parts = names
    .filter((name) => name.trim().length > 0)
    .map((name) => {
      const text = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return wholeWord ? `(?<![A-Za-z0-9])${text}(?![A-Za-z0-9])` : text;
    });
  return new RegExp(parts.join("|"), "i");
}
