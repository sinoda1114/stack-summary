import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { InboxPage } from "../../src/client/pages/InboxPage";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("未整理", () => {
  it("狭い幅では保存操作を出さない", async () => {
    stubMatch(true);
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string) => {
        if (String(input).includes("unrated")) {
          return Response.json({
            success: true,
            data: [{ id: "tech-1", name: "Hono", status: "unrated" }],
          });
        }
        return Response.json({ success: true, data: [] });
      }),
    );
    renderPage();
    expect(await screen.findByText("Hono")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "保存して次へ" })).toBeNull();
  });

  it("統合したあと、次の小分類に前の統合先を残さない", async () => {
    stubMatch(false);
    const server = stubServer();
    renderPage();
    await userEvent.click(await screen.findByRole("tab", { name: "新しい小分類 2" }));
    // 同じ名前の小分類が別の大分類にもあるので、大分類も出す。
    await userEvent.click(screen.getByRole("combobox", { name: "統合先" }));
    expect(await screen.findByRole("option", { name: "インフラ / 監視" })).toBeTruthy();
    await userEvent.click(screen.getByRole("option", { name: "バックエンド / 監視" }));
    await userEvent.click(screen.getByRole("button", { name: "統合" }));
    await screen.findByRole("tab", { name: "新しい小分類 1" });
    expect(screen.getByLabelText<HTMLInputElement>("改名").value).toBe("新しい B");
    expect(screen.getByRole<HTMLInputElement>("combobox", { name: "統合先" }).value).toBe("");
    await userEvent.click(screen.getByRole("button", { name: "統合" }));
    expect(server.writes).toEqual(["POST /api/subcategories/new-a/merge"]);
  });

  it("保存の途中でもう一度押しても、同じ保存を 2 回送らない", async () => {
    stubMatch(false);
    const server = stubServer();
    renderPage();
    const save = await screen.findByRole("button", { name: "保存して次へ" });
    const release = server.hold();
    await userEvent.click(save);
    await userEvent.click(save);
    release();
    await screen.findByRole("tab", { name: "未評価 0" });
    expect(server.writes).toEqual(["PATCH /api/techs/tech-1"]);
  });

  it("失敗した保存のあと、直してから送り直せる", async () => {
    stubMatch(false);
    const server = stubServer();
    renderPage();
    await userEvent.click(await screen.findByRole("tab", { name: "新しい小分類 2" }));
    const name = screen.getByLabelText<HTMLInputElement>("改名");
    await userEvent.clear(name);
    await userEvent.type(name, "使用済み");
    server.failNext("同じ名前の小分類があります");
    await userEvent.click(screen.getByRole("button", { name: "改名" }));
    expect(await screen.findByText("同じ名前の小分類があります")).toBeTruthy();
    expect(name.value).toBe("使用済み");
    await userEvent.click(screen.getByRole("button", { name: "改名" }));
    await waitFor(() => expect(server.writes).toHaveLength(2));
  });
});

function renderPage(): void {
  render(
    <MantineProvider env="test">
      <MemoryRouter>
        <InboxPage />
      </MemoryRouter>
    </MantineProvider>,
  );
}

function stubServer() {
  const backend = { categoryId: "backend", categoryName: "バックエンド" };
  let unrated = [{ id: "tech-1", name: "Hono", status: "unrated" }];
  let fresh = [
    { id: "new-a", name: "新しい A", ...backend },
    { id: "new-b", name: "新しい B", ...backend },
  ];
  const kept = [
    { id: "watch", name: "監視", ...backend },
    { id: "infra-watch", name: "監視", categoryId: "infra", categoryName: "インフラ" },
  ];
  const writes: string[] = [];
  let gate: Promise<void> = Promise.resolve();
  let failure: string | null = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method !== "GET") {
        writes.push(`${method} ${input}`);
        await gate;
        if (failure !== null) {
          const message = failure;
          failure = null;
          return Response.json({ success: false, data: null, error: { code: "conflict", message } });
        }
        if (input === "/api/techs/tech-1") {
          unrated = [];
        }
        if (input.endsWith("/merge")) {
          fresh = fresh.filter((item) => !input.includes(item.id));
        }
        return Response.json({ success: true, data: {} });
      }
      const data = {
        "/api/inbox/unrated": unrated,
        "/api/inbox/subcategories": fresh,
        "/api/subcategories": [...fresh, ...kept],
        "/api/categories": [
          { id: "backend", name: "バックエンド" },
          { id: "infra", name: "インフラ" },
        ],
      }[input];
      return Response.json({ success: true, data: data ?? [] });
    }),
  );
  return {
    writes,
    hold(): () => void {
      let release = () => {};
      gate = new Promise((resolve) => {
        release = resolve;
      });
      return release;
    },
    failNext(message: string): void {
      failure = message;
    },
  };
}

function stubMatch(matches: boolean): void {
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
