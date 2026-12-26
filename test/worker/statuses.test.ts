import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { Hono } from "hono";
import { BUILT_IN_STATUSES, STATUS_LIMIT } from "../../src/shared/statuses";
import { listUnratedTechs } from "../../src/worker/db/inbox";
import { loadInquiryContext } from "../../src/worker/db/inquiry-context";
import { registerOverviewRoutes } from "../../src/worker/routes/overview";
import { registerStatusRoutes } from "../../src/worker/routes/statuses";
import { registerTechRoutes } from "../../src/worker/routes/techs";

const NOW = "2026-10-10T00:00:00.000Z";
const app = new Hono<{ Bindings: Env }>();
registerStatusRoutes(app);
registerTechRoutes(app);
registerOverviewRoutes(app);

describe("状態の追加と編集", () => {
  beforeEach(async () => {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM techs"),
      env.DB.prepare("DELETE FROM tech_statuses WHERE id NOT IN ('adopted', 'want_to_try', 'watching', 'rejected')"),
      env.DB.prepare("UPDATE tech_statuses SET name = '採用中', icon = 'check' WHERE id = 'adopted'"),
      env.DB.prepare(
        `INSERT INTO techs (id, name, name_key, created_at, updated_at) VALUES ('hono', 'Hono', 'hono', '${NOW}', '${NOW}')`,
      ),
    ]);
  });

  it("はじめの内容は、画面が読み込む前に使うものと同じ", async () => {
    expect(await list()).toEqual(BUILT_IN_STATUSES.map((item) => ({ ...item, count: 0 })));
  });

  it("足した状態を技術に付けると、全体図、絞り込み、未整理、AIチャットに渡す内容に出る", async () => {
    const id = await add("検証中", "clock");
    expect((await call("PATCH", "/api/techs/hono", { status: id })).body.data).toMatchObject({ status: id });
    expect(await statusInOverview("")).toBe(id);
    expect(await statusInOverview(`?status=${id}`)).toBe(id);
    expect(await statusInOverview("?status=unrated")).toBeUndefined();
    expect(await listUnratedTechs(env.DB)).toEqual([]);
    expect((await loadInquiryContext(env.DB, "Hono")).techs[0]?.status).toBe("検証中");
    expect((await list()).at(-1)).toEqual({ id, name: "検証中", icon: "clock", sortOrder: 4, count: 1 });
  });

  it("はじめからある状態に付け替えると、足した状態は外れる", async () => {
    const id = await add("検証中", "clock");
    await call("PATCH", "/api/techs/hono", { status: id });
    await call("PATCH", "/api/techs/hono", { status: "adopted" });
    expect(await statusInOverview("")).toBe("adopted");
    await call("PATCH", "/api/techs/hono", { status: id });
    await call("PATCH", "/api/techs/hono", { status: "unrated" });
    expect(await statusInOverview("")).toBe("unrated");
  });

  it("状態を消すと技術は残り、未評価に戻る", async () => {
    const id = await add("検証中", "clock");
    await call("PATCH", "/api/techs/hono", { status: id });
    expect((await call("DELETE", `/api/statuses/${id}`)).status).toBe(200);
    expect(await statusInOverview("")).toBe("unrated");
    expect((await call("DELETE", `/api/statuses/${id}`)).status).toBe(404);
  });

  it("消した技術を戻すと、足した状態も戻る。状態が先に消えていたら未評価で戻る", async () => {
    const id = await add("検証中", "clock");
    await call("PATCH", "/api/techs/hono", { status: id });
    const first = await call("DELETE", "/api/techs/hono");
    await call("POST", "/api/techs/restore", first.body.data.undo);
    expect(await statusInOverview("")).toBe(id);

    const second = await call("DELETE", "/api/techs/hono");
    await call("DELETE", `/api/statuses/${id}`);
    expect((await call("POST", "/api/techs/restore", second.body.data.undo)).status).toBe(200);
    expect(await statusInOverview("")).toBe("unrated");
  });

  it("はじめからある状態は、名前とアイコンを変えられるが消せない", async () => {
    expect((await call("PATCH", "/api/statuses/adopted", { name: "使っている", icon: "home" })).status).toBe(200);
    expect((await list())[0]).toMatchObject({ id: "adopted", name: "使っている", icon: "home" });
    expect((await call("DELETE", "/api/statuses/adopted")).status).toBe(400);
  });

  it("同じ名前、空の名前、長い名前、未評価、知らないアイコンと、知らない状態は拒む", async () => {
    expect((await call("POST", "/api/statuses", { name: " 採用中 ", icon: "flag" })).status).toBe(409);
    expect((await call("PATCH", "/api/statuses/watching", { name: "採用中", icon: "eye" })).status).toBe(409);
    for (const body of [
      { name: "  ", icon: "flag" },
      { name: "あ".repeat(13), icon: "flag" },
      { name: "未評価", icon: "flag" },
      { name: "検証中", icon: "skull" },
      { name: "検証中" },
    ]) {
      expect((await call("POST", "/api/statuses", body)).status).toBe(400);
    }
    expect((await call("PATCH", "/api/statuses/none", { name: "検証中", icon: "flag" })).status).toBe(404);
    expect((await call("PATCH", "/api/techs/hono", { status: "none" })).status).toBe(400);
    expect((await call("GET", "/api/overview?status=none")).status).toBe(400);
  });

  it(`${STATUS_LIMIT} 個を超えて足せない`, async () => {
    for (let count = BUILT_IN_STATUSES.length; count < STATUS_LIMIT; count += 1) {
      await add(`状態 ${count}`, "flag");
    }
    expect((await call("POST", "/api/statuses", { name: "もう 1 つ", icon: "flag" })).status).toBe(409);
  });
});

async function call(method: string, path: string, body?: unknown) {
  const response = await app.request(
    path,
    body === undefined
      ? { method }
      : { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
    env,
  );
  return { status: response.status, body: await response.json<{ data: any }>() };
}

async function add(name: string, icon: string): Promise<string> {
  return (await call("POST", "/api/statuses", { name, icon })).body.data.id;
}

async function list(): Promise<unknown[]> {
  return (await call("GET", "/api/statuses")).body.data;
}

async function statusInOverview(query: string): Promise<string | undefined> {
  const { body } = await call("GET", `/api/overview${query}`);
  return body.data.flatMap((category: any) => category.ungrouped)[0]?.status;
}
