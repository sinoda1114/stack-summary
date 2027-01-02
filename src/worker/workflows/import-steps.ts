import { classifyTech, type Classifier } from "../ai/classifier";
import type { RelationJudge } from "../ai/relation-judge";
import type { NearTechDecision, NearTechQuery } from "../ai/clef-name-match";
import {
  InvalidModelOutput,
  type StructuredGenerator,
} from "../ai/model-output";
import { extractTechs } from "../ai/extract-techs";
import {
  splitNextMemos,
  type SplitMemo,
  type SplitPart,
} from "../ai/split-memos";
import type { ExtractTechOutput } from "../ai/prompts/extract.v2";
import {
  findImportById,
  updateImport,
  type ImportRecord,
} from "../db/imports";
import {
  techIdsInOtherImports,
  writeModelAnnotations,
} from "../db/model-annotations";
import { listImportMemos, upsertSplitMemo, type SavedMemo } from "../db/memos";
import { listTechTags, type TechTag } from "../db/tags";
import { tagNameKey } from "../../shared/tag-name";
import {
  classifyTechRow,
  listCategories,
  listSubcategories,
  upsertAiSubcategory,
} from "../db/taxonomy";
import { aliasKey } from "../ingest/normalize";
import {
  chooseNearTechId,
  listAliasRows,
} from "../ingest/name-candidates";
import { resolveExtractedTech } from "../ingest/resolve-tech";

export const IMPORT_STEP_RETRY = {
  retries: {
    limit: 3,
    delay: "1 second",
    backoff: "exponential",
  },
} as const;

export type ImportRunner = {
  db: D1Database;
  generator: StructuredGenerator;
  modelLight: string;
  modelHeavy: string;
  now: string;
  classifier: Classifier;
  relationJudge: RelationJudge;
  matchNear?: (input: NearTechQuery) => Promise<NearTechDecision>;
};

export async function markImportProcessing(
  runner: ImportRunner,
  importId: string,
): Promise<void> {
  await updateImport(runner.db, importId, {
    status: "processing",
    error: null,
    now: runner.now,
  });
}

export async function splitImport(
  runner: ImportRunner,
  importId: string,
  start: number,
): Promise<SplitPart> {
  const row = await requireImport(runner.db, importId);
  return splitNextMemos(runner.generator, {
    // 原文からメモの範囲、題、日付を決めるので、重いモデルを使う。
    model: runner.modelHeavy,
    text: row.rawText,
    start,
  });
}

export async function saveImportMemos(
  runner: ImportRunner,
  importId: string,
  memos: readonly SplitMemo[],
  skippedCount: number,
): Promise<SavedMemo[]> {
  const saved: SavedMemo[] = [];
  for (const memo of memos) {
    const row = await upsertSplitMemo(runner.db, {
      importId,
      title: memo.title,
      body: memo.body,
      memoDate: memo.memoDate,
      now: runner.now,
    });
    // 同じ本文のメモは 1 行にまとまる。件数を行の数に合わせる。
    if (!saved.some((other) => other.id === row.id)) {
      saved.push(row);
    }
  }
  // 前の分け方のメモも残っているので、今回の数ではなく全部の数を書く。合わないと、やり直すたびに分け直してメモが増える。
  const stored = await listImportMemos(runner.db, importId);
  await updateImport(runner.db, importId, {
    status: "processing",
    memoCount: stored.length,
    skippedCount,
    error: null,
    now: runner.now,
  });
  return saved;
}

export type SavedImport = { memos: SavedMemo[]; skippedCount: number };

/**
 * 前の処理が保存し終えたメモ。分け直すと、違う分け方のメモが二重に残るため、あるものを使う。
 * ほかの取り込みと同じ URL だけのメモは、先の取り込みが持つので含まない。
 * 件数が合わないとき（保存の途中で止まった）は null。
 */
export async function loadSavedImport(
  runner: ImportRunner,
  importId: string,
): Promise<SavedImport | null> {
  const row = await requireImport(runner.db, importId);
  const memos = await listImportMemos(runner.db, importId);
  return memos.length > 0 && memos.length === row.memoCount
    ? { memos, skippedCount: row.skippedCount }
    : null;
}

export function loadOfferedTags(runner: ImportRunner): Promise<TechTag[]> {
  return listTechTags(runner.db);
}

export async function extractSavedMemo(
  runner: ImportRunner,
  memo: SavedMemo,
  tags: readonly TechTag[],
): Promise<ExtractTechOutput> {
  return extractTechs(runner.generator, {
    // メモから技術名、関係、別名、タグを書くので、軽いモデルを使う。
    model: runner.modelLight,
    title: memo.title,
    body: memo.body,
    tagNames: tags.map((tag) => tag.name),
  });
}

export type TechToClassify = { techId: string; otherNames: string[]; context: string };

export async function applyExtractions(
  runner: ImportRunner,
  importId: string,
  pairs: readonly { memo: SavedMemo; extracted: ExtractTechOutput }[],
  tags: readonly TechTag[],
): Promise<{
  techs: TechToClassify[];
  notes: string[];
}> {
  const notes: string[] = [];
  const folded = new Map<string, FoldedTech>();
  const rows =
    runner.matchNear === undefined ? [] : await listAliasRows(runner.db);
  const techs: TechToClassify[] = [];
  const tagIdOf = new Map(tags.map((tag) => [tagNameKey(tag.name), tag.id]));
  for (const pair of pairs) {
    for (const tech of pair.extracted.techs) {
      const context = `${pair.memo.title}\n${pair.memo.body}`;
      const nearTechId =
        runner.matchNear === undefined || tech.relation === "mention"
          ? undefined
          : await chooseNearTechId(runner.db, {
              name: tech.name,
              aliases: tech.aliases,
              context,
              rows,
              match: runner.matchNear,
            });
      const resolved = await resolveExtractedTech(runner.db, {
        memoId: pair.memo.id,
        name: tech.name,
        aliases: tech.aliases,
        relation: tech.relation,
        now: runner.now,
        nearTechId,
      });
      if (resolved.discarded.length > 0) {
        notes.push(`捨てた候補: ${resolved.discarded.join(", ")}`);
      }
      if (resolved.kind === "conflict") {
        notes.push(`別名が複数の技術に分かれました: ${tech.name}`);
        continue;
      }
      if (resolved.kind !== "attached") {
        continue;
      }
      techs.push({ techId: resolved.techId, otherNames: [tech.name, ...tech.aliases], context });
      rememberAliases(resolved, rows);
      const fold = folded.get(resolved.techId) ?? {
        aliases: new Map<string, { key: string; label: string }>(),
        notes: [],
      };
      for (const label of aliasLabels(tech.name, tech.aliases)) {
        fold.aliases.set(label.key, label);
      }
      const incomingKey = aliasKey(tech.name);
      if (resolved.created || incomingKey === resolved.nameKey) {
        fold.notes.push({
          memoId: pair.memo.id,
          // 一覧に無い名前は捨てる。AI に新しいタグを作らせると、1 件だけのタグが増える。
          tagIds: tech.tags.flatMap((name) => tagIdOf.get(tagNameKey(name)) ?? []),
        });
      }
      folded.set(resolved.techId, fold);
    }
  }
  const replaced = [...folded.entries()].filter(([, fold]) => fold.notes.length > 0);
  const elsewhere = await techIdsInOtherImports(
    runner.db,
    importId,
    replaced.map(([techId]) => techId),
  );
  await writeModelAnnotations(
    runner.db,
    replaced.map(([techId, fold]) => ({
      memoId: fold.notes[0]?.memoId ?? "",
      techId,
      aliases: [...fold.aliases.values()],
      tagIds: [],
    })),
    "aliases",
    elsewhere,
  );
  await writeModelAnnotations(
    runner.db,
    replaced.flatMap(([techId, fold]) =>
      fold.notes.map((note) => ({
        memoId: note.memoId,
        techId,
        aliases: [],
        tagIds: note.tagIds,
      })),
    ),
    "tags",
    elsewhere,
  );
  return { techs, notes };
}

/** 答えが形に合わない技術は、前の分類のまま残し、その名前を返す。 */
export async function classifyImportTechs(
  runner: ImportRunner,
  classifier: Classifier,
  techs: readonly TechToClassify[],
): Promise<string[]> {
  const failed: string[] = [];
  if (techs.length === 0) {
    return failed;
  }
  const categories = await listCategories(runner.db);
  const subcategories = await listSubcategories(runner.db);
  const seen = new Set<string>();
  for (const item of techs) {
    if (seen.has(item.techId)) {
      continue;
    }
    seen.add(item.techId);
    const tech = await runner.db
      .prepare(
        `SELECT id, name, category_id, classified_by,
                EXISTS (SELECT 1 FROM tech_subcategories WHERE tech_id = techs.id) AS has_subcategory
         FROM techs WHERE id = ?`,
      )
      .bind(item.techId)
      .first<{
        id: string;
        name: string;
        category_id: string | null;
        classified_by: string | null;
        has_subcategory: number;
      }>();
    if (tech === null || tech.classified_by === "user") {
      continue;
    }
    const accepted = await classifyTech(classifier, {
      tech: { name: tech.name, otherNames: item.otherNames, context: item.context },
      categories,
      subcategories,
    }).catch((error: unknown) => {
      if (error instanceof InvalidModelOutput) {
        return null;
      }
      throw error;
    });
    if (accepted === null) {
      failed.push(tech.name);
      continue;
    }
    const promptVersion = classifier.version;
    switch (accepted.kind) {
      case "classified": {
        // 合う小分類を選べなかっただけなので、同じ大分類で前に付いた小分類は消さない。
        if (
          accepted.subcategories.length === 0 &&
          accepted.categoryId === tech.category_id &&
          tech.has_subcategory === 1
        ) {
          break;
        }
        const subcategoryIds: string[] = [];
        for (const subcategory of accepted.subcategories) {
          switch (subcategory.kind) {
            case "existing":
              subcategoryIds.push(subcategory.subcategoryId);
              break;
            case "new": {
              const createdId = await upsertAiSubcategory(runner.db, {
                categoryId: accepted.categoryId,
                name: subcategory.name,
                now: runner.now,
              });
              subcategoryIds.push(createdId);
              if (!subcategories.some((row) => row.id === createdId)) {
                subcategories.push({
                  id: createdId,
                  categoryId: accepted.categoryId,
                  name: subcategory.name.trim(),
                  examples: [],
                });
              }
              break;
            }
            default: {
              const unexpected: never = subcategory;
              throw new Error(`未知の小分類です: ${String(unexpected)}`);
            }
          }
        }
        await classifyTechRow(runner.db, {
          techId: item.techId,
          categoryId: accepted.categoryId,
          subcategoryIds,
          classifiedBy: "model",
          promptVersion,
          now: runner.now,
        });
        break;
      }
      case "unclassified":
        // 別のメモを読んで決めきれなかっただけなので、前に付いた分類は消さない。
        if (tech.category_id !== null) {
          break;
        }
        await classifyTechRow(runner.db, {
          techId: item.techId,
          categoryId: null,
          subcategoryIds: [],
          classifiedBy: null,
          promptVersion,
          now: runner.now,
        });
        break;
      default: {
        const unexpected: never = accepted;
        throw new Error(`未知の分類です: ${String(unexpected)}`);
      }
    }
  }
  return failed;
}

export async function finishImport(
  runner: ImportRunner,
  importId: string,
  input: { memoCount: number; skippedCount: number; notes: readonly string[] },
): Promise<void> {
  await updateImport(runner.db, importId, {
    status: "done",
    memoCount: input.memoCount,
    skippedCount: input.skippedCount,
    error: input.notes.length === 0 ? null : input.notes.join("\n"),
    now: runner.now,
  });
}

export async function failImport(
  runner: Pick<ImportRunner, "db" | "now">,
  importId: string,
  error: unknown,
): Promise<void> {
  await updateImport(runner.db, importId, {
    status: "failed",
    error: errorText(error),
    now: runner.now,
  });
}

type FoldedTech = {
  aliases: Map<string, { key: string; label: string }>;
  notes: { memoId: string; tagIds: string[] }[];
};

function rememberAliases(
  resolved: { techId: string; name: string; aliases: readonly { key: string; label: string }[] },
  rows: { id: string; name: string; alias: string; aliasKey: string }[],
): void {
  for (const alias of resolved.aliases) {
    rows.push({
      id: resolved.techId,
      name: resolved.name,
      alias: alias.label,
      aliasKey: alias.key,
    });
  }
}

function aliasLabels(
  name: string,
  aliases: readonly string[],
): { key: string; label: string }[] {
  const entries: { key: string; label: string }[] = [];
  const seen = new Set<string>();
  for (const label of [name, ...aliases]) {
    const key = aliasKey(label);
    if (key === null || seen.has(key)) {
      continue;
    }
    seen.add(key);
    entries.push({ key, label });
  }
  return entries;
}

async function requireImport(
  db: D1Database,
  importId: string,
): Promise<ImportRecord> {
  const row = await findImportById(db, importId);
  if (row === null) {
    throw new Error("取り込みが見つかりません");
  }
  return row;
}

function errorText(error: unknown): string {
  const message =
    error instanceof InvalidModelOutput || error instanceof Error
      ? error.message
      : "取り込みに失敗しました";
  return message.slice(0, 500);
}
