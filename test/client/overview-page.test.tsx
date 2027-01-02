import { MantineProvider } from "@mantine/core";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import type { TechStatus } from "../../src/shared/labels";
import { SearchShortcut } from "../../src/client/components/SearchShortcut";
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
              ungrouped: [],
              subcategories: [
                {
                  id: "sub",
                  name: "フレームワーク",
                  techs: [
                    { id: "tech-1", name: "Hono", status: "unrated", memoCount: 1, stars: 0 },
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
              ungrouped: [],
              subcategories: [
                {
                  id: "frameworks",
                  name: "フレームワーク",
                  techs: [{ id: "tech-1", name: "Hono", status: "unrated", memoCount: 1, stars: 0 }],
                },
                {
                  id: "runtimes",
                  name: "ランタイム",
                  techs: [{ id: "tech-2", name: "Workers", status: "adopted", memoCount: 1, stars: 0 }],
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

  it("小分類名の下に、誰でも知っている代表の名前を添える", async () => {
    stubBrowser();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          success: true,
          data: [
            {
              id: "design",
              name: "デザイン・映像",
              subcategoryCount: 3,
              ungrouped: [],
              subcategories: [
                {
                  id: "app.design",
                  name: "UI デザインツール",
                  techs: [{ id: "tech-1", name: "Paper", status: "unrated", memoCount: 1, stars: 0 }],
                },
                {
                  id: "app.record",
                  name: "画面録画",
                  techs: [
                    { id: "tech-2", name: "Loom", status: "unrated", memoCount: 1, stars: 0 },
                    { id: "tech-3", name: "OBS Studio", status: "unrated", memoCount: 1, stars: 0 },
                  ],
                },
                {
                  id: "made-by-user",
                  name: "自分で足した小分類",
                  techs: [{ id: "tech-4", name: "Kalka", status: "unrated", memoCount: 1, stars: 0 }],
                },
              ],
            },
          ],
          error: null,
        }),
      ),
    );

    const { container } = render(
      <MantineProvider>
        <MemoryRouter>
          <OverviewPage />
        </MemoryRouter>
      </MantineProvider>,
    );

    const link = await screen.findByRole("link", { name: "UI デザインツール" });
    const known = (row: string) => container.querySelector(`[data-row="${row}"] .shelf-known`)?.textContent ?? null;
    expect(link.closest(".shelf-label")?.textContent).toBe("UI デザインツールFigma、Sketch など");
    expect(known("app.record")).toBeNull();
    expect(known("made-by-user")).toBeNull();
  });

  it("絞り込み中は代表の名前を添えない", async () => {
    stubBrowser();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          success: true,
          data: [
            {
              id: "design",
              name: "デザイン・映像",
              subcategoryCount: 2,
              ungrouped: [],
              subcategories: [
                {
                  id: "app.design",
                  name: "UI デザインツール",
                  techs: [{ id: "tech-1", name: "Paper", status: "unrated", memoCount: 1, stars: 0 }],
                },
              ],
            },
          ],
          error: null,
        }),
      ),
    );

    const { container } = render(
      <MantineProvider>
        <MemoryRouter initialEntries={["/?q=paper"]}>
          <OverviewPage />
        </MemoryRouter>
      </MantineProvider>,
    );

    await screen.findByRole("link", { name: "UI デザインツール" });
    expect(container.querySelector(".shelf-known")).toBeNull();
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
              ungrouped: [],
              subcategories: [
                {
                  id: "frameworks",
                  name: "フレームワーク",
                  techs: [{ id: "tech-1", name: "Hono", status: "unrated", memoCount: 1, stars: 0 }],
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
                ungrouped: [],
                subcategories: [
                  {
                    id: "sub",
                    name: "フレームワーク",
                    techs: [{ id: "tech-2", name: "Workers", status: "adopted", memoCount: 1, stars: 0 }],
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

    await userEvent.type(screen.getByLabelText("探す"), "w");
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
              ungrouped: [],
              subcategories: [
                {
                  id: "sub",
                  name: "フレームワーク",
                  techs: [{ id: "tech-1", name: "Hono", status: "unrated", memoCount: 1, stars: 0 }],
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
                ungrouped: [{ id: "loose", name: "Mystery", status: "unrated", memoCount: 1, stars: 0 }],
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
    expect(screen.getByRole("textbox", { name: "探す" })).toHaveProperty("value", "my");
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
    await userEvent.type(screen.getByLabelText("探す"), "workers");
    const searches = () => fetchMock.mock.calls.map(String).filter((url) => url.startsWith("/api/overview?q="));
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
    expect(screen.getByRole("link", { name: "未整理の一覧を開く" }).getAttribute("href")).toBe(
      "/inbox?tab=unclassified",
    );
    expect(screen.getAllByRole("heading", { level: 2 }).map((item) => item.textContent)).toEqual([
      "バックエンド 1",
    ]);
    expect(screen.queryByText("Mystery")).toBeNull();
  });

  it("「⋯」を押してその場で評価すると、表示と件数が変わる", async () => {
    stubBrowser();
    const fetchMock = stubOverview([
      category("backend", "バックエンド", [tech("hono", "Hono", "unrated")]),
    ]);
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Hono の評価と移動" }));
    expect(screen.getByRole("button", { name: "詳しく見る" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "採用中" }));

    expect(await screen.findByRole("button", { name: "Hono 採用中" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "採用中 1" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "未評価 0" })).toBeTruthy();
    const saved = fetchMock.mock.calls.find(([, init]) => init?.method === "PATCH");
    expect(saved?.[0]).toBe("/api/techs/hono");
    expect(saved?.[1]?.body).toBe(JSON.stringify({ status: "adopted" }));
  });

  it("押して開いた画面から、公式サイトを別のタブで開ける", async () => {
    stubBrowser();
    stubOverview([category("backend", "バックエンド", [{ ...tech("hono", "Hono", "unrated"), siteUrl: "https://hono.dev/" }])]);
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Hono の評価と移動" }));
    const link = await screen.findByRole("link", { name: /公式サイト hono\.dev/ });
    expect(link.getAttribute("href")).toBe("https://hono.dev/");
    expect(link.getAttribute("target")).toBe("_blank");
    const firstRating = document.querySelector(".rate-options button");
    await waitFor(() => expect(document.activeElement).toBe(firstRating));
  });

  it("評価を保存できないときは、元の状態のまま理由を出す", async () => {
    stubBrowser();
    stubOverview([category("backend", "バックエンド", [tech("hono", "Hono", "unrated")])], false);
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "Hono の評価と移動" }));
    await userEvent.click(screen.getByRole("button", { name: "採用中" }));

    expect(await screen.findByText(/保存できません$/)).toBeTruthy();
    expect(await screen.findByRole("button", { name: "未評価 1" })).toBeTruthy();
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

  it("多い行もはじめから全部出し、「閉じる」で 5 件にする。絞り込み中は閉じた行も全部出す", async () => {
    stubBrowser();
    stubOverview([category("backend", "バックエンド", many(7))]);
    renderPage();

    const close = await screen.findByRole("button", { name: "バックエンド を閉じる" });
    expect(screen.getByRole("button", { name: "Tech7" })).toBeTruthy();
    await userEvent.click(close);
    expect(screen.getByRole("button", { name: "Tech5" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tech6" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "バックエンド の ほか 2 件" }));
    expect(screen.getByRole("button", { name: "Tech7" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "バックエンド を閉じる" }));

    await userEvent.click(screen.getByRole("button", { name: "未評価 7" }));
    expect(screen.getByRole("button", { name: "Tech7" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /ほか|閉じる/ })).toBeNull();
  });

  it("5 件までの行には「閉じる」を出さない", async () => {
    stubBrowser();
    stubOverview([category("backend", "バックエンド", many(5))]);
    renderPage();

    expect(await screen.findByRole("button", { name: "Tech5" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: /閉じる/ })).toBeNull();
  });

  it("「⋯」を押すと、理由を見せる。理由が無ければ主題のメモの出だしを見せる", async () => {
    stubBrowser();
    const memos = [{ title: "題", body: "あ".repeat(120), memoDate: "2026-12-18", relation: "subject" }];
    const data = [category("backend", "バックエンド", [tech("hono", "Hono", "unrated")])];
    stubOverview(data, true, { aliases: [], reason: "軽いから", siteUrl: null, memos });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Hono の評価と移動" }));
    expect(await screen.findByText("軽いから")).toBeTruthy();

    cleanup();
    stubOverview(data, true, { aliases: [], reason: null, siteUrl: null, memos });
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "Hono の評価と移動" }));
    expect(await screen.findByText(`${"あ".repeat(90)}…`)).toBeTruthy();
    expect(screen.getByText("2026-12-18 のメモから")).toBeTruthy();
  });

  it("取り直しに失敗しても前の内容を残し、もう一度読み込める", async () => {
    stubBrowser();
    let broken = false;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        if (broken) {
          throw new TypeError("offline");
        }
        const data = [category("backend", "バックエンド", [tech("hono", "Hono", "unrated")])];
        return Response.json({ success: true, data: String(input) === "/api/tags" ? [] : data, error: null });
      }),
    );
    renderPage();
    await screen.findByRole("button", { name: "Hono" });

    broken = true;
    await userEvent.type(screen.getByLabelText("探す"), "h");
    expect((await screen.findByRole("alert")).textContent).toContain("前に読み込んだ内容を表示しています");
    expect(screen.getByRole("button", { name: "Hono" })).toBeTruthy();

    broken = false;
    await userEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("評価で絞り込みから外れたら、キーボードの位置を絞り込みへ移す", async () => {
    stubBrowser();
    stubOverview([category("backend", "バックエンド", [tech("hono", "Hono", "unrated")])]);
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "未評価 1" }));
    await userEvent.click(screen.getByRole("button", { name: "Hono の評価と移動" }));
    await userEvent.click(screen.getByRole("button", { name: "採用中" }));

    await waitFor(() => expect(screen.queryByRole("button", { name: "Hono" })).toBeNull());
    await waitFor(() => expect(document.activeElement?.textContent).toBe("未評価 0"));
  });

  it("言葉で探すと、技術の下にメモも出す。状態で絞ると出さない", async () => {
    stubBrowser();
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      const data = url.startsWith("/api/memos")
        ? {
            memos: [{ id: "memo-1", title: "ログインの比較", memoDate: "2026-05-01", excerpt: "…Clerk の認証は速い" }],
            nextCursor: null,
          }
        : url === "/api/tags"
          ? []
          : [category("api", "共通機能", [tech("clerk", "Clerk", "unrated")])];
      return Response.json({ success: true, data, error: null });
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();
    await screen.findByRole("button", { name: "Clerk" });
    const memoRequests = () => fetchMock.mock.calls.map(String).filter((url) => url.startsWith("/api/memos"));
    expect(memoRequests()).toEqual([]);

    await userEvent.type(screen.getByLabelText("探す"), "認証");
    const link = await screen.findByRole("link", { name: /ログインの比較/ });
    expect(link.getAttribute("href")).toBe("/memos/memo-1");
    expect(link.textContent).toContain("…Clerk の認証は速い");
    expect(link.querySelector("mark")?.textContent).toBe("認証");
    expect(memoRequests()).toHaveLength(1);
    expect(screen.getByRole("button", { name: "メモ 1 件を見る" })).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "未評価 1" }));
    expect(screen.queryByRole("link", { name: /ログインの比較/ })).toBeNull();
  });

  it("図へ切り替えると、タグと状態の絞り込みだけを引き継ぐ", async () => {
    stubBrowser();
    stubOverview([category("backend", "バックエンド", many(1))]);
    renderPage("/?q=tech&tag=OSS&status=adopted");
    await userEvent.click(await screen.findByRole("radio", { name: "3D" }));
    await waitFor(() => expect(screen.getByTestId("url").textContent).toBe("?tag=OSS&status=adopted"));
  });

  it("別の画面で Ctrl+K を押すと、全体図の検索欄へ移る", async () => {
    stubBrowser();
    stubOverview([category("backend", "バックエンド", [tech("hono", "Hono", "unrated")])]);
    render(
      <MantineProvider env="test">
        <MemoryRouter initialEntries={["/other"]}>
          <SearchShortcut />
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/other" element={<p>別の画面</p>} />
          </Routes>
        </MemoryRouter>
      </MantineProvider>,
    );
    await userEvent.keyboard("{Control>}k{/Control}");
    const field = await screen.findByLabelText("探す");
    expect(document.activeElement).toBe(field);

    await userEvent.click(document.body);
    expect(document.activeElement).not.toBe(field);
    await userEvent.keyboard("{Control>}k{/Control}");
    expect(document.activeElement).toBe(field);
  });

  it("別の画面に書きかけの文があれば、Ctrl+K で移らない", async () => {
    stubBrowser();
    render(
      <MantineProvider env="test">
        <MemoryRouter initialEntries={["/other"]}>
          <SearchShortcut />
          <Routes>
            <Route path="/" element={<p>全体図</p>} />
            <Route path="/other" element={<textarea aria-label="原文" />} />
          </Routes>
        </MemoryRouter>
      </MantineProvider>,
    );
    await userEvent.type(screen.getByLabelText("原文"), "書きかけ");
    await userEvent.keyboard("{Control>}k{/Control}");
    expect(screen.getByLabelText<HTMLTextAreaElement>("原文").value).toBe("書きかけ");
  });

  it("別の画面から戻ると、閉じた行とスクロールの位置が戻る", async () => {
    stubBrowser();
    const scrollTo = vi.fn();
    vi.stubGlobal("scrollTo", scrollTo);
    stubOverview([category("backend", "バックエンド", many(7))]);
    render(
      <MantineProvider env="test">
        <MemoryRouter initialEntries={[{ pathname: "/", key: "kept" }]}>
          <Link to="/other">別の画面</Link>
          <Link to="/">全体図を開き直す</Link>
          <Routes>
            <Route path="/" element={<OverviewPage />} />
            <Route path="/other" element={<Back />} />
          </Routes>
        </MemoryRouter>
      </MantineProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "バックエンド を閉じる" }));
    vi.stubGlobal("scrollY", 640);
    await userEvent.click(screen.getByRole("link", { name: "別の画面" }));
    await userEvent.click(screen.getByRole("button", { name: "戻る" }));

    expect(await screen.findByRole("button", { name: "バックエンド の ほか 2 件" })).toBeTruthy();
    expect(scrollTo).toHaveBeenCalledWith(0, 640);

    scrollTo.mockClear();
    await userEvent.click(screen.getByRole("link", { name: "別の画面" }));
    await userEvent.click(screen.getByRole("link", { name: "全体図を開き直す" }));
    expect(await screen.findByRole("button", { name: "バックエンド を閉じる" })).toBeTruthy();
    expect(scrollTo).not.toHaveBeenCalled();
  });
});

function many(count: number) {
  return Array.from({ length: count }, (_, index) => tech(`t${index + 1}`, `Tech${index + 1}`, "unrated"));
}

function Back() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate(-1)}>
      戻る
    </button>
  );
}

function tech(id: string, name: string, status: TechStatus): { id: string; name: string; status: TechStatus; memoCount: number; stars: number; siteUrl: string | null } {
  return { id, name, status, memoCount: 1, stars: 0, siteUrl: null };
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

function stubOverview(
  data: ReturnType<typeof category>[],
  saves = true,
  note: { aliases: []; reason: string | null; siteUrl: string | null; memos: { title: string; body: string; memoDate: string | null; relation: string }[] } = {
    aliases: [],
    reason: null,
    siteUrl: null,
    memos: [],
  },
) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (init?.method === "PATCH") {
      return saves
        ? Response.json({ success: true, data: {}, error: null })
        : Response.json(
            { success: false, data: null, error: { code: "invalid", message: "保存できません" } },
            { status: 400 },
          );
    }
    if (String(input).startsWith("/api/techs/")) {
      return Response.json({ success: true, data: note, error: null });
    }
    return Response.json({ success: true, data: String(input) === "/api/tags" ? [] : data, error: null });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderPage(at = "/"): void {
  render(
    <MantineProvider env="test">
      <MemoryRouter initialEntries={[at]}>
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
  vi.stubGlobal("scrollTo", () => undefined);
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
