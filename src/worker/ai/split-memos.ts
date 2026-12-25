import { generateValidated, type StructuredGenerator } from "./model-output";
import {
  SPLIT_PROMPT_VERSION,
  splitRangeSchema,
  splitSystemPrompt,
  type SplitRangeOutput,
} from "./prompts/split.v2";

export { SPLIT_PROMPT_VERSION };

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

type Unit = { start: number; end: number };

export async function splitNextMemos(
  generator: StructuredGenerator,
  input: { model: string; text: string; start: number },
): Promise<SplitPart> {
  const { units, end } = nextUnits(input.text, input.start);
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
      .refine((value) => rangesAreOrdered(value, units.length))
      // 何も数えない出力を通すと、原文が黙って抜け落ちる。
      .refine((value) => value.memos.length + value.skippedCount > 0),
  );
  const memos = output.memos.map((memo) => {
    const start = unitAt(units, memo.from).start;
    const body = input.text.slice(start, unitAt(units, memo.to).end).trim();
    return {
      start,
      reachesEnd: memo.to === units.length,
      memo: { title: titleOf(memo.title, body), body, memoDate: memo.memoDate },
    };
  });
  const isLast = input.text.slice(end).trim().length === 0;
  const last = memos.at(-1);
  // 区切りの端まで続くメモは途中で切れているかもしれないので、次の回でまとめて読み直す。
  if (!isLast && last?.reachesEnd && last.start > unitAt(units, 1).start) {
    memos.pop();
    return {
      memos: memos.map((item) => item.memo),
      skippedCount: output.skippedCount,
      next: last.start,
    };
  }
  return {
    memos: memos.map((item) => item.memo),
    skippedCount: output.skippedCount,
    next: isLast ? null : end,
  };
}

function nextUnits(text: string, start: number): { units: Unit[]; end: number } {
  const units: Unit[] = [];
  let end = start;
  for (const unit of unitsFrom(text, start)) {
    if (units.length > 0 && unit.end - start > SPLIT_CHUNK_CHARS) {
      break;
    }
    end = unit.end;
    if (text.slice(unit.start, unit.end).trim().length > 0) {
      units.push(unit);
    }
  }
  return { units, end };
}

function* unitsFrom(text: string, start: number): Generator<Unit> {
  let position = start;
  while (position < text.length) {
    const lineFeed = text.indexOf("\n", position);
    const lineEnd = lineFeed === -1 ? text.length : lineFeed;
    while (lineEnd - position > LONG_LINE_CHARS) {
      const end = sentenceEnd(text, position);
      yield { start: position, end };
      position = end;
    }
    yield { start: position, end: lineEnd };
    position = lineEnd + 1;
  }
}

function sentenceEnd(text: string, start: number): number {
  const limit = start + LONG_LINE_CHARS;
  const period = text.slice(start, limit).search(/[。！？!?](?![\s\S]*[。！？!?])/u);
  return period === -1 ? limit : start + period + 1;
}

function rangesAreOrdered(output: SplitRangeOutput, unitCount: number): boolean {
  let previous = 0;
  for (const memo of output.memos) {
    if (memo.from <= previous || memo.to < memo.from || memo.to > unitCount) {
      return false;
    }
    previous = memo.to;
  }
  return true;
}

function unitAt(units: readonly Unit[], lineNumber: number): Unit {
  const unit = units[lineNumber - 1];
  if (unit === undefined) {
    throw new Error("行の範囲が原文に合いません");
  }
  return unit;
}

function titleOf(title: string, body: string): string {
  const trimmed = title.trim();
  if (trimmed.length > 0) {
    return trimmed;
  }
  const firstLine = body.split("\n", 1)[0] ?? "";
  return [...firstLine].slice(0, TITLE_FALLBACK_CHARS).join("");
}
