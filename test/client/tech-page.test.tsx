import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";
import { TechPage } from "../../src/client/pages/TechPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("技術詳細", () => {
  it("状態は5値のまま保存する", async () => {
    stubBrowser();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        const sent = JSON.parse(String(init.body)) as { status?: string; reason?: string };
        return Response.json({
          success: true,
          data: detail(sent.status ?? "", sent.reason ?? ""),
          error: null,
        });
      }
      const list = listFor(String(input));
      if (list !== null) {
        return Response.json({ success: true, data: list, error: null });
      }
      return Response.json({ success: true, data: detail("adopted", "速い"), error: null });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderPage();

    expect(await screen.findByRole("combobox", { name: "状態" })).toHaveProperty("value", "採用中");
    await userEvent.click(screen.getByRole("combobox", { name: "状態" }));
    await userEvent.click(await screen.findByRole("option", { name: "様子見" }));
    await userEvent.type(screen.getByRole("textbox", { name: "理由" }), "が様子を見る");
    await userEvent.click(screen.getByRole("button", { name: "保存" }));

    const patch = fetchMock.mock.calls.find((call) => call[1]?.method === "PATCH");
    expect(patch?.[1]?.body).toBe(JSON.stringify({ status: "watching", reason: "速いが様子を見る" }));
  });

  it("選んでから元に戻した状態は、ほかの項目の保存で送らない", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const fetchMock = stubApi();
    renderPage();
    for (const name of ["採用中", "未評価"]) {
      await user.click(await screen.findByRole("combobox", { name: "状態" }));
      await user.click(await screen.findByRole("option", { name }));
    }
    await user.type(screen.getByRole("textbox", { name: "理由" }), "軽い");
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(patchBody(fetchMock)).toEqual({ reason: "軽い" }));
  });

  it("別の画面で変わった状態と理由を、公式サイトだけの保存で元へ戻さない", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const answer = stubApi();
    let stored = { ...detail("unrated", ""), siteUrl: null as string | null };
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== "/api/techs/tech-1") {
        return answer(input, init);
      }
      if (init?.method === "PATCH") {
        stored = { ...stored, ...(JSON.parse(String(init.body)) as object) };
      }
      return Response.json({ success: true, data: stored, error: null });
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    const status = await screen.findByRole("combobox", { name: "状態" });
    stored = { ...stored, status: "adopted", reason: "速い" };
    await user.click(screen.getByRole("textbox", { name: "公式サイト" }));
    await user.paste("https://hono.dev/");
    await user.click(screen.getByRole("button", { name: "保存" }));

    await screen.findByRole("link", { name: /公式サイト hono\.dev/ });
    expect(stored).toMatchObject({ status: "adopted", reason: "速い", siteUrl: "https://hono.dev/" });
    expect(status).toHaveProperty("value", "採用中");
    expect(screen.getByRole("textbox", { name: "理由" })).toHaveProperty("value", "速い");
  });

  it("保存の応答を待つ間に書き足した理由を消さない", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const answer = stubApi();
    let finish: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        await held;
      }
      return answer(input, init);
    });
    renderPage();

    const reason = await screen.findByRole("textbox", { name: "理由" });
    await user.type(reason, "速い");
    await user.click(screen.getByRole("textbox", { name: "公式サイト" }));
    await user.paste("https://hono.dev/");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(screen.getByRole("button", { name: "保存" })).toHaveProperty("disabled", true);
    await user.type(reason, "。軽い");
    finish();
    await screen.findByRole("link", { name: /公式サイト hono\.dev/ });
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(patchBody(answer)).toEqual({ reason: "速い。軽い" }));
  });

  it("保存の応答を待つ間に元へ戻した理由も、次の保存で送る", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const answer = stubApi();
    let finish: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        await held;
      }
      return answer(input, init);
    });
    renderPage();

    const reason = await screen.findByRole("textbox", { name: "理由" });
    await user.type(reason, "速い");
    await user.click(screen.getByRole("textbox", { name: "公式サイト" }));
    await user.paste("https://hono.dev/");
    await user.click(screen.getByRole("button", { name: "保存" }));
    expect(screen.getByRole("button", { name: "保存" })).toHaveProperty("disabled", true);
    await user.clear(reason);
    finish();
    await screen.findByRole("link", { name: /公式サイト hono\.dev/ });
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(patchBody(answer)).toEqual({ reason: "" }));
  });

  it("書きかけて元に戻した理由は、分類を保存した後も、別の画面の理由を上書きしない", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const answer = stubApi();
    let stored = detail("adopted", "速い");
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) !== "/api/techs/tech-1") {
        return answer(input, init);
      }
      if (init?.method === "PATCH") {
        stored = { ...stored, ...(JSON.parse(String(init.body)) as object) };
      }
      return Response.json({ success: true, data: stored, error: null });
    });
    renderPage();
    await user.type(await screen.findByRole("textbox", { name: "理由" }), "x{Backspace}");
    stored = { ...stored, reason: "安定" };
    const category = screen.getByRole("combobox", { name: "大分類" });
    await waitFor(() => expect(category).toHaveProperty("disabled", false));
    await user.click(category);
    await user.click(await screen.findByRole("option", { name: "バックエンド" }));
    await user.click(screen.getByRole("button", { name: "分類とタグを保存" }));
    await screen.findByText("分類とタグを保存しました");
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "保存" })).toHaveProperty("disabled", false));
    expect(stored.reason).toBe("安定");
    expect(screen.getByRole("textbox", { name: "理由" })).toHaveProperty("value", "安定");
  });

  it("状態を保存した後に分類とタグを保存しても、開いた後で変わった分類とタグを元へ戻さない", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const server = stubStoredTech();
    renderPage();
    const category = await screen.findByRole("combobox", { name: "大分類" });
    await waitFor(() => expect(category).toHaveProperty("disabled", false));

    server.saveElsewhere({ categoryId: "backend", subcategoryIds: ["sub-web"], tags: [...detail("", "").tags, { name: "Cloudflare", kind: "vendor", source: "user" }] });
    await choose(user, "状態", "採用中");
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(category).toHaveProperty("value", "バックエンド"));
    expect(screen.getByRole("button", { name: "分類とタグを保存" })).toHaveProperty("disabled", true);

    await user.type(screen.getByRole("combobox", { name: "プロジェクトのタグ" }), "line-send{Enter}");
    await user.click(screen.getByRole("button", { name: "分類とタグを保存" }));
    await screen.findByText("分類とタグを保存しました");
    expect(server.sent.at(-1)).toEqual({
      tags: [
        { name: "Edge", kind: "topic" },
        { name: "Cloudflare", kind: "vendor" },
        { name: "line-send", kind: "project" },
      ],
    });
  });

  it("状態を保存しても、書きかけの分類とタグは残る。触っていない種類のタグは、変わった後のものを送る", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const server = stubStoredTech();
    renderPage();
    await waitFor(() => expect(screen.getByRole("combobox", { name: "大分類" })).toHaveProperty("disabled", false));
    await choose(user, "大分類", "インフラ");
    await user.type(screen.getByRole("combobox", { name: "プロジェクトのタグ" }), "line-send{Enter}");

    server.saveElsewhere({ categoryId: "backend", tags: [...detail("", "").tags, { name: "Cloudflare", kind: "vendor", source: "user" }] });
    await choose(user, "状態", "採用中");
    await user.click(screen.getByRole("button", { name: "保存" }));
    await screen.findByText("Cloudflare");
    await user.click(screen.getByRole("button", { name: "分類とタグを保存" }));
    await screen.findByText("分類とタグを保存しました");
    expect(server.sent.at(-1)).toEqual({
      categoryId: "infra",
      subcategoryIds: [],
      tags: [
        { name: "Edge", kind: "topic" },
        { name: "Cloudflare", kind: "vendor" },
        { name: "line-send", kind: "project" },
      ],
    });

    server.saveElsewhere({ categoryId: "backend", tags: [] });
    await choose(user, "状態", "様子見");
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(screen.getByRole("combobox", { name: "大分類" })).toHaveProperty("value", "バックエンド"));
    expect(screen.queryByText("line-send")).toBeNull();
  });

  it("選んでから元に戻した分類とタグは、状態を保存した後も、別の画面の分類とタグを上書きしない", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const server = stubStoredTech();
    server.saveElsewhere({ categoryId: "backend", subcategoryIds: ["sub-web"] });
    renderPage();
    const category = await screen.findByRole("combobox", { name: "大分類" });
    await waitFor(() => expect(category).toHaveProperty("value", "バックエンド"));
    await choose(user, "大分類", "インフラ");
    await choose(user, "大分類", "バックエンド");
    await choose(user, "小分類", "エッジ");
    await choose(user, "小分類", "エッジ");
    await user.type(screen.getByRole("combobox", { name: "話題のタグ" }), "x{Enter}{Backspace}");
    expect(screen.getByRole("button", { name: "分類とタグを保存" })).toHaveProperty("disabled", true);

    server.saveElsewhere({ categoryId: "infra", subcategoryIds: [], tags: [] });
    await choose(user, "状態", "採用中");
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(category).toHaveProperty("value", "インフラ"));
    expect(screen.queryByText("Edge")).toBeNull();
    expect(screen.getByRole("button", { name: "分類とタグを保存" })).toHaveProperty("disabled", true);
  });

  it("大分類を元に戻しても、その間に選んだ小分類は残る", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const server = stubStoredTech();
    server.saveElsewhere({ categoryId: "backend", subcategoryIds: ["sub-web"] });
    renderPage();
    await waitFor(() => expect(screen.getByRole("combobox", { name: "大分類" })).toHaveProperty("value", "バックエンド"));
    await choose(user, "大分類", "インフラ");
    await choose(user, "小分類", "Web フレームワーク");
    await choose(user, "小分類", "エッジ");
    await choose(user, "大分類", "バックエンド");
    await user.click(screen.getByRole("button", { name: "分類とタグを保存" }));
    await screen.findByText("分類とタグを保存しました");
    expect(server.sent.at(-1)).toEqual({ categoryId: "backend", subcategoryIds: ["sub-web", "sub-edge"] });
  });

  it("状態と分類は 1 つずつ保存し、片方の応答を待つ間は、もう片方を保存できない", async () => {
    stubBrowser();
    const user = userEvent.setup();
    stubStoredTech();
    const answer = globalThis.fetch;
    const held: (() => void)[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        await new Promise<void>((resume) => held.push(resume));
      }
      return answer(input, init);
    });
    renderPage();
    const saveStatus = await screen.findByRole("button", { name: "保存" });
    const saveTags = screen.getByRole("button", { name: "分類とタグを保存" });
    await user.type(screen.getByRole("combobox", { name: "プロジェクトのタグ" }), "line-send{Enter}");
    await choose(user, "状態", "採用中");

    await user.click(saveStatus);
    expect(saveTags).toHaveProperty("disabled", true);
    held[0]?.();
    await waitFor(() => expect(saveTags).toHaveProperty("disabled", false));
    await user.click(saveTags);
    expect(saveStatus).toHaveProperty("disabled", true);
    held[1]?.();
    await waitFor(() => expect(saveStatus).toHaveProperty("disabled", false));
  });

  it("公式サイトを別のタブで開くリンクを出し、直したときだけ送る", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const answer = stubApi();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === "/api/techs/tech-1" && init?.method !== "PATCH"
        ? Response.json({ success: true, data: { ...detail("adopted", "速い"), siteUrl: "https://hono.dev/" }, error: null })
        : answer(input, init),
    );
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    const link = await screen.findByRole("link", { name: /公式サイト hono\.dev/ });
    expect(link.getAttribute("href")).toBe("https://hono.dev/");
    expect(link.getAttribute("target")).toBe("_blank");

    const field = screen.getByRole("textbox", { name: "公式サイト" });
    await user.clear(field);
    await user.type(field, "https://example.com/");
    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() =>
      expect(patchBody(fetchMock)).toEqual({ siteUrl: "https://example.com/" }),
    );
    expect((await screen.findByRole("link", { name: /公式サイト/ })).getAttribute("href")).toBe("https://example.com/");
  });

  it("公式サイトを触らずに保存しても、開いた後で入った URL を消さない", async () => {
    stubBrowser();
    const user = userEvent.setup();
    let opened = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const list = listFor(String(input));
      if (list !== null) {
        return Response.json({ success: true, data: list, error: null });
      }
      const siteUrl = opened ? "https://hono.dev/" : null;
      opened = true;
      const patch = init?.method === "PATCH" ? (JSON.parse(String(init.body)) as object) : {};
      return Response.json({ success: true, data: { ...detail("adopted", "速い"), siteUrl, ...patch }, error: null });
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    const category = await screen.findByRole("combobox", { name: "大分類" });
    await waitFor(() => expect(category).toHaveProperty("disabled", false));
    await user.click(category);
    await user.click(await screen.findByRole("option", { name: "バックエンド" }));
    await user.click(screen.getByRole("button", { name: "分類とタグを保存" }));
    await screen.findByRole("link", { name: /公式サイト hono\.dev/ });
    expect(screen.getByRole("textbox", { name: "公式サイト" })).toHaveProperty("value", "https://hono.dev/");

    await user.click(screen.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(patchBody(fetchMock)).toEqual({}));
    expect(screen.getByRole("link", { name: /公式サイト hono\.dev/ })).toBeTruthy();
  });

  it.each([null, "hono.dev", "javascript:alert(1)"])("公式サイトが %s ならリンクを出さない", async (siteUrl) => {
    stubBrowser();
    vi.stubGlobal("fetch", async (input: RequestInfo | URL) =>
      Response.json({ success: true, data: listFor(String(input)) ?? { ...detail("adopted", ""), siteUrl }, error: null }),
    );
    renderPage();
    await screen.findByRole("heading", { name: "Hono" });
    expect(screen.queryByRole("link", { name: /公式サイト/ })).toBeNull();
  });

  it("未分類の技術に大分類と小分類を付け、触っていない項目は送らない", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const fetchMock = stubApi();
    renderPage();

    const category = await screen.findByRole("combobox", { name: "大分類" });
    await waitFor(() => expect(category).toHaveProperty("disabled", false));
    expect(screen.getByRole("button", { name: "分類とタグを保存" })).toHaveProperty("disabled", true);
    await user.click(category);
    await user.click(await screen.findByRole("option", { name: "バックエンド" }));
    await user.click(screen.getByRole("combobox", { name: "小分類" }));
    await user.click(await screen.findByRole("option", { name: "Web フレームワーク" }));
    await user.click(await screen.findByRole("option", { name: "エッジ" }));
    await user.click(screen.getByRole("button", { name: "分類とタグを保存" }));

    expect(await screen.findByText("分類とタグを保存しました")).toBeTruthy();
    expect(patchBody(fetchMock)).toEqual({
      categoryId: "backend",
      subcategoryIds: ["sub-web", "sub-edge"],
    });

    await user.click(category);
    await user.click(await screen.findByRole("option", { name: "インフラ" }));
    await user.click(screen.getByRole("button", { name: "分類とタグを保存" }));
    await waitFor(() => expect(patchBody(fetchMock)).toEqual({ categoryId: "infra", subcategoryIds: ["sub-web", "sub-edge"] }));
  });

  it("タグだけを変えたら、利用者のタグだけを送る", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const fetchMock = stubApi();
    renderPage();

    await user.type(await screen.findByRole("combobox", { name: "プロジェクトのタグ" }), "line-send{Enter}");
    await user.click(screen.getByRole("button", { name: "分類とタグを保存" }));

    await screen.findByText("分類とタグを保存しました");
    expect(patchBody(fetchMock)).toEqual({
      tags: [
        { name: "Edge", kind: "topic" },
        { name: "line-send", kind: "project" },
      ],
    });
    expect(screen.getByText(/AI が付けたタグ Yusuke/)).toBeTruthy();
  });

  it("選択中の大分類を選び直しても分類は外れず、クリアでだけ外れる", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const answer = stubApi();
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === "/api/techs/tech-1" && init?.method !== "PATCH") {
        const data = {
          ...detail("unrated", ""),
          categoryId: "backend",
          subcategoryIds: ["sub-web"],
        };
        return Response.json({ success: true, data, error: null });
      }
      return answer(input, init);
    });
    renderPage();

    const category = await screen.findByRole("combobox", { name: "大分類" });
    await waitFor(() => expect(category).toHaveProperty("value", "バックエンド"));
    await user.click(category);
    await user.click(await screen.findByRole("option", { name: "バックエンド" }));
    expect(category).toHaveProperty("value", "バックエンド");
    const save = screen.getByRole("button", { name: "分類とタグを保存" });
    expect(save).toHaveProperty("disabled", true);

    const clear = document.querySelector<HTMLElement>(".mantine-Select-section button");
    expect(clear).not.toBeNull();
    await user.click(clear as HTMLElement);
    expect(category).toHaveProperty("value", "");
    expect(save).toHaveProperty("disabled", false);
  });

  it("カンマを含むタグは 1 つのまま送る", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const fetchMock = stubApi();
    renderPage();

    await user.type(await screen.findByRole("combobox", { name: "ベンダーのタグ" }), "Acme, Inc.{Enter}");
    await user.click(screen.getByRole("combobox", { name: "プロジェクトのタグ" }));
    await user.paste("a, b");
    await user.keyboard("{Enter}");
    await user.click(screen.getByRole("button", { name: "分類とタグを保存" }));

    await screen.findByText("分類とタグを保存しました");
    expect(patchBody(fetchMock)).toEqual({
      tags: [
        { name: "Edge", kind: "topic" },
        { name: "Acme, Inc.", kind: "vendor" },
        { name: "a, b", kind: "project" },
      ],
    });
  });

  it("保存中は分類とタグを変えられない", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const answer = stubApi();
    let finish: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      finish = resolve;
    });
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        await held;
      }
      return answer(input, init);
    });
    renderPage();

    const project = await screen.findByRole("combobox", { name: "プロジェクトのタグ" });
    const category = screen.getByRole("combobox", { name: "大分類" });
    await waitFor(() => expect(category).toHaveProperty("disabled", false));
    await user.type(project, "line-send{Enter}");
    await user.click(screen.getByRole("button", { name: "分類とタグを保存" }));

    expect(project).toHaveProperty("disabled", true);
    expect(category).toHaveProperty("disabled", true);
    finish();
    await screen.findByText("分類とタグを保存しました");
    expect(project).toHaveProperty("disabled", false);
    expect(category).toHaveProperty("disabled", false);
  });

  it("関連メモからメモの画面へ行ける", async () => {
    stubBrowser();
    stubApi();
    renderPage();

    const link = await screen.findByRole("link", { name: /Hono を試す/ });
    expect(link.getAttribute("href")).toBe("/memos/memo-1");
  });

  it("理由、メモ、代わりに選べる技術の順に並べ、評価したものを先に出す", async () => {
    stubBrowser();
    const memos = Array.from({ length: 7 }, (_, index) => ({
      id: `m${index}`,
      title: `メモ${index}`,
      body: `メモ${index}\n\n本文${index}`,
      memoDate: null,
      relation: "subject",
    }));
    const peer = (id: string, name: string, status: string, reason: string | null, memoCount: number) => ({
      id, name, status, reason, memoCount,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        const data = url.endsWith("/api/subcategories/sub-web")
          ? {
              name: "Web フレームワーク",
              techs: [
                peer("a", "Express", "unrated", null, 1),
                peer("tech-1", "Hono", "adopted", "速い", 9),
                peer("b", "Elysia", "unrated", null, 4),
                peer("c", "Fastify", "rejected", "重い", 0),
              ],
            }
          : (listFor(url) ?? { ...detail("adopted", "速い"), memos, categoryId: "backend", subcategoryIds: ["sub-web"] });
        return Response.json({ success: true, data, error: null });
      }),
    );
    renderPage();
    // 本文が題名で始まるメモは、題名を繰り返さない。
    expect((await screen.findByRole("link", { name: /メモ0/ })).querySelector("small")?.textContent).toBe("本文0");

    await screen.findByRole("heading", { name: /代わりに選べる技術/ });
    expect(screen.getAllByRole("heading", { level: 2 }).map((item) => item.textContent)).toEqual([
      "メモ 7 件",
      "代わりに選べる技術 Web フレームワーク",
      "分類とタグ",
      "同じ技術をまとめる",
    ]);
    const hrefs = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
    expect(hrefs.filter((href) => href?.startsWith("/techs/"))).toEqual(["/techs/c", "/techs/b", "/techs/a"]);
    expect(hrefs).toContain("/subcategories/sub-web");
    expect(screen.getByText("重い")).toBeTruthy();

    expect(screen.queryByText("メモ6")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "ほか 2 件" }));
    expect(screen.getByText("メモ6")).toBeTruthy();
  });

  it("狭い幅では分類を読むだけにする", async () => {
    stubBrowser(true);
    stubApi();
    renderPage();

    expect(await screen.findByText("分類 未分類")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "分類とタグを保存" })).toBeNull();
  });

  it("通信に失敗したら日本語で知らせる", async () => {
    stubBrowser();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        throw new TypeError("offline");
      }),
    );

    render(
      <MantineProvider>
        <MemoryRouter initialEntries={["/techs/tech-1"]}>
          <Routes>
            <Route path="/techs/:id" element={<TechPage />} />
          </Routes>
        </MemoryRouter>
      </MantineProvider>,
    );

    expect(await screen.findByText("通信に失敗しました")).toBeTruthy();
  });
});

function stubApi() {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      const sent = JSON.parse(String(init.body)) as Record<string, unknown>;
      return Response.json({ success: true, data: { ...detail("unrated", ""), ...sent, tags: detail("", "").tags }, error: null });
    }
    return Response.json({
      success: true,
      data: listFor(String(input)) ?? detail("unrated", ""),
      error: null,
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function stubStoredTech() {
  const answer = stubApi();
  const sent: object[] = [];
  let stored = detail("unrated", "");
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    if (String(input) !== "/api/techs/tech-1") {
      return answer(input, init);
    }
    if (init?.method === "PATCH") {
      const patch = JSON.parse(String(init.body)) as Partial<typeof stored>;
      sent.push(patch);
      stored = { ...stored, ...patch, tags: patch.tags?.map((tag) => ({ ...tag, source: "user" })) ?? stored.tags };
    }
    return Response.json({ success: true, data: stored, error: null });
  });
  return {
    sent,
    saveElsewhere(next: Partial<typeof stored>): void {
      stored = { ...stored, ...next };
    },
  };
}

async function choose(user: ReturnType<typeof userEvent.setup>, label: string, option: string): Promise<void> {
  await user.click(screen.getByRole("combobox", { name: label }));
  await user.click(await screen.findByRole("option", { name: option }));
}

function patchBody(fetchMock: ReturnType<typeof stubApi>): unknown {
  const call = fetchMock.mock.calls.filter((item) => item[1]?.method === "PATCH").at(-1);
  return JSON.parse(String(call?.[1]?.body));
}

function renderPage(): void {
  render(
    <MantineProvider env="test">
      <MemoryRouter initialEntries={["/techs/tech-1"]}>
        <Routes>
          <Route path="/techs/:id" element={<TechPage />} />
        </Routes>
      </MemoryRouter>
    </MantineProvider>,
  );
}

function detail(status: string, reason: string) {
  return {
    id: "tech-1",
    name: "Hono",
    status,
    reason,
    siteUrl: null as string | null,
    updatedAt: "2026-10-10",
    categoryId: null as string | null,
    subcategoryIds: [] as string[],
    tags: [
      { name: "Edge", kind: "topic", source: "user" },
      { name: "Yusuke", kind: "vendor", source: "model" },
    ],
    aliases: [],
    memos: [{ id: "memo-1", title: "Hono を試す", body: "Workers で動かした", memoDate: "2026-10-01", relation: "subject" }],
  };
}

function listFor(url: string): object | null {
  if (url.endsWith("/api/techs")) {
    return [];
  }
  if (url.endsWith("/api/categories")) {
    return [
      { id: "backend", name: "バックエンド" },
      { id: "infra", name: "インフラ" },
    ];
  }
  if (url.endsWith("/api/subcategories")) {
    return [
      { id: "sub-web", name: "Web フレームワーク", categoryId: "backend" },
      { id: "sub-edge", name: "エッジ", categoryId: "infra" },
    ];
  }
  if (url.includes("/api/subcategories/")) {
    return { name: "Web フレームワーク", techs: [] };
  }
  return null;
}

function stubBrowser(narrow = false): void {
  // jsdom には無い。Mantine の候補一覧が、選択中の項目を開くときに呼ぶ。
  Element.prototype.scrollIntoView = () => undefined;
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: narrow,
    media: "",
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }));
}
