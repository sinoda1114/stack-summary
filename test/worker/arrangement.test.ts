import { env } from "cloudflare:workers";
import { Hono } from "hono";
import { beforeEach, describe, expect, it } from "vitest";
import { loadOverview } from "../../src/worker/db/overview";
import { mergeSubcategory, patchSubcategory } from "../../src/worker/db/subcategory-admin";
import { classifyTechRow } from "../../src/worker/db/taxonomy";
import { loadTechDetail, patchTech } from "../../src/worker/db/tech-detail";
import { registerArrangementRoutes } from "../../src/worker/routes/arrangement";

const NOW = "2026-10-10T00:00:00.000Z";
const app = new Hono<{ Bindings: Env }>();
registerArrangementRoutes(app);

describe("全体図の並べ替えと移動", () => {
  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM memo_techs"),
      env.DB.prepare("DELETE FROM tech_subcategories"),
      env.DB.prepare("DELETE FROM techs"),
      env.DB.prepare("DELETE FROM subcategories"),
      ...["backend.api", "backend.auth", "frontend.ui"].map((id, index) =>
        env.DB
          .prepare(
            `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
             VALUES (?, ?, ?, ?, 'user', 1, ?)`,
          )
          .bind(id, id.split(".")[0] ?? "", id, index + 1, NOW),
      ),
    ]);
    await insertTech("alpha", "backend", ["backend.api"]);
    await insertTech("beta", "backend", ["backend.api"]);
    await insertTech("gamma", "backend", ["backend.api", "backend.auth"]);
    await insertTech("react", "frontend", ["frontend.ui"]);
  });

  it("並べた順を先に出し、後から入った技術は右端に出す。状態を変えても動かない", async () => {
    await send("POST", "/api/techs/beta/place", {
      fromId: "backend.api",
      toId: "backend.api",
      order: ["beta", "gamma", "alpha"],
    });
    await insertTech("aaa", "backend", ["backend.api"]);
    await patchTech(env.DB, "alpha", { status: "adopted" }, NOW);

    expect((await shelves())["backend.api"]).toEqual(["beta", "gamma", "alpha", "aaa"]);
    expect(await classifiedBy("beta")).toBe("model");
  });

  it("同じ大分類の中の移動は、ほかの置き場所を残し、利用者の分類にする", async () => {
    await send("POST", "/api/techs/gamma/place", { fromId: "backend.api", toId: "backend.auth" });
    expect(await shelves()).toEqual({
      "backend.api": ["alpha", "beta"],
      "backend.auth": ["gamma"],
      "frontend.ui": ["react"],
    });
    expect(await classifiedBy("gamma")).toBe("user");
  });

  it("別の大分類への移動は、つかんだ所だけから外し、取り消すと置き場所も順番も戻る", async () => {
    await send("POST", "/api/techs/alpha/place", {
      fromId: "backend.api",
      toId: "backend.api",
      order: ["gamma", "beta", "alpha"],
    });
    const before = await rows();
    const undo = await send("POST", "/api/techs/gamma/place", {
      fromId: "backend.api",
      toId: "frontend.ui",
      order: ["gamma", "react"],
    });
    expect(await shelves()).toEqual({
      "backend.api": ["beta", "alpha"],
      "backend.auth": ["gamma"],
      "frontend.ui": ["gamma", "react"],
    });

    await send("POST", "/api/arrangement/restore", undo);
    expect(await rows()).toEqual(before);
  });

  it("小分類を並べ替え、別の大分類へ移すと中の技術も付いていく。取り消せる", async () => {
    await send("POST", "/api/subcategories/backend.auth/place", {
      categoryId: "backend",
      order: ["backend.auth", "backend.api"],
    });
    expect(Object.keys(await shelves())).toEqual(["frontend.ui", "backend.auth", "backend.api"]);

    const before = await rows();
    const undo = await send("POST", "/api/subcategories/backend.auth/place", {
      categoryId: "frontend",
      order: ["backend.auth", "frontend.ui"],
    });
    expect(await shelves()).toEqual({
      "backend.auth": ["gamma"],
      "frontend.ui": ["react"],
      "backend.api": ["alpha", "beta", "gamma"],
    });
    expect(await categoryOf("gamma")).toBe("backend");
    await send("POST", "/api/arrangement/restore", undo);
    expect(await rows()).toEqual(before);
  });

  it("小分類を消しても技術は残り、取り消すと小分類ごと戻る", async () => {
    const before = await rows();
    const undo = await send("DELETE", "/api/subcategories/backend.api");
    const backend = (await loadOverview(env.DB, { status: null, tag: null, q: null })).find(
      (category) => category.id === "backend",
    );
    expect(backend?.ungrouped.map((tech) => tech.name)).toEqual(["alpha", "beta"]);
    expect((await shelves())["backend.auth"]).toEqual(["gamma"]);

    await send("POST", "/api/arrangement/restore", undo);
    expect(await rows()).toEqual(before);
  });

  it("消す小分類の技術を、別の小分類へまとめて移せる", async () => {
    const before = await rows();
    const undo = await send("DELETE", "/api/subcategories/backend.api?moveTo=frontend.ui");
    expect(await shelves()).toEqual({
      "backend.auth": ["gamma"],
      "frontend.ui": ["alpha", "beta", "gamma", "react"],
    });
    await send("POST", "/api/arrangement/restore", undo);
    expect(await rows()).toEqual(before);
  });

  it("取り消しは、後から消えた技術を飛ばし、後から入った技術に触れない", async () => {
    const undo = await send("DELETE", "/api/subcategories/frontend.ui");
    await env.DB.prepare("DELETE FROM techs WHERE id = 'react'").run();
    await insertTech("late", "backend", ["backend.auth"]);
    await send("POST", "/api/arrangement/restore", undo);
    expect((await shelves())["frontend.ui"]).toEqual([]);
    expect((await shelves())["backend.auth"]).toEqual(["gamma", "late"]);
  });

  it("小分類の移動を取り消すと、後から入った技術も付いていき、全体図から消えない", async () => {
    const undo = await send("POST", "/api/subcategories/backend.auth/place", {
      categoryId: "frontend",
      order: ["frontend.ui", "backend.auth"],
    });
    await insertTech("late", "frontend", ["backend.auth", "frontend.ui"]);
    await send("POST", "/api/arrangement/restore", undo);
    expect(await shelves()).toEqual({
      "backend.api": ["alpha", "beta", "gamma"],
      "backend.auth": ["gamma", "late"],
      "frontend.ui": ["late", "react"],
    });
  });

  it("小分類の並べ替えを取り消しても、その後の改名、移動、削除は残る", async () => {
    await insertSubcategory("backend.db", "backend", 4);
    const undo = await send("POST", "/api/subcategories/backend.db/place", {
      categoryId: "backend",
      order: ["backend.db", "backend.auth", "backend.api"],
    });
    await patchSubcategory(env.DB, "backend.db", { name: "データベース" });
    await send("POST", "/api/subcategories/backend.auth/place", {
      categoryId: "frontend",
      order: ["backend.auth", "frontend.ui"],
    });
    await send("DELETE", "/api/subcategories/backend.api?moveTo=backend.db");

    await send("POST", "/api/arrangement/restore", undo);
    expect(await subcategoryRows()).toEqual([
      { id: "backend.auth", category_id: "frontend", name: "backend.auth", sort_order: 1 },
      { id: "backend.db", category_id: "backend", name: "データベース", sort_order: 4 },
      { id: "frontend.ui", category_id: "frontend", name: "frontend.ui", sort_order: 2 },
    ]);
  });

  it("小分類の移動を取り消すと元の大分類と順番に戻り、その後に付けた名前は残る", async () => {
    const undo = await send("POST", "/api/subcategories/backend.auth/place", {
      categoryId: "frontend",
      order: ["backend.auth", "frontend.ui"],
    });
    await patchSubcategory(env.DB, "backend.auth", { name: "認証" });
    await send("POST", "/api/arrangement/restore", undo);
    expect(await subcategoryRows()).toEqual([
      { id: "backend.api", category_id: "backend", name: "backend.api", sort_order: 1 },
      { id: "backend.auth", category_id: "backend", name: "認証", sort_order: 2 },
      { id: "frontend.ui", category_id: "frontend", name: "frontend.ui", sort_order: 3 },
    ]);
  });

  it("移した小分類を、その後また別の大分類へ移していたら、取り消してもそこに残る", async () => {
    const undo = await send("POST", "/api/subcategories/backend.auth/place", {
      categoryId: "frontend",
      order: ["backend.auth", "frontend.ui"],
    });
    await send("POST", "/api/subcategories/backend.auth/place", { categoryId: "infra", order: ["backend.auth"] });
    await send("POST", "/api/arrangement/restore", undo);
    expect((await subcategoryRows()).find((row) => row.id === "backend.auth")).toMatchObject({
      category_id: "infra",
      sort_order: 1,
    });
    expect(await classifiedBy("gamma")).toBe("user");
  });

  it("技術の移動を取り消しても、その後に足した置き場所は残り、利用者の分類のままにする", async () => {
    const undo = await send("POST", "/api/techs/alpha/place", { fromId: "backend.api", toId: "backend.auth" });
    await patchTech(env.DB, "alpha", { subcategoryIds: ["backend.auth", "frontend.ui"] }, NOW);
    await send("POST", "/api/arrangement/restore", undo);
    expect(await shelves()).toEqual({
      "backend.api": ["alpha", "beta", "gamma"],
      "backend.auth": ["gamma"],
      "frontend.ui": ["alpha", "react"],
    });
    expect(await classifiedBy("alpha")).toBe("user");
  });

  it("小分類の削除を取り消すと中の技術も戻り、その後に選び直した分類は残る", async () => {
    const undo = await send("DELETE", "/api/subcategories/backend.api");
    await patchTech(env.DB, "alpha", { subcategoryIds: ["frontend.ui"] }, NOW);
    await send("POST", "/api/arrangement/restore", undo);
    expect(await shelves()).toEqual({
      "backend.api": ["alpha", "beta", "gamma"],
      "backend.auth": ["gamma"],
      "frontend.ui": ["alpha", "react"],
    });
    expect(await categoryOf("alpha")).toBe("frontend");
    expect(await classifiedBy("alpha")).toBe("user");
    expect(await classifiedBy("beta")).toBe("model");
  });

  it("取り消しを 2 度送っても、1 度目と同じ結果になる", async () => {
    const undo = await send("DELETE", "/api/subcategories/backend.api?moveTo=frontend.ui");
    await send("POST", "/api/arrangement/restore", undo);
    const once = await rows();
    await send("POST", "/api/arrangement/restore", undo);
    expect(await rows()).toEqual(once);
  });

  it("移動のついでに大分類が直った別の技術は、取り消しても小分類に残る", async () => {
    await insertTech("stray", "frontend", ["backend.api"]);
    const undo = await send("POST", "/api/techs/alpha/place", { fromId: "backend.api", toId: "backend.auth" });
    await send("POST", "/api/arrangement/restore", undo);
    expect((await shelves())["backend.api"]).toEqual(["alpha", "beta", "gamma", "stray"]);
  });

  it("並べ替えとその取り消しは、技術の最終更新日を変えない", async () => {
    const undo = await send("POST", "/api/techs/beta/place", {
      fromId: "backend.api",
      toId: "backend.api",
      order: ["beta", "alpha", "gamma"],
    });
    await send("POST", "/api/arrangement/restore", undo);
    const changed = await env.DB.prepare("SELECT id FROM techs WHERE updated_at <> ?").bind(NOW).all();
    expect(changed.results).toEqual([]);
  });

  it("並べ替えを取り消しても、その間に取り込みが保存した分類は残す", async () => {
    const undo = await send("POST", "/api/techs/beta/place", {
      fromId: "backend.api",
      toId: "backend.api",
      order: ["beta", "alpha", "gamma"],
    });
    await classifyTechRow(env.DB, {
      techId: "alpha",
      categoryId: "frontend",
      subcategoryIds: ["frontend.ui"],
      classifiedBy: "model",
      promptVersion: "test",
      now: NOW,
    });
    await send("POST", "/api/arrangement/restore", undo);
    expect(await shelves()).toEqual({
      "backend.api": ["beta", "gamma"],
      "backend.auth": ["gamma"],
      "frontend.ui": ["alpha", "react"],
    });
    const ordered = await env.DB.prepare("SELECT tech_id FROM tech_subcategories WHERE sort_order IS NOT NULL").all();
    expect(ordered.results).toEqual([]);
  });

  it("移す先にもうある技術は、並べた技術の後ろへ回り、取り消すと元の順に戻る", async () => {
    await send("POST", "/api/techs/gamma/place", {
      fromId: "backend.api",
      toId: "backend.api",
      order: ["gamma", "beta", "alpha"],
    });
    const before = await rows();
    const undo = await send("POST", "/api/techs/gamma/place", { fromId: "backend.auth", toId: "backend.api" });
    expect((await shelves())["backend.api"]).toEqual(["beta", "alpha", "gamma"]);
    await send("POST", "/api/arrangement/restore", undo);
    expect(await rows()).toEqual(before);
  });

  it("送られた並びに無い技術は、並べた順を保って後ろに残す", async () => {
    const place = (techId: string, order: string[]) =>
      send("POST", `/api/techs/${techId}/place`, { fromId: "backend.api", toId: "backend.api", order });
    await place("gamma", ["gamma", "beta", "alpha"]);
    await place("alpha", ["alpha"]);
    expect((await shelves())["backend.api"]).toEqual(["alpha", "gamma", "beta"]);
  });

  it("1 つの小分類から外しても、ほかの小分類には残り、取り消すと戻る", async () => {
    const before = await rows();
    const undo = await send("DELETE", "/api/techs/gamma/subcategories/backend.auth");
    expect(await shelves()).toEqual({
      "backend.api": ["alpha", "beta", "gamma"],
      "backend.auth": [],
      "frontend.ui": ["react"],
    });
    expect(await classifiedBy("gamma")).toBe("user");
    await send("POST", "/api/arrangement/restore", undo);
    expect(await rows()).toEqual(before);
  });

  it("別の大分類の小分類にも並べられる。片方から外すと、残った方の大分類になり、取り消すと戻る", async () => {
    const undoAdd = await send("POST", "/api/techs/alpha/place", { fromId: null, toId: "frontend.ui" });
    expect(await shelves()).toEqual({
      "backend.api": ["alpha", "beta", "gamma"],
      "backend.auth": ["gamma"],
      "frontend.ui": ["alpha", "react"],
    });
    expect(await categoryOf("alpha")).toBe("backend");
    expect((await loadTechDetail(env.DB, "alpha"))?.subcategoryIds).toEqual(["backend.api", "frontend.ui"]);

    const before = await rows();
    const undoRemove = await send("DELETE", "/api/techs/alpha/subcategories/backend.api");
    expect(await categoryOf("alpha")).toBe("frontend");
    await send("POST", "/api/arrangement/restore", undoRemove);
    expect(await rows()).toEqual(before);
    await send("POST", "/api/arrangement/restore", undoAdd);
    expect((await shelves())["frontend.ui"]).toEqual(["react"]);
  });

  it("技術の画面から別の大分類の小分類を選べる。主な大分類の小分類が無くなれば、大分類を合わせる", async () => {
    await patchTech(env.DB, "alpha", { subcategoryIds: ["backend.api", "frontend.ui"] }, NOW);
    expect(await categoryOf("alpha")).toBe("backend");
    await patchTech(env.DB, "alpha", { subcategoryIds: ["frontend.ui"] }, NOW);
    expect(await categoryOf("alpha")).toBe("frontend");
    expect((await shelves())["backend.api"]).toEqual(["beta", "gamma"]);

    await patchTech(env.DB, "beta", { categoryId: null }, NOW);
    await patchTech(env.DB, "beta", { subcategoryIds: ["backend.auth"] }, NOW);
    expect(await categoryOf("beta")).toBe("backend");
  });

  it("もうある小分類に並べ足しても、並べた順は変わらない", async () => {
    await send("POST", "/api/techs/gamma/place", {
      fromId: "backend.api",
      toId: "backend.api",
      order: ["gamma", "beta", "alpha"],
    });
    await send("POST", "/api/techs/gamma/place", { fromId: null, toId: "backend.api" });
    expect((await shelves())["backend.api"]).toEqual(["gamma", "beta", "alpha"]);
  });

  it("大分類だけを変えると、そこに置き場所があればほかも残し、無ければ小分類なしにする", async () => {
    await patchTech(env.DB, "alpha", { subcategoryIds: ["backend.api", "frontend.ui"] }, NOW);
    await patchTech(env.DB, "alpha", { categoryId: "frontend" }, NOW);
    expect(await loadTechDetail(env.DB, "alpha")).toMatchObject({
      categoryId: "frontend",
      subcategoryIds: ["frontend.ui", "backend.api"],
    });
    await patchTech(env.DB, "alpha", { categoryId: "infra" }, NOW);
    expect(await loadTechDetail(env.DB, "alpha")).toMatchObject({ categoryId: "infra", subcategoryIds: [] });
  });

  it("小分類なしの技術は、置いた小分類の大分類へ移る", async () => {
    await insertTech("loose", "backend", []);
    await send("POST", "/api/techs/loose/place", { fromId: null, toId: "frontend.ui" });
    const overview = await loadOverview(env.DB, { status: null, tag: null, q: null });
    expect(overview.flatMap((category) => category.ungrouped)).toEqual([]);
    expect(await categoryOf("loose")).toBe("frontend");
  });

  it("無い置き場所、同じ名前、形の違う本文は断り、何も変えない", async () => {
    await env.DB.prepare("UPDATE subcategories SET name = '同じ名前' WHERE id IN ('backend.auth', 'frontend.ui')").run();
    const before = await rows();
    const refused = async (method: string, path: string, body?: unknown) =>
      (await request(method, path, body)).status;

    expect(await refused("POST", "/api/techs/alpha/place", { fromId: null, toId: "none" })).toBe(404);
    expect(await refused("POST", "/api/techs/alpha/place", { toId: "backend.auth" })).toBe(400);
    expect(
      await refused("POST", "/api/techs/alpha/place", { fromId: null, toId: "backend.auth", order: ["gamma"] }),
    ).toBe(400);
    expect(await refused("DELETE", "/api/subcategories/none")).toBe(404);
    expect(await refused("DELETE", "/api/techs/react/subcategories/backend.api")).toBe(404);
    expect(await refused("DELETE", "/api/subcategories/backend.api?moveTo=backend.api")).toBe(400);
    expect(await refused("POST", "/api/arrangement/restore", { techs: [] })).toBe(400);
    expect(
      await refused("POST", "/api/subcategories/backend.auth/place", {
        categoryId: "frontend",
        order: ["backend.auth", "frontend.ui"],
      }),
    ).toBe(409);
    expect(await rows()).toEqual(before);
  });

  it("技術の画面での保存と再処理は、並べた順を消さない。統合で来た技術は右端に入る", async () => {
    await send("POST", "/api/techs/beta/place", {
      fromId: "backend.api",
      toId: "backend.api",
      order: ["gamma", "beta", "alpha"],
    });
    await patchTech(env.DB, "gamma", { subcategoryIds: ["backend.api"] }, NOW);
    await classifyTechRow(env.DB, {
      techId: "beta",
      categoryId: "backend",
      subcategoryIds: ["backend.api"],
      classifiedBy: "model",
      promptVersion: "test",
      now: NOW,
    });
    await send("POST", "/api/techs/react/place", { fromId: "frontend.ui", toId: "frontend.ui", order: ["react"] });
    await mergeSubcategory(env.DB, { sourceId: "frontend.ui", intoId: "backend.api", now: NOW });
    expect((await shelves())["backend.api"]).toEqual(["gamma", "beta", "alpha", "react"]);
  });
});

describe("元に戻す前に、別の画面で保存した内容", () => {
  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM memo_techs"),
      env.DB.prepare("DELETE FROM tech_subcategories"),
      env.DB.prepare("DELETE FROM techs"),
      env.DB.prepare("DELETE FROM subcategories"),
      ...["backend.api", "backend.auth", "backend.db", "frontend.ui"].map((id, index) =>
        env.DB
          .prepare(
            `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
             VALUES (?, ?, ?, ?, 'user', 1, ?)`,
          )
          .bind(id, id.split(".")[0] ?? "", id, index + 1, NOW),
      ),
    ]);
    await insertTech("alpha", "backend", ["backend.api"]);
    await insertTech("beta", "backend", ["backend.api"]);
  });

  const reorder = (...order: string[]) =>
    send("POST", `/api/subcategories/${order[0]}/place`, { categoryId: "backend", order });
  const move = (id: string, categoryId: string, order: string[]) =>
    send("POST", `/api/subcategories/${id}/place`, { categoryId, order });
  const restore = (undo: unknown) => send("POST", "/api/arrangement/restore", undo);

  it("小分類の並べ替えを戻しても、後から付けた名前は残り、順番だけが戻る", async () => {
    const undo = await reorder("backend.auth", "backend.api", "backend.db");
    await patchSubcategory(env.DB, "backend.api", { name: "API" });
    await restore(undo);
    expect(await subcategories("backend")).toEqual(["API", "backend.auth", "backend.db"]);
  });

  it("小分類の並べ替えを戻しても、後から別の大分類へ移した小分類は、移した先に残る", async () => {
    const undo = await reorder("backend.auth", "backend.api", "backend.db");
    await move("backend.api", "frontend", ["backend.api", "frontend.ui"]);
    await restore(undo);
    expect(await subcategories("frontend")).toEqual(["backend.api", "frontend.ui"]);
    expect(await categoryOf("alpha")).toBe("frontend");
  });

  it("小分類の並べ替えを戻しても、後から消した小分類は戻らない", async () => {
    const undo = await reorder("backend.auth", "backend.api", "backend.db");
    await send("DELETE", "/api/subcategories/backend.api?moveTo=backend.db");
    await restore(undo);
    expect(await subcategories("backend")).toEqual(["backend.auth", "backend.db"]);
    expect((await shelves())["backend.db"]).toEqual(["alpha", "beta"]);
  });

  it("小分類の並べ替えを戻しても、後から並べ直した順は残る", async () => {
    const undo = await reorder("backend.auth", "backend.api", "backend.db");
    await reorder("backend.db", "backend.auth", "backend.api");
    await restore(undo);
    expect(await subcategories("backend")).toEqual(["backend.db", "backend.auth", "backend.api"]);
  });

  it("小分類の移動を戻しても、後からさらに移した先は残り、消した小分類は戻らない", async () => {
    const movedAgain = await move("backend.api", "frontend", ["frontend.ui", "backend.api"]);
    await move("backend.api", "infra", ["backend.api"]);
    await restore(movedAgain);
    expect(await subcategories("infra")).toEqual(["backend.api"]);
    expect(await categoryOf("alpha")).toBe("infra");

    const removed = await move("backend.auth", "frontend", ["frontend.ui", "backend.auth"]);
    await send("DELETE", "/api/subcategories/backend.auth");
    await restore(removed);
    expect(await subcategories("backend")).toEqual(["backend.db"]);
    expect(await subcategories("frontend")).toEqual(["frontend.ui"]);
  });

  it("技術の移動を戻しても、後から足した置き場所は残り、利用者の分類のままにする", async () => {
    const undo = await send("POST", "/api/techs/alpha/place", { fromId: "backend.api", toId: "backend.auth" });
    await patchTech(env.DB, "alpha", { subcategoryIds: ["backend.auth", "backend.db"] }, NOW);
    await restore(undo);
    expect(await shelves()).toEqual({
      "backend.api": ["alpha", "beta"],
      "backend.auth": [],
      "backend.db": ["alpha"],
      "frontend.ui": [],
    });
    expect(await classifiedBy("alpha")).toBe("user");
  });

  it("技術の移動を戻すと、後から残りの置き場所も同じ移動先へ移していても、元の置き場所に戻る", async () => {
    await patchTech(env.DB, "alpha", { subcategoryIds: ["backend.api", "backend.auth"] }, NOW);
    const undo = await send("POST", "/api/techs/alpha/place", { fromId: "backend.api", toId: "frontend.ui" });
    await send("POST", "/api/techs/alpha/place", { fromId: "backend.auth", toId: "frontend.ui" });
    await restore(undo);
    expect((await shelves())["backend.api"]).toContain("alpha");
    expect(await categoryOf("alpha")).toBe("backend");
  });

  it("小分類の削除を戻しても、後から分類し直した技術は、選んだ置き場所と大分類に残る", async () => {
    const undo = await send("DELETE", "/api/subcategories/backend.api");
    await patchTech(env.DB, "alpha", { subcategoryIds: ["frontend.ui"] }, NOW);
    await restore(undo);
    expect(await shelves()).toEqual({
      "backend.api": ["alpha", "beta"],
      "backend.auth": [],
      "backend.db": [],
      "frontend.ui": ["alpha"],
    });
    expect([await categoryOf("alpha"), await classifiedBy("alpha")]).toEqual(["frontend", "user"]);
    expect([await categoryOf("beta"), await classifiedBy("beta")]).toEqual(["backend", "model"]);
  });

  it("小分類の削除を戻しても、後から大分類だけを選び直した技術は、その大分類に残る", async () => {
    const undo = await send("DELETE", "/api/subcategories/backend.api");
    await patchTech(env.DB, "alpha", { categoryId: "infra" }, NOW);
    await patchTech(env.DB, "beta", { categoryId: null }, NOW);
    await restore(undo);
    expect((await shelves())["backend.api"]).toEqual([]);
    expect([await categoryOf("alpha"), await categoryOf("beta")]).toEqual(["infra", null]);
  });

  it("小分類の移動を戻しても、後から別の大分類にも並べた技術の、主な大分類は元に戻る", async () => {
    const undo = await move("backend.api", "infra", ["backend.api"]);
    await send("POST", "/api/techs/alpha/place", { fromId: null, toId: "frontend.ui" });
    await restore(undo);
    expect(await categoryOf("alpha")).toBe("backend");
    expect((await shelves())["frontend.ui"]).toEqual(["alpha"]);
  });
});

function request(method: string, path: string, body?: unknown) {
  return app.request(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, env);
}

async function send(method: string, path: string, body?: unknown): Promise<unknown> {
  const response = await request(method, path, body);
  expect(response.status).toBe(200);
  const { data } = await response.json<{ data: { undo?: unknown } }>();
  return data.undo;
}

async function shelves(): Promise<Record<string, string[]>> {
  const overview = await loadOverview(env.DB, { status: null, tag: null, q: null });
  return Object.fromEntries(
    overview.flatMap((category) =>
      category.subcategories.map((item) => [item.id, item.techs.map((tech) => tech.name)]),
    ),
  );
}

async function subcategories(categoryId: string): Promise<string[]> {
  const listed = await env.DB.prepare("SELECT name FROM subcategories WHERE category_id = ? ORDER BY sort_order")
    .bind(categoryId)
    .all<{ name: string }>();
  return listed.results.map((row) => row.name);
}

async function rows() {
  const [subcategories, techs, links] = await env.DB.batch([
    env.DB.prepare("SELECT * FROM subcategories ORDER BY id"),
    env.DB.prepare("SELECT id, category_id, classified_by FROM techs ORDER BY id"),
    env.DB.prepare("SELECT * FROM tech_subcategories ORDER BY tech_id, subcategory_id"),
  ]);
  return [subcategories?.results, techs?.results, links?.results];
}

async function subcategoryRows() {
  const listed = await env.DB.prepare("SELECT id, category_id, name, sort_order FROM subcategories ORDER BY id").all();
  return listed.results;
}

async function insertSubcategory(id: string, categoryId: string, sortOrder: number): Promise<void> {
  await env.DB.prepare(
    `INSERT INTO subcategories (id, category_id, name, sort_order, created_by, reviewed, created_at)
     VALUES (?1, ?2, ?1, ?3, 'user', 1, ?4)`,
  )
    .bind(id, categoryId, sortOrder, NOW)
    .run();
}

async function classifiedBy(id: string): Promise<string | null | undefined> {
  const row = await env.DB.prepare("SELECT classified_by FROM techs WHERE id = ?")
    .bind(id)
    .first<{ classified_by: string | null }>();
  return row?.classified_by;
}

async function categoryOf(id: string): Promise<string | null | undefined> {
  const row = await env.DB.prepare("SELECT category_id FROM techs WHERE id = ?")
    .bind(id)
    .first<{ category_id: string | null }>();
  return row?.category_id;
}

async function insertTech(id: string, categoryId: string, subcategoryIds: string[]): Promise<void> {
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO techs (id, name, name_key, category_id, classified_by, status, status_by, created_at, updated_at)
       VALUES (?1, ?1, ?1, ?2, 'model', 'unrated', 'model', ?3, ?3)`,
    ).bind(id, categoryId, NOW),
    ...subcategoryIds.map((subcategoryId) =>
      env.DB.prepare("INSERT INTO tech_subcategories (tech_id, subcategory_id) VALUES (?, ?)").bind(id, subcategoryId),
    ),
  ]);
}
