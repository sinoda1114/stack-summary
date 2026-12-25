import { generateValidated, type StructuredGenerator } from "./model-output";
import {
  splitRangeSchema,
  splitSystemPrompt,
  type SplitRangeOutput,
} from "./prompts/split.v2";

// 仮。1 回の呼び出しに渡す原文の文字数。Workers AI は応答が 120 秒を超えると時間切れになる。
export const SPLIT_CHUNK_CHARS = 2000;

// これより長い行は文の終わりで区切り、1 行に続けて書かれたメモも分けられるようにする。
const LONG_LINE_CHARS = 300;

const TITLE_FALLBACK_CHARS = 40;

export type SplitMemo = {
  title: string;
  body: string;
  memoDate: string | null;
};

export type SplitPart = {
  memos: SplitMemo[];
  skippedCount: number;
  // 続きの開始位置。原文の終わりまで分けたら null。
  next: number | null;
};

// AI に番号を付けて見せる 1 行。改行、または長い行の途中の切れ目で終わる。
type Unit = { start: number; end: number };

type Range = SplitRangeOutput["memos"][number];

export async function splitNextMemos(
  generator: StructuredGenerator,
  input: { model: string; text: string; start: number },
): Promise<SplitPart> {
  const { units, next } = nextUnits(input.text, input.start);
  if (units.length === 0) {
    return { memos: [], skippedCount: 0, next: null };
  }
  const output = await generateValidated(
    generator,
    {
      model: input.model,
      system: splitSystemPrompt,
      contents: units
        .map((unit, index) => `${index + 1}: ${input.text.slice(unit.start, unit.end)}`)
        .join("\n"),
    },
    splitRangeSchema
      .refine((value) => rangesAreOrdered(value.memos, units.length))
      // メモも除いた件数も 0 件の出力は、読めていないとみなす。
      .refine((value) => value.memos.length + value.skippedCount > 0),
  );
  const ranges = joinSharedLines(output.memos);
  const resumeAt = next === null ? units.length + 1 : resumeLine(ranges, units.length);
  const kept = ranges.filter((range) => range.from < resumeAt);
  return {
    memos: kept.map((range) => cutMemo(input.text, units, range)),
    skippedCount: countGaps(kept, resumeAt),
    next: units[resumeAt - 1]?.start ?? next,
  };
}

function nextUnits(text: string, start: number): { units: Unit[]; next: number | null } {
  const units: Unit[] = [];
  for (const unit of unitsFrom(text, start)) {
    const line = text.slice(unit.start, unit.end);
    // 空行と区切り線には番号を付けない。
    if (/^\s*(?:[-=_*~―─━]\s*){3,}$|^\s*$/u.test(line)) {
      continue;
    }
    // 閉じ括弧などの記号だけの行は、コードの続きなので前の行に含める。
    const previous = units.at(-1);
    if (previous !== undefined && !/[\p{L}\p{N}]/u.test(line)) {
      previous.end = unit.end;
      continue;
    }
    if (units.length > 0 && unit.end - start > SPLIT_CHUNK_CHARS) {
      return { units, next: unit.start };
    }
    units.push(unit);
  }
  return { units, next: null };
}

function* unitsFrom(text: string, start: number): Generator<Unit> {
  let position = start;
  while (position < text.length) {
    const lineFeed = text.indexOf("\n", position);
    const lineEnd = lineFeed === -1 ? text.length : lineFeed;
    while (lineEnd - position > LONG_LINE_CHARS) {
      const end = position + cutLength(text.slice(position, lineEnd));
      yield { start: position, end };
      position = end;
    }
    yield { start: position, end: lineEnd };
    position = lineEnd + 1;
  }
}

// 文の終わり、無ければ空白で切る。URL の途中の ? や、絵文字の途中では切らない。
function cutLength(line: string): number {
  const head = [...line.slice(0, LONG_LINE_CHARS * 2)].slice(0, LONG_LINE_CHARS).join("");
  const cut =
    /^.*(?:[。！？]|[.!?](?=\s))/su.exec(head) ?? /^.*\s/su.exec(head);
  return cut?.[0].length ?? head.length;
}

function rangesAreOrdered(ranges: readonly Range[], unitCount: number): boolean {
  return ranges.every(
    (range, index) =>
      range.from >= (ranges[index - 1]?.to ?? 1) &&
      range.to >= range.from &&
      range.to <= unitCount,
  );
}

// 1 行に 2 つの話題があると、同じ行が 2 件に入る。行より細かくは切れないので 1 件にまとめる。
function joinSharedLines(ranges: readonly Range[]): Range[] {
  const joined: Range[] = [];
  for (const range of ranges) {
    const previous = joined.at(-1);
    if (previous?.to === range.from) {
      joined[joined.length - 1] = { ...previous, to: range.to };
    } else {
      joined.push(range);
    }
  }
  return joined;
}

// 次の回の先頭にする行。端まで続くメモと、端に残った見出しは、続きと一緒に読み直す。
// 先頭の行から端まで 1 つに続くときは、読み直しても進まないので、そこで切る。
function resumeLine(ranges: readonly Range[], unitCount: number): number {
  const last = ranges.at(-1);
  if (last !== undefined && last.to < unitCount) {
    return last.to + 1;
  }
  // メモが 0 件なら、次のメモの見出しかもしれない最後の 1 行だけを読み直す。
  const resumeAt = last?.from ?? unitCount;
  return resumeAt > 1 ? resumeAt : unitCount + 1;
}

// どのメモにも入らなかった行のかたまりを数える。モデルの数え忘れで、抜けた行が見えなくなるのを防ぐ。
function countGaps(ranges: readonly Range[], endLine: number): number {
  let expected = 1;
  let gaps = 0;
  for (const range of ranges) {
    if (range.from > expected) {
      gaps += 1;
    }
    expected = range.to + 1;
  }
  return expected < endLine ? gaps + 1 : gaps;
}

function cutMemo(text: string, units: readonly Unit[], range: Range): SplitMemo {
  const first = units[range.from - 1];
  const last = units[range.to - 1];
  if (first === undefined || last === undefined) {
    throw new Error("行の範囲が原文に合いません");
  }
  const body = text.slice(first.start, last.end).trim();
  return { title: titleOf(range.title, body), body, memoDate: range.memoDate };
}

function titleOf(title: string, body: string): string {
  const trimmed = title.trim();
  if (trimmed.length > 0) {
    return trimmed;
  }
  const firstLine = body.split("\n", 1)[0] ?? "";
  return [...firstLine].slice(0, TITLE_FALLBACK_CHARS).join("");
}
