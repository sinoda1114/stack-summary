import type { ExtractTechOutput } from "../ai/prompts/extract.v2";
import type { SplitMemo, SplitPart } from "../ai/split-memos";
import type { SavedMemo } from "../db/memos";
import {
  IMPORT_STEP_RETRY,
  applyExtractions,
  classifyImportTechs,
  extractSavedMemo,
  failImport,
  finishImport,
  loadOfferedTags,
  loadSavedImport,
  markImportProcessing,
  saveImportMemos,
  splitImport,
  type ImportRunner,
  type SavedImport,
} from "./import-steps";
import { relateSavedMemos } from "./relate-techs";

export type ImportStepRunner = {
  do<T>(
    name: string,
    config: typeof IMPORT_STEP_RETRY,
    callback: () => Promise<T>,
  ): Promise<T>;
};

const CLASSIFY_BATCH = 25;

export async function executeImport(
  step: ImportStepRunner,
  runner: ImportRunner,
  importId: string,
  resume = false,
): Promise<void> {
  try {
    await step.do("start", IMPORT_STEP_RETRY, async () => {
      await markImportProcessing(runner, importId);
    });
    const saved = resume
      ? await step.do("resume", IMPORT_STEP_RETRY, () => loadSavedImport(runner, importId))
      : null;
    const { memos, skippedCount } = saved ?? (await splitAndSave(step, runner, importId));
    // 抽出で見せた一覧と、保存で照らす一覧を同じにする。
    const tags = await step.do("tags", IMPORT_STEP_RETRY, () => loadOfferedTags(runner));
    const pairs: { memo: SavedMemo; extracted: ExtractTechOutput }[] = [];
    for (const memo of memos) {
      const extracted = await step.do(
        `extract:${memo.id}`,
        IMPORT_STEP_RETRY,
        () => extractSavedMemo(runner, memo, tags),
      );
      pairs.push({ memo, extracted });
    }
    const applied = await step.do("resolve", IMPORT_STEP_RETRY, () =>
      applyExtractions(runner, importId, pairs, tags),
    );
    const unclassified: string[] = [];
    // 1 ステップの制限時間は既定で 10 分。技術が多くても収まり、やり直しも小さく済むように分ける。
    const techs = applied.techs.filter(
      (tech, index, all) => all.findIndex((item) => item.techId === tech.techId) === index,
    );
    for (let from = 0; from < techs.length; from += CLASSIFY_BATCH) {
      const failed = await step.do(`classify:${from}`, IMPORT_STEP_RETRY, () =>
        classifyImportTechs(runner, runner.classifier, techs.slice(from, from + CLASSIFY_BATCH)),
      );
      unclassified.push(...failed);
    }
    await step.do("relate", IMPORT_STEP_RETRY, () =>
      relateSavedMemos(runner, runner.relationJudge, memos),
    );
    await step.do("finish", IMPORT_STEP_RETRY, async () => {
      await finishImport(runner, importId, {
        memoCount: memos.length,
        skippedCount,
        notes:
          unclassified.length === 0
            ? applied.notes
            : [...applied.notes, `分類できませんでした: ${unclassified.join(", ")}`],
      });
    });
  } catch (error) {
    await step.do("fail", IMPORT_STEP_RETRY, async () => {
      await failImport(runner, importId, error);
    });
  }
}

async function splitAndSave(
  step: ImportStepRunner,
  runner: ImportRunner,
  importId: string,
): Promise<SavedImport> {
  const splitMemos: SplitMemo[] = [];
  let skippedCount = 0;
  let start: number | null = 0;
  while (start !== null) {
    const from: number = start;
    const part: SplitPart = await step.do(`split:${from}`, IMPORT_STEP_RETRY, () =>
      splitImport(runner, importId, from),
    );
    splitMemos.push(...part.memos);
    skippedCount += part.skippedCount;
    start = part.next;
  }
  const memos = await step.do("save", IMPORT_STEP_RETRY, () =>
    saveImportMemos(runner, importId, splitMemos, skippedCount),
  );
  return { memos, skippedCount };
}
