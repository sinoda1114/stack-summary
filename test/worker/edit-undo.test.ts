import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { registerArrangementRoutes } from "../../src/worker/routes/arrangement";
import { registerCategoryRoutes } from "../../src/worker/routes/categories";
import { registerStatusRoutes } from "../../src/worker/routes/statuses";
import { registerSubcategoryRoutes } from "../../src/worker/routes/subcategories";
import { registerTechRoutes } from "../../src/worker/routes/techs";

const NOW = "2026-10-10T00:00:00.000Z";
const app = new Hono<{ Bindings: Env }>();
registerArrangementRoutes(app);
registerCategoryRoutes(app);
registerStatusRoutes(app);
registerSubcategoryRoutes(app);
registerTechRoutes(app);

const EDITS: [what: string, path: string, first: object, later: object][] = [
  ["状態", "/api/techs/hono", { status: "adopted" }, { status: "rejected" }],
  ["スター", "/api/techs/hono", { stars: 3 }, { stars: 5 }],
  ["大分類の名前", "/api/categories/cat-a", { name: " 一度目 " }, { name: "後の名前" }],
  ["小分類の名前", "/api/subcategories/sub-a", { name: " 一度目 " }, { name: "後の名前" }],
];

describe("状態、スター、名前を変えた操作の取り消し", () => {
  beforeEach(reset);

  it.each(EDITS)("%s は、変えた後に何も無ければ前に戻る", async (_what, path, first) => {
    const before = await rows();
    const undo = await edit("PATCH", path, first);
    expect(await rows()).not.toEqual(before);
    expect(await restore(undo)).toBe(200);
    expect(await rows()).toEqual(before);
  });

  it.each(EDITS)("%s は、後から別の画面で変えていたら戻さず、後の保存を残す", async (_what, path, first, later) => {
    const undo = await edit("PATCH", path, first);
    await edit("PATCH", path, later);
    const saved = await rows();
    expect(await restore(undo)).toBe(409);
    expect(await rows()).toEqual(saved);
  });

  it.each(EDITS)("%s は、画面が知らない間に保存されていた値へ戻る", async (_what, path, first, later) => {
    await edit("PATCH", path, later);
    const saved = await rows();
    const undo = await edit("PATCH", path, first);
    expect(await restore(undo)).toBe(200);
    expect(await rows()).toEqual(saved);
  });

  it.each(EDITS)("%s は、保存の処理の途中に別の画面が保存した値へ戻る", async (_what, path, first, later) => {
    let saved: unknown;
    const undo = await edit("PATCH", path, first, interrupted("before", async () => {
      await edit("PATCH", path, later);
      saved = await rows();
    }));
    expect(await restore(undo)).toBe(200);
    expect(await rows()).toEqual(saved);
  });

  it.each(EDITS)("%s は、応答が届かずに取り消しを 2 度送っても、戻ったままになる", async (_what, path, first) => {
    const before = await rows();
    const undo = await edit("PATCH", path, first);
    expect([await restore(undo), await restore(undo)]).toEqual([200, 200]);
    expect(await rows()).toEqual(before);
  });

  it("別の項目だけが後から変わっていれば、戻したい項目だけを戻す", async () => {
    const undo = await edit("PATCH", "/api/techs/hono", { status: "adopted" });
    await edit("PATCH", "/api/techs/hono", { stars: 4, reason: "速い" });
    expect(await restore(undo)).toBe(200);
    expect(await tech()).toMatchObject({ status: "unrated", stars: 4, reason: "速い" });
  });

  it("利用者が足した状態からも、その状態へも戻せる", async () => {
    const mine = (await call("POST", "/api/statuses", { name: "検証中", icon: "clock" })).data.id;
    const toMine = await edit("PATCH", "/api/techs/hono", { status: mine });
    expect(await restore(toMine)).toBe(200);
    expect(await tech()).toMatchObject({ status: "unrated" });

    await edit("PATCH", "/api/techs/hono", { status: mine });
    const fromMine = await edit("PATCH", "/api/techs/hono", { status: "adopted" });
    expect(await restore(fromMine)).toBe(200);
    expect(await tech()).toMatchObject({ status: mine });
  });

  it("戻す先の状態が先に消えていたら、今の状態を残す", async () => {
    const mine = (await call("POST", "/api/statuses", { name: "検証中", icon: "clock" })).data.id;
    await edit("PATCH", "/api/techs/hono", { status: mine });
    const undo = await edit("PATCH", "/api/techs/hono", { status: "adopted" });
    await call("DELETE", `/api/statuses/${mine}`);
    expect(await restore(undo)).toBe(409);
    expect(await tech()).toMatchObject({ status: "adopted" });
  });

  it("もう戻っている状態の取り消しでは、最終更新を進めない", async () => {
    const undo = await edit("PATCH", "/api/techs/hono", { status: "adopted" });
    await restore(undo);
    await env.DB.prepare("UPDATE techs SET updated_at = ?").bind(NOW).run();
    expect(await restore(undo)).toBe(200);
    expect(await tech()).toMatchObject({ status: "unrated", updated_at: NOW });
  });

  it("スターを戻しても、最終更新は変わらない", async () => {
    const undo = await edit("PATCH", "/api/techs/hono", { stars: 3 });
    await restore(undo);
    expect(await tech()).toMatchObject({ stars: 0, updated_at: NOW });
  });

  it.each([
    ["/api/techs/hono", { status: "adopted", stars: 3 }],
    ["/api/categories/cat-a", { name: "一度目", sortOrder: 903 }],
    ["/api/subcategories/sub-a", { name: "一度目", categoryId: "cat-b" }],
    ["/api/subcategories/sub-b", { name: "一度目", reviewed: true }],
  ])("%s で 2 つ以上の項目を変えたときは、一部だけを戻す控えを返さない", async (path, patch) => {
    expect(await edit("PATCH", path, patch)).toBeUndefined();
  });

  it("戻す名前を、後から別の分類が使っていたら、何も変えない", async () => {
    const undo = await edit("PATCH", "/api/subcategories/sub-a", { name: "一度目" });
    await edit("PATCH", "/api/subcategories/sub-b", { name: "小分類 A" });
    const saved = await rows();
    expect(await restore(undo)).toBe(409);
    expect(await rows()).toEqual(saved);
  });

  it("保存した直後に技術が消えたら、控えの無い成功ではなく 404 を返す", async () => {
    const db = interrupted("after", () => env.DB.prepare("DELETE FROM techs").run());
    expect((await call("PATCH", "/api/techs/hono", { stars: 3 }, db)).status).toBe(404);
  });

  it("技術が消えていたら 409、形の違う控えは 400", async () => {
    const undo = await edit("PATCH", "/api/techs/hono", { stars: 3 });
    await call("DELETE", "/api/techs/hono");
    expect(await restore(undo)).toBe(409);
    const blankName = { kind: "category_name", id: "cat-a", before: " ", after: "大分類 A" };
    for (const broken of [null, {}, { ...undo, kind: "reason" }, { ...undo, before: 6 }, { ...undo, before: "3" }, blankName]) {
      expect(await restore(broken)).toBe(400);
    }
  });
});

describe("小分類を足した操作の取り消し", () => {
  beforeEach(reset);

  it("足したままなら消える。2 度送っても同じになる", async () => {
    const before = await rows();
    const { undo } = await add();
    expect(await rows()).not.toEqual(before);
    expect([await restore(undo), await restore(undo)]).toEqual([200, 200]);
    expect(await rows()).toEqual(before);
  });

  it("技術が入っていたら消さず、技術も小分類から外さない", async () => {
    const { id, undo } = await add();
    await edit("POST", "/api/techs/hono/place", { fromId: "sub-a", toId: id });
    const saved = await rows();
    expect(await restore(undo)).toBe(409);
    expect(await rows()).toEqual(saved);
  });

  it("後から名前か大分類を変えていたら消さない", async () => {
    for (const later of [{ name: "後の名前" }, { categoryId: "cat-b" }]) {
      await reset();
      const { id, undo } = await add();
      await call("PATCH", `/api/subcategories/${id}`, later);
      const saved = await rows();
      expect(await restore(undo)).toBe(409);
      expect(await rows()).toEqual(saved);
    }
  });
});

async function reset(): Promise<void> {
  await env.DB.batch([
    env.DB.prepare("DELETE FROM techs"),
    env.DB.prepare("DELETE FROM subcategories WHERE category_id IN ('cat-a', 'cat-b')"),
    env.DB.prepare("DELETE FROM categories WHERE id IN ('cat-a', 'cat-b')"),
    env.DB.prepare("DELETE FROM tech_statuses WHERE id NOT IN ('adopted', 'want_to_try', 'watching', 'rejected')"),
    env.DB
      .prepare(
        `INSERT INTO categories (id, name, sort_order, created_at)
         VALUES ('cat-a', '大分類 A', 901, ?1), ('cat-b', '大分類 B', 902, ?1)`,
      )
      .bind(NOW),
    env.DB
      .prepare(
        `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
         VALUES ('sub-a', 'cat-a', '小分類 A', 1, 'user', 1, ?1), ('sub-b', 'cat-a', '小分類 B', 2, 'user', 1, ?1)`,
      )
      .bind(NOW),
    env.DB
      .prepare(
        `INSERT INTO techs (id, name, name_key, category_id, created_at, updated_at)
         VALUES ('hono', 'Hono', 'hono', 'cat-a', ?1, ?1)`,
      )
      .bind(NOW),
    env.DB.prepare("INSERT INTO tech_subcategories (tech_id, subcategory_id) VALUES ('hono', 'sub-a')"),
  ]);
}

/** 最終更新は取り消しでも進むので、含めない。 */
async function rows(): Promise<unknown[]> {
  const read = await env.DB.batch([
    env.DB.prepare("SELECT id, COALESCE(own_status, status) AS status, stars, category_id FROM techs ORDER BY id"),
    env.DB.prepare("SELECT tech_id, subcategory_id FROM tech_subcategories ORDER BY tech_id, subcategory_id"),
    env.DB.prepare("SELECT id, category_id, name FROM subcategories WHERE category_id IN ('cat-a', 'cat-b') ORDER BY id"),
    env.DB.prepare("SELECT id, name FROM categories WHERE id IN ('cat-a', 'cat-b') ORDER BY id"),
  ]);
  return read.map((result) => result.results);
}

function tech(): Promise<unknown> {
  return env.DB.prepare(
    "SELECT COALESCE(own_status, status) AS status, stars, reason, updated_at FROM techs WHERE id = 'hono'",
  ).first();
}

function interrupted(when: "before" | "after", save: () => Promise<unknown>): D1Database {
  let pending: (() => Promise<unknown>) | null = save;
  return new Proxy(env.DB, {
    get(db, key) {
      if (key === "batch") {
        return async (statements: D1PreparedStatement[]) => {
          const interrupt = pending;
          pending = null;
          if (when === "before") {
            await interrupt?.();
          }
          const results = await db.batch(statements);
          if (when === "after") {
            await interrupt?.();
          }
          return results;
        };
      }
      const value: unknown = Reflect.get(db, key);
      return typeof value === "function" ? value.bind(db) : value;
    },
  });
}

async function call(method: string, path: string, body?: unknown, db = env.DB): Promise<{ status: number; data: any }> {
  const response = await app.request(
    path,
    body === undefined
      ? { method }
      : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    { ...env, DB: db },
  );
  return { status: response.status, data: (await response.json<{ data: unknown }>()).data };
}

async function edit(method: string, path: string, body: unknown, db?: D1Database): Promise<object> {
  const saved = await call(method, path, body, db);
  expect(saved.status).toBe(200);
  return saved.data.undo;
}

async function add(): Promise<{ id: string; undo: object }> {
  return (await call("POST", "/api/subcategories", { categoryId: "cat-a", name: " 新しい小分類 " })).data;
}

async function restore(undo: unknown): Promise<number> {
  return (await call("POST", "/api/edits/restore", undo)).status;
}
