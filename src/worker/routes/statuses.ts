import type { Hono } from "hono";
import { isBuiltInStatus, TECH_STATUS_LABELS } from "../../shared/labels";
import { isStatusIcon, STATUS_LIMIT, STATUS_NAME_MAX, type StatusIconName } from "../../shared/statuses";
import { addStatus, changeStatus, listStatuses, removeStatus, type StatusSaved } from "../db/statuses";
import { fail, ok, readRecord } from "../http";

export function registerStatusRoutes(app: Hono<{ Bindings: Env }>): void {
  app.get("/api/statuses", async (c) => c.json(ok(await listStatuses(c.env.DB))));

  app.post("/api/statuses", async (c) => {
    const input = readInput(await readRecord(c.req.raw));
    if (!input.ok) {
      return c.json(fail("invalid", input.message), 400);
    }
    const added = await addStatus(c.env.DB, input);
    return added.ok ? c.json(ok({ id: added.id })) : c.json(fail(added.code, message(added.code)), 409);
  });

  app.patch("/api/statuses/:id", async (c) => {
    const input = readInput(await readRecord(c.req.raw));
    if (!input.ok) {
      return c.json(fail("invalid", input.message), 400);
    }
    const changed = await changeStatus(c.env.DB, c.req.param("id"), input);
    return changed.ok
      ? c.json(ok({ id: changed.id }))
      : c.json(fail(changed.code, message(changed.code)), changed.code === "not_found" ? 404 : 409);
  });

  app.delete("/api/statuses/:id", async (c) => {
    const id = c.req.param("id");
    if (isBuiltInStatus(id)) {
      return c.json(fail("invalid", "はじめからある状態は消せません"), 400);
    }
    if (!(await removeStatus(c.env.DB, id))) {
      return c.json(fail("not_found", message("not_found")), 404);
    }
    return c.json(ok({ deleted: true }));
  });
}

function readInput(
  body: Record<string, unknown> | null,
): { ok: true; name: string; icon: StatusIconName } | { ok: false; message: string } {
  const name = typeof body?.name === "string" ? body.name.trim() : "";
  if (name.length === 0 || name.length > STATUS_NAME_MAX) {
    return { ok: false, message: `名前は 1 から ${STATUS_NAME_MAX} 文字で入れてください` };
  }
  if (name === TECH_STATUS_LABELS.unrated) {
    return { ok: false, message: `「${name}」は、状態を付けていない技術の名前に使っています` };
  }
  if (!isStatusIcon(body?.icon)) {
    return { ok: false, message: "アイコンの指定が不正です" };
  }
  return { ok: true, name, icon: body.icon };
}

function message(code: Extract<StatusSaved, { ok: false }>["code"]): string {
  switch (code) {
    case "name_taken":
      return "同じ名前の状態があります";
    case "too_many":
      return `状態は ${STATUS_LIMIT} 個までです`;
    case "not_found":
      return "状態が見つかりません";
    default: {
      const unexpected: never = code;
      throw new Error(`未知の結果です: ${String(unexpected)}`);
    }
  }
}
