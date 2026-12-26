import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Link, MemoryRouter, Route, Routes, useNavigate } from "react-router";
import { MemoText } from "../../src/client/components/MemoText";
import { ExportPage } from "../../src/client/pages/ExportPage";
import { MemoPage } from "../../src/client/pages/MemoPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("メモと書き出しの画面", () => {
  it("狭い幅では格上げと書き出しを出さない", async () => {
    stubMatch(true);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          success: true,
          data: {
            id: "memo-1",
            title: "題",
            body: "本文",
            memoDate: null,
            techs: [],
            mentions: [{ name: "Laya" }],
            similars: [],
          },
        }),
      ),
    );
    render(
      <MantineProvider>
        <MemoryRouter initialEntries={["/memos/memo-1"]}>
          <Routes>
            <Route path="/memos/:id" element={<MemoPage />} />
          </Routes>
        </MemoryRouter>
      </MantineProvider>,
    );
    expect(await screen.findByText("言及 Laya")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "格上げ" })).toBeNull();

    render(
      <MantineProvider>
        <ExportPage />
      </MantineProvider>,
    );
    expect(screen.getByText("この幅では書き出しを出しません。")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "JSON" })).toBeNull();
  });

  it("広い幅では書き出しを出し、本文の http だけをリンクにする", () => {
    stubMatch(false);
    render(
      <MantineProvider>
        <ExportPage />
      </MantineProvider>,
    );
    expect(screen.getByRole("button", { name: "JSON" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Markdown" })).toBeTruthy();

    render(
      <MemoText text="見る https://example.com/a. と https://example.com/b),; javascript:alert(1)" />,
    );
    const link = screen.getByRole("link", { name: "https://example.com/a" });
    const tail = screen.getByRole("link", { name: "https://example.com/b" });
    expect(link.getAttribute("href")).toBe("https://example.com/a");
    expect(tail.getAttribute("href")).toBe("https://example.com/b");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.parentElement?.textContent).toBe(
      "見る https://example.com/a. と https://example.com/b),; javascript:alert(1)",
    );
    expect(screen.queryByRole("link", { name: /javascript/ })).toBeNull();

    cleanup();
    render(<MemoText text="資料 HTTP://EXAMPLE.COM/A. と HTTPS://EXAMPLE.COM/B),;" />);
    const upper = screen.getByRole("link", { name: "HTTP://EXAMPLE.COM/A" });
    const upperSecure = screen.getByRole("link", { name: "HTTPS://EXAMPLE.COM/B" });
    expect(upper.getAttribute("href")).toBe("HTTP://EXAMPLE.COM/A");
    expect(upperSecure.getAttribute("href")).toBe("HTTPS://EXAMPLE.COM/B");
    expect(upper.parentElement?.textContent).toBe(
      "資料 HTTP://EXAMPLE.COM/A. と HTTPS://EXAMPLE.COM/B),;",
    );
  });

  it("URL のすぐ後に続く日本語の区切りから先は、リンクに入れない", () => {
    render(
      <MemoText text="「https://example.com/a」、https://example.com/b。次は（https://example.com/c）と https://ja.wikipedia.org/wiki/日本語" />,
    );
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "https://example.com/a",
      "https://example.com/b",
      "https://example.com/c",
      "https://ja.wikipedia.org/wiki/日本語",
    ]);
  });

  it("URL の中の日本語に続く句読点は、リンクに残す", () => {
    render(
      <MemoText text={"https://ja.wikipedia.org/wiki/ぼくは明日、昨日のきみとデートする\n「https://ja.wikipedia.org/wiki/サクラ（植物）」。"} />,
    );
    expect(screen.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual([
      "https://ja.wikipedia.org/wiki/ぼくは明日、昨日のきみとデートする",
      "https://ja.wikipedia.org/wiki/サクラ（植物）",
    ]);
  });

  it("取得に失敗したら日本語の理由を出す", async () => {
    stubMatch(false);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          success: false,
          data: null,
          error: { code: "forbidden", message: "認証に失敗しました" },
        }),
      ),
    );
    render(
      <MantineProvider>
        <MemoryRouter initialEntries={["/memos"]}>
          <Routes>
            <Route path="/memos" element={<MemoPage />} />
          </Routes>
        </MemoryRouter>
      </MantineProvider>,
    );
    expect(await screen.findByText("認証に失敗しました")).toBeTruthy();
  });

  it("「続きを見る」で足したメモは、別の画面から戻っても残る", async () => {
    stubMatch(false);
    vi.stubGlobal("scrollTo", vi.fn());
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const more = String(input).includes("cursor=");
      const id = more ? "m2" : "m1";
      const memo = { id, title: more ? "パスの話" : "バスの話", memoDate: null, excerpt: null };
      return Response.json({
        success: true,
        data: { memos: [memo], nextCursor: more ? null : "next" },
        error: null,
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <MantineProvider>
        <MemoryRouter initialEntries={[{ pathname: "/memos", search: "?q=バス", key: "more" }]}>
          <Link to="/other">別の画面</Link>
          <Routes>
            <Route path="/memos" element={<MemoPage />} />
            <Route path="/other" element={<Back />} />
          </Routes>
        </MemoryRouter>
      </MantineProvider>,
    );
    await userEvent.click(await screen.findByRole("button", { name: "続きを見る" }));
    const second = await screen.findByRole("link", { name: /パスの話/ });
    // 濁点と半濁点は別の字として扱う。
    expect(second.querySelector("mark")).toBeNull();
    await userEvent.click(screen.getByRole("link", { name: "別の画面" }));
    await userEvent.click(screen.getByRole("button", { name: "戻る" }));
    expect(await screen.findByRole("link", { name: /パスの話/ })).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("探した言葉を URL から戻し、当たった場所を見せる", async () => {
    stubMatch(false);
    const fetchMock = vi.fn(async (_input: RequestInfo | URL) =>
      Response.json({
        success: true,
        data: { memos: [{ id: "m1", title: "題", memoDate: null, excerpt: "本文の認証の話" }], nextCursor: null },
        error: null,
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(
      <MantineProvider>
        <MemoryRouter initialEntries={["/memos?q=認証"]}>
          <Routes>
            <Route path="/memos" element={<MemoPage />} />
          </Routes>
        </MemoryRouter>
      </MantineProvider>,
    );
    expect((await screen.findByRole("link")).textContent).toContain("本文の認証の話");
    expect(screen.getByLabelText<HTMLInputElement>("検索").value).toBe("認証");
    expect(fetchMock.mock.calls.map((call) => call[0])).toEqual([`/api/memos?q=${encodeURIComponent("認証")}`]);
  });

  it("格上げのあと詳細の取り直しが失敗しても本文を残す", async () => {
    stubMatch(false);
    let detailCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "POST" && String(input).includes("/api/mentions/promote")) {
          return Response.json({
            success: true,
            data: { techId: "tech-1" },
            error: null,
          });
        }
        detailCalls += 1;
        if (detailCalls === 1) {
          return Response.json({
            success: true,
            data: {
              id: "memo-1",
              title: "題",
              body: "本文",
              memoDate: null,
              techs: [],
              mentions: [{ name: "Laya" }],
              similars: [],
            },
            error: null,
          });
        }
        return Response.json(
          {
            success: false,
            data: null,
            error: { code: "failed", message: "メモを取得できませんでした" },
          },
          { status: 500 },
        );
      }),
    );
    render(
      <MantineProvider>
        <MemoryRouter initialEntries={["/memos/memo-1"]}>
          <Routes>
            <Route path="/memos/:id" element={<MemoPage />} />
          </Routes>
        </MemoryRouter>
      </MantineProvider>,
    );
    expect(await screen.findByRole("button", { name: "格上げ" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "格上げ" }));
    expect(await screen.findByText("メモを取得できませんでした")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "題" })).toBeTruthy();
    expect(screen.getByText("本文")).toBeTruthy();
    expect(screen.getByText("言及 Laya")).toBeTruthy();
  });

  it("経路が変わると前のメモを消し、遅れた格上げの再取得は捨てる", async () => {
    stubMatch(false);
    let memo1Gets = 0;
    let releaseRefresh: ((response: Response) => void) | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (init?.method === "POST") {
          return Response.json({
            success: true,
            data: { techId: "tech-1" },
            error: null,
          });
        }
        if (url.endsWith("/api/memos/memo-2")) {
          return Response.json({
            success: true,
            data: {
              id: "memo-2",
              title: "次の題",
              body: "次の本文",
              memoDate: null,
              techs: [],
              mentions: [{ name: "New" }],
              similars: [],
            },
            error: null,
          });
        }
        memo1Gets += 1;
        if (memo1Gets === 1) {
          return Response.json({
            success: true,
            data: {
              id: "memo-1",
              title: "前の題",
              body: "前の本文",
              memoDate: null,
              techs: [],
              mentions: [{ name: "Old" }],
              similars: [{ id: "memo-2", title: "次の題" }],
            },
            error: null,
          });
        }
        return new Promise<Response>((resolve) => {
          releaseRefresh = resolve;
        });
      }),
    );
    render(
      <MantineProvider>
        <MemoryRouter initialEntries={["/memos/memo-1"]}>
          <Routes>
            <Route path="/memos/:id" element={<MemoPage />} />
          </Routes>
        </MemoryRouter>
      </MantineProvider>,
    );
    expect(await screen.findByRole("heading", { name: "前の題" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "格上げ" }));
    await waitFor(() => expect(memo1Gets).toBe(2));
    await userEvent.click(screen.getByRole("link", { name: "次の題" }));
    expect(screen.queryByText("言及 Old")).toBeNull();
    expect(await screen.findByRole("heading", { name: "次の題" })).toBeTruthy();
    releaseRefresh?.(
      Response.json({
        success: true,
        data: {
          id: "memo-1",
          title: "前の題",
          body: "格上げ後",
          memoDate: null,
          techs: [],
          mentions: [],
          similars: [],
        },
        error: null,
      }),
    );
    expect(await screen.findByText("言及 New")).toBeTruthy();
    expect(screen.queryByText("格上げ後")).toBeNull();
    expect(screen.getByRole("heading", { name: "次の題" })).toBeTruthy();
  });
});

function stubMatch(matches: boolean): void {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches,
    media: "",
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }));
}

function Back() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate(-1)}>
      戻る
    </button>
  );
}
