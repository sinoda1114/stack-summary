import { MantineProvider } from "@mantine/core";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router";
import type { TechStatus } from "../../src/shared/labels";
import { OverviewPage } from "../../src/client/pages/OverviewPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("全体図", () => {
  it("小分類が1つの大分類は小分類名を出さない", async () => {
    stubBrowser();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          success: true,
          data: [
            {
              id: "backend",
              name: "バックエンド",
              subcategoryCount: 1,
              subcategories: [
                {
                  id: "sub",
                  name: "フレームワーク",
                  techs: [
                    { id: "tech-1", name: "Hono", status: "unrated", memoCount: 1 },
                  ],
                },
              ],
            },
          ],
          error: null,
        }),
      ),
    );

    render(
      <MantineProvider>
        <MemoryRouter>
          <OverviewPage />
        </MemoryRouter>
      </MantineProvider>,
    );

    expect(await screen.findByText("Hono")).toBeTruthy();
    expect(screen.queryByText("フレームワーク")).toBeNull();
    expect(screen.getByRole("heading", { name: /バックエンド/ })).toBeTruthy();
  });

  it("小分類名は比較画面へリンクする", async () => {
    stubBrowser();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          success: true,
          data: [
            {
              id: "backend",
              name: "バックエンド",
              subcategoryCount: 2,
              subcategories: [
                {
                  id: "frameworks",
                  name: "フレームワーク",
                  techs: [{ id: "tech-1", name: "Hono", status: "unrated", memoCount: 1 }],
                },
                {
                  id: "runtimes",
                  name: "ランタイム",
                  techs: [{ id: "tech-2", name: "Workers", status: "adopted", memoCount: 1 }],
                },
              ],
            },
          ],
          error: null,
        }),
      ),
    );

    render(
      <MantineProvider>
        <MemoryRouter>
          <OverviewPage />
        </MemoryRouter>
      </MantineProvider>,
    );

    const framework = await screen.findByRole("link", { name: "フレームワーク" });
    const runtime = screen.getByRole("link", { name: "ランタイム" });
    expect(framework.getAttribute("href")).toBe("/subcategories/frameworks");
    expect(runtime.getAttribute("href")).toBe("/subcategories/runtimes");
  });

  it("絞り込みで残った1件でも小分類名を出す", async () => {
    stubBrowser();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          success: true,
          data: [
            {
              id: "backend",
              name: "バックエンド",
              subcategoryCount: 2,
              subcategories: [
                {
                  id: "frameworks",
                  name: "フレームワーク",
                  techs: [{ id: "tech-1", name: "Hono", status: "unrated", memoCount: 1 }],
                },
              ],
            },
          ],
          error: null,
        }),
      ),
    );

    render(
      <MantineProvider>
        <MemoryRouter>
          <OverviewPage />
        </MemoryRouter>
      </MantineProvider>,
    );

    const framework = await screen.findByRole("link", { name: "フレームワーク" });
    expect(framework.getAttribute("href")).toBe("/subcategories/frameworks");
  });

  it("遅い取得は新しい絞り込みを上書きしない", async () => {
    stubBrowser();
    let finishFirst: (response: Response) => void = () => undefined;
    let calls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input) === "/api/tags") {
          return Promise.resolve(Response.json({ success: true, data: [], error: null }));
        }
        calls += 1;
        if (calls === 1) {
          return new Promise<Response>((resolve, reject) => {
            finishFirst = resolve;
            init?.signal?.addEventListener("abort", () => {
              reject(new DOMException("aborted", "AbortError"));
            });
          });
        }
        return Promise.resolve(
          Response.json({
            success: true,
            data: [
              {
                id: "backend",
                name: "バックエンド",
                subcategoryCount: 1,
                subcategories: [
                  {
                    id: "sub",
                    name: "フレームワーク",
                    techs: [{ id: "tech-2", name: "Workers", status: "adopted", memoCount: 1 }],
                  },
                ],
              },
            ],
            error: null,
          }),
        );
      }),
    );

    render(
      <MantineProvider>
        <MemoryRouter>
          <OverviewPage />
        </MemoryRouter>
      </MantineProvider>,
    );

    await userEvent.type(screen.getByLabelText("技術を探す"), "w");
    expect(await screen.findByRole("button", { name: "Workers 採用中" })).toBeTruthy();
    await act(async () => {
      finishFirst(
        Response.json({
          success: true,
          data: [
            {
              id: "backend",
              name: "バックエンド",
              subcategoryCount: 1,
              subcategories: [
                {
                  id: "sub",
                  name: "フレームワーク",
                  techs: [{ id: "tech-1", name: "Hono", status: "unrated", memoCount: 1 }],
                },
              ],
            },
          ],
          error: null,
        }),
      );
    });
    expect(screen.queryByText("Hono")).toBeNull();
    expect(screen.queryByText("通信に失敗しました")).toBeNull();
    expect(screen.getByRole("button", { name: "Workers 採用中" })).toBeTruthy();
  });

  it("未分類の技術を出し、URL の絞り込みで取り直す", async () => {
    stubBrowser();
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const data =
        String(input) === "/api/tags"
          ? [{ name: "Edge" }, { name: "Yusuke" }]
          : [
              {
                id: null,
                name: "未分類",
                subcategoryCount: 0,
                subcategories: [],
                ungrouped: [{ id: "loose", name: "Mystery", status: "unrated", memoCount: 1 }],
              },
            ];
      return Response.json({ success: true, data, error: null });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <MantineProvider env="test">
        <MemoryRouter initialEntries={["/?status=unrated&q=my"]}>
          <OverviewPage />
          <Url />
        </MemoryRouter>
      </MantineProvider>,
    );

    expect(await screen.findByRole("button", { name: "Mystery" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: /未分類/ })).toBeTruthy();
    expect(screen.getByRole("textbox", { name: "技術を探す" })).toHaveProperty("value", "my");
    const asked = () => fetchMock.mock.calls.map((call) => String(call[0]));
    expect(asked()).toContain("/api/overview?q=my");

    await user.click(screen.getByRole("combobox", { name: "タグ" }));
    await user.click(await screen.findByRole("option", { name: "Edge" }));
    expect(screen.getByTestId("url").textContent).toBe("?status=unrated&q=my&tag=Edge");
    expect(asked()).toContain("/api/overview?tag=Edge&q=my");
  });

  it("続けて打った文字は、止まってから 1 回だけ問い合わせる", async () => {
    stubBrowser();
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      Response.json({ success: true, data: [], error: null }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(
      <MantineProvider>
        <MemoryRouter>
          <OverviewPage />
        </MemoryRouter>
      </MantineProvider>,
    );
    await screen.findByText("当てはまる技術はありません");
    await userEvent.type(screen.getByLabelText("技術を探す"), "workers");
    const searches = () => fetchMock.mock.calls.map(String).filter((url) => url.includes("q="));
    await waitFor(() => expect(searches().length).toBe(1));
    expect(searches()[0]).toContain("q=workers");
  });

  it("絞り込まないときは、未分類を件数だけ出し、技術の無い大分類は出さない", async () => {
    stubBrowser();
    stubOverview([
      category("language", "言語", []),
      category("backend", "バックエンド", [tech("hono", "Hono", "unrated")]),
      { ...category(null, "未分類", []), ungrouped: [tech("loose", "Mystery", "unrated")] },
    ]);
    renderPage();

    expect(await screen.findByText("まだ分類していない技術が 1 件あります")).toBeTruthy();
    expect(screen.getByRole("link", { name: "受け箱で整理する" }).getAttribute("href")).toBe(
      "/inbox?tab=unclassified",
    );
    expect(screen.getAllByRole("heading", { level: 2 }).map((item) => item.textContent)).toEqual([
      "バックエンド 1",
    ]);
    expect(screen.queryByText("Mystery")).toBeNull();
  });

  it("技術を押してその場で評価すると、表示と件数が変わる", async () => {
    stubBrowser();
    const fetchMock = stubOverview([
      category("backend", "バックエンド", [tech("hono", "Hono", "unrated")]),
    ]);
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Hono" }));
    expect(screen.getByRole("link", { name: "詳しく見る" }).getAttribute("href")).toBe("/techs/hono");
    await userEvent.click(screen.getByRole("button", { name: "採用中" }));

    expect(await screen.findByRole("button", { name: "Hono 採用中" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "採用中 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "未評価 0" })).toBeTruthy();
    const saved = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(saved?.[0]).toBe("/api/techs/hono");
    expect(saved?.[1]?.body).toBe(JSON.stringify({ status: "adopted" }));
  });

  it("評価を保存できないときは、元の状態のまま理由を出す", async () => {
    stubBrowser();
    stubOverview([category("backend", "バックエンド", [tech("hono", "Hono", "unrated")])], false);
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Hono" }));
    await userEvent.click(screen.getByRole("button", { name: "採用中" }));

    expect(await screen.findByText("保存できません")).toBeTruthy();
    expect(screen.getByRole("button", { name: "未評価 1" })).toBeTruthy();
  });

  it("状態で絞ると、当てはまる技術だけを残す", async () => {
    stubBrowser();
    stubOverview([
      category("backend", "バックエンド", [
        tech("hono", "Hono", "adopted"),
        tech("motia", "Motia", "unrated"),
      ]),
    ]);
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "採用中 1" }));
    expect(screen.getByRole("button", { name: "Hono 採用中" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Motia" })).toBeNull();
    expect(screen.getByTestId("url").textContent).toBe("?status=adopted");
  });
});

function tech(id: string, name: string, status: TechStatus) {
  return { id, name, status, memoCount: 1 };
}

function category(id: string | null, name: string, techs: ReturnType<typeof tech>[]) {
  return {
    id,
    name,
    ungrouped: [] as ReturnType<typeof tech>[],
    subcategoryCount: 1,
    subcategories: [{ id: `${id}-sub`, name: "比べる枠", techs }],
  };
}

function stubOverview(data: ReturnType<typeof category>[], saves = true) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      return saves
        ? Response.json({ success: true, data: {}, error: null })
        : Response.json(
            { success: false, data: null, error: { code: "invalid", message: "保存できません" } },
            { status: 400 },
          );
    }
    return Response.json({ success: true, data: String(input) === "/api/tags" ? [] : data, error: null });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderPage(): void {
  render(
    <MantineProvider env="test">
      <MemoryRouter>
        <OverviewPage />
        <Url />
      </MemoryRouter>
    </MantineProvider>,
  );
}

function Url() {
  return <output data-testid="url">{useLocation().search}</output>;
}

function stubBrowser(): void {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    media: "",
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }));
}
