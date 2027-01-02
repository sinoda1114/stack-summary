import type { Context, Hono } from "hono";
import {
  parseArrangementUndo,
  placeSubcategory,
  placeTech,
  removeSubcategory,
  restoreArrangement,
  unplaceTech,
  type ArrangementResult,
} from "../db/arrangement";
import { parseEditUndo, restoreEdit } from "../db/edit-undo";
import { fail, ok, readRecord } from "../http";

const FAILURES = {
  not_found: { status: 404, message: "分類か技術が見つかりません。画面を読み込み直してください" },
  invalid: { status: 400, message: "置き場所の指定が不正です" },
  name_taken: { status: 409, message: "その大分類には、同じ名前の小分類があります" },
} as const;

/** 全体図の上での並べ替え、移動、削除と、その取り消し。 */
export function registerArrangementRoutes(app: Hono<{ Bindings: Env }>): void {
  app.post("/api/techs/:id/place", async (c) => {
    const body = await readRecord(c.req.raw);
    if (
      body === null ||
      typeof body.toId !== "string" ||
      !(body.fromId === null || typeof body.fromId === "string") ||
      !(body.order === undefined || isIdList(body.order))
    ) {
      return failure(c, "invalid");
    }
    return reply(
      c,
      await placeTech(c.env.DB, {
        techId: c.req.param("id"),
        fromId: body.fromId,
        toId: body.toId,
        order: body.order ?? null,
        now: new Date().toISOString(),
      }),
    );
  });

  app.delete("/api/techs/:id/subcategories/:subcategoryId", async (c) => {
    return reply(
      c,
      await unplaceTech(c.env.DB, {
        techId: c.req.param("id"),
        subcategoryId: c.req.param("subcategoryId"),
        now: new Date().toISOString(),
      }),
    );
  });

  app.post("/api/subcategories/:id/place", async (c) => {
    const body = await readRecord(c.req.raw);
    if (body === null || typeof body.categoryId !== "string" || !isIdList(body.order)) {
      return failure(c, "invalid");
    }
    return reply(
      c,
      await placeSubcategory(c.env.DB, {
        id: c.req.param("id"),
        categoryId: body.categoryId,
        order: body.order,
        now: new Date().toISOString(),
      }),
    );
  });

  app.delete("/api/subcategories/:id", async (c) => {
    return reply(
      c,
      await removeSubcategory(c.env.DB, {
        id: c.req.param("id"),
        moveToId: c.req.query("moveTo") ?? null,
        now: new Date().toISOString(),
      }),
    );
  });

  app.post("/api/arrangement/restore", async (c) => {
    const undo = parseArrangementUndo(await readRecord(c.req.raw));
    if (undo === null) {
      return failure(c, "invalid");
    }
    const restored = await restoreArrangement(c.env.DB, undo, new Date().toISOString());
    return restored.ok ? c.json(ok({ restored: true })) : failure(c, restored.code);
  });

  app.post("/api/edits/restore", async (c) => {
    const undo = parseEditUndo(await readRecord(c.req.raw));
    if (undo === null) {
      return c.json(fail("invalid", "元に戻す内容の指定が不正です"), 400);
    }
    const restored = await restoreEdit(c.env.DB, undo, new Date().toISOString());
    if (restored.ok) {
      return c.json(ok({ restored: true }));
    }
    const message =
      restored.code === "changed" ? "別の画面か取り込みで、後から変わっています" : "同じ名前の分類があります";
    return c.json(fail(restored.code, message), 409);
  });
}

function reply(c: Context, result: ArrangementResult) {
  return result.ok ? c.json(ok({ undo: result.undo })) : failure(c, result.code);
}

function failure(c: Context, code: keyof typeof FAILURES) {
  return c.json(fail(code, FAILURES[code].message), FAILURES[code].status);
}

function isIdList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.every((item) => typeof item === "string") &&
    new Set(value).size === value.length
  );
}
