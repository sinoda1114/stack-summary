import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ImportPage } from "../../src/client/pages/ImportPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("取り込み画面", () => {
  it("貼り付けを送り、履歴の失敗を出す", async () => {
    mockMatch(false);
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (init?.method === "POST") {
        return json(
          {
            success: true,
            data: importRow("queued"),
            error: null,
          },
          202,
        );
      }
      if (url.endsWith("/api/imports")) {
        return json({
          success: true,
          data: [importRow("failed")],
          error: null,
        });
      }
      throw new Error(url);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <MantineProvider>
        <ImportPage />
      </MantineProvider>,
    );

    expect(await screen.findByText("失敗")).toBeTruthy();
    expect(screen.getByText("分けて貼ってください")).toBeTruthy();
    await userEvent.type(screen.getByLabelText("貼り付け"), "Hono");
    await userEvent.click(screen.getByRole("button", { name: "取り込む" }));
    expect(await screen.findByText("取り込みを開始しました")).toBeTruthy();
  });

  it("開始したあとに履歴取得が失敗しても、開始の文言は残す", async () => {
    mockMatch(false);
    let listCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "POST") {
          return json(
            {
              success: true,
              data: importRow("queued"),
              error: null,
            },
            202,
          );
        }
        listCalls += 1;
        if (listCalls === 1) {
          return json({ success: true, data: [], error: null });
        }
        return json(
          {
            success: false,
            data: null,
            error: { code: "failed", message: "取り込み履歴を取得できませんでした" },
          },
          500,
        );
      }),
    );
    render(
      <MantineProvider>
        <ImportPage />
      </MantineProvider>,
    );
    const pasted = await screen.findByLabelText("貼り付け");
    await userEvent.type(pasted, "Hono");
    await userEvent.click(screen.getByRole("button", { name: "取り込む" }));
    expect(await screen.findByText("取り込みを開始しました")).toBeTruthy();
    expect(screen.getByText("取り込み履歴を取得できませんでした")).toBeTruthy();
    expect(screen.getByLabelText("貼り付け")).toHaveProperty("value", "");
  });

  it("同じ原文と処理中は開始したと出さない", async () => {
    mockMatch(false);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "POST") {
          return json({
            success: true,
            data: importRow("done"),
            error: null,
          });
        }
        return json({ success: true, data: [], error: null });
      }),
    );
    render(
      <MantineProvider>
        <ImportPage />
      </MantineProvider>,
    );
    await userEvent.type(await screen.findByLabelText("貼り付け"), "Hono");
    await userEvent.click(screen.getByRole("button", { name: "取り込む" }));
    expect(await screen.findByText("同じ原文です")).toBeTruthy();
  });

  it("処理中の原文は処理中と出す", async () => {
    mockMatch(false);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
        if (init?.method === "POST") {
          return json({
            success: true,
            data: importRow("processing"),
            error: null,
          });
        }
        return json({ success: true, data: [], error: null });
      }),
    );
    render(
      <MantineProvider>
        <ImportPage />
      </MantineProvider>,
    );
    await userEvent.type(await screen.findByLabelText("貼り付け"), "Hono");
    await userEvent.click(screen.getByRole("button", { name: "取り込む" }));
    expect(await screen.findByText("処理中です")).toBeTruthy();
  });

  it("失敗した取り込みだけを、履歴からもう一度処理できる", async () => {
    mockMatch(false);
    let retried = false;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === "POST") {
        expect(String(input)).toBe("/api/imports/import-1/reprocess");
        retried = true;
        return json({ success: true, data: importRow("queued"), error: null }, 202);
      }
      const rows = [importRow(retried ? "queued" : "failed"), { ...importRow("done"), id: "import-2" }];
      return json({ success: true, data: rows, error: null });
    });
    vi.stubGlobal("fetch", fetchMock);
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: "もう一度処理する" }));
    expect(await screen.findByText("もう一度処理を始めました")).toBeTruthy();
    expect(await screen.findByText("待ち")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "もう一度処理する" })).toBeNull();
  });

  it("もう一度処理できなければ理由を出し、ボタンは残す", async () => {
    mockMatch(false);
    vi.stubGlobal("fetch", async (_input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "POST"
        ? json({ success: false, data: null, error: { code: "rate_limited", message: "回数の上限です" } }, 429)
        : json({ success: true, data: [importRow("failed")], error: null }),
    );
    renderPage();
    await userEvent.click(await screen.findByRole("button", { name: "もう一度処理する" }));
    expect(await screen.findByText("回数の上限です")).toBeTruthy();
    expect(screen.getByRole("button", { name: "もう一度処理する" })).toHaveProperty("disabled", false);
  });

  it("失敗した原文を貼り直したら、履歴に無くても行を出してやり直せる。断られても行は残る", async () => {
    mockMatch(false);
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith("/reprocess")) {
        return json({ success: false, data: null, error: { code: "rate_limited", message: "回数の上限です" } }, 429);
      }
      return json({ success: true, data: init?.method === "POST" ? importRow("failed") : [], error: null });
    });
    renderPage();
    await userEvent.type(await screen.findByLabelText("貼り付け"), "Hono");
    await userEvent.click(screen.getByRole("button", { name: "取り込む" }));
    expect(await screen.findByText(/前に失敗した原文です.*「もう一度処理する」/)).toBeTruthy();
    await userEvent.click(await screen.findByRole("button", { name: "もう一度処理する" }));
    expect(await screen.findByText("回数の上限です")).toBeTruthy();
    expect(screen.getByRole("button", { name: "もう一度処理する" })).toHaveProperty("disabled", false);
  });

  it("767px 以下では貼り付け欄を出さない", async () => {
    mockMatch(true);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        json({ success: true, data: [importRow("failed")], error: null }),
      ),
    );
    render(
      <MantineProvider>
        <ImportPage />
      </MantineProvider>,
    );
    expect(
      await screen.findByText(
        "この幅では取り込みを出しません。スマホ幅では閲覧だけを出すためです。取り込みはパソコンのブラウザでこのページを開いてください。",
      ),
    ).toBeTruthy();
    expect(screen.queryByLabelText("貼り付け")).toBeNull();
    expect(await screen.findByText("失敗")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "もう一度処理する" })).toBeNull();
  });
});

function renderPage(): void {
  render(
    <MantineProvider>
      <ImportPage />
    </MantineProvider>,
  );
}

function importRow(status: "queued" | "processing" | "done" | "failed") {
  return {
    id: "import-1",
    status,
    memoCount: status === "queued" ? 1 : 0,
    skippedCount: 0,
    error: status === "failed" ? "分けて貼ってください" : null,
    sourceLabel: null,
    createdAt: "2026-10-10T00:00:00.000Z",
    updatedAt: "2026-10-10T00:00:00.000Z",
  };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function mockMatch(matches: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }));
}
