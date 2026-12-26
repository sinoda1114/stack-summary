import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { requestJson } from "../../src/client/api";
import { AppNav } from "../../src/client/components/AppNav";
import { inquireSystemPrompt } from "../../src/worker/ai/prompts/inquire.v3";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("画面ナビ", () => {
  it("左のサイドバーに、見る、整理する、設定の順で項目を出す", () => {
    stubDesktop();
    render(
      <MantineProvider>
        <MemoryRouter>
          <AppNav />
        </MemoryRouter>
      </MantineProvider>,
    );

    expect(document.querySelector("aside.sidebar")).toBeTruthy();
    expect(document.querySelector("header.masthead")).toBeNull();
    expect(document.querySelector("header.mobile-bar")).toBeNull();
    expect(screen.queryByRole("button", { name: "メニューを開く" })).toBeNull();
    expect(screen.getByRole("navigation", { name: "画面" })).toBeTruthy();
    expect(
      within(screen.getByRole("navigation", { name: "画面" }))
        .getAllByRole("link")
        .map((link) => link.textContent),
    ).toEqual(["取り込む", "全体図", "関係", "メモ", "未整理", "分類の設定", "全体図の設定", "書き出し"]);
    expect(within(screen.getByRole("group", { name: "見る" })).getAllByRole("link")).toHaveLength(3);
  });

  it("メニューのどの画面も、AIチャットに渡す使い方の案内に載っている", () => {
    stubDesktop();
    renderNav();
    const names = within(screen.getByRole("navigation", { name: "画面" }))
      .getAllByRole("link")
      .map((link) => link.textContent ?? "");
    expect(names.filter((name) => !inquireSystemPrompt.includes(`\n- ${name}: `))).toEqual([]);
  });

  it("未整理に未分類の件数を出し、画面を移ると取り直す", async () => {
    stubDesktop();
    let techs = [{ id: "a" }, { id: "b" }];
    vi.stubGlobal("fetch", async (path: string) => {
      expect(path).toBe("/api/inbox/unclassified");
      return Response.json({ success: true, data: techs, error: null });
    });
    renderNav();

    expect(await screen.findByRole("link", { name: "未整理 未分類 2 件" })).toBeTruthy();
    techs = [];
    await userEvent.click(screen.getByRole("link", { name: "メモ" }));
    expect(await screen.findByRole("link", { name: "未整理" })).toBeTruthy();
  });

  it("同じ画面で分類を保存しても、未整理の件数を取り直す", async () => {
    stubDesktop();
    let techs = [{ id: "a" }, { id: "b" }];
    vi.stubGlobal("fetch", async (_path: string, init?: RequestInit) => {
      if (init?.method === "PATCH") {
        techs = [{ id: "b" }];
      }
      return Response.json({ success: true, data: techs, error: null });
    });
    renderNav("/techs/a");

    expect(await screen.findByRole("link", { name: "未整理 未分類 2 件" })).toBeTruthy();
    await requestJson("/api/techs/a", { method: "PATCH" });
    expect(await screen.findByRole("link", { name: "未整理 未分類 1 件" })).toBeTruthy();
  });

  it("768px 以下でメニューを出す", () => {
    const queries: string[] = [];
    vi.stubGlobal(
      "matchMedia",
      (query: string) => {
        queries.push(query);
        return {
          matches: query === "(max-width: 768px)",
          media: query,
          onchange: null,
          addListener: () => undefined,
          removeListener: () => undefined,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          dispatchEvent: () => false,
        };
      },
    );
    renderNav();

    expect(queries).toContain("(max-width: 768px)");
    expect(screen.getByRole("button", { name: "メニューを開く" })).toBeTruthy();
    expect(document.querySelector("aside.sidebar")).toBeNull();
  });

  it("狭い幅ではサイドバーを隠し、メニューからドロワーを開く", async () => {
    stubMobile();
    renderNav();

    expect(document.querySelector("aside.sidebar")).toBeNull();
    expect(screen.queryByRole("link", { name: "全体図" })).toBeNull();
    const menu = screen.getByRole("button", { name: "メニューを開く" });
    expect(menu.textContent).toContain("☰");
    expect(menu.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector(".mobile-title")?.textContent).toBe("全体図");

    await userEvent.click(menu);

    expect(screen.getByRole("dialog", { name: "メニュー" })).toBeTruthy();
    expect(menu.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("link", { name: "全体図" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "関係" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "取り込む" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "メモ" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "未整理" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "分類の設定" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "書き出し" })).toBeTruthy();
  });

  it("狭い幅では外側か項目でドロワーを閉じる", async () => {
    stubMobile();
    renderNav();

    const menu = screen.getByRole("button", { name: "メニューを開く" });
    await userEvent.click(menu);
    const scrim = document.querySelector(".drawer-scrim");
    if (scrim === null) {
      throw new Error("背景がありません");
    }
    await userEvent.click(scrim);
    expect(document.querySelector("aside.sidebar")).toBeNull();
    expect(menu.getAttribute("aria-expanded")).toBe("false");

    await userEvent.click(menu);
    await userEvent.click(screen.getByRole("link", { name: "メモ" }));
    expect(document.querySelector("aside.sidebar")).toBeNull();
    expect(menu.getAttribute("aria-expanded")).toBe("false");
    expect(document.querySelector(".mobile-title")?.textContent).toBe("メモ");

    await userEvent.click(menu);
    await userEvent.keyboard("{Escape}");
    expect(document.querySelector("aside.sidebar")).toBeNull();
    expect(menu.getAttribute("aria-expanded")).toBe("false");
  });

  it("狭い幅では経路に応じた画面名を出す", () => {
    stubMobile();
    renderNav("/techs/hono");
    expect(document.querySelector(".mobile-title")?.textContent).toBe("技術");
    cleanup();
    renderNav("/relations/");
    expect(document.querySelector(".mobile-title")?.textContent).toBe("関係");
  });
});

function renderNav(path = "/"): void {
  render(
    <MantineProvider>
      <MemoryRouter initialEntries={[path]}>
        <AppNav />
      </MemoryRouter>
    </MantineProvider>,
  );
}

function stubDesktop(): void {
  stubMatch(false);
}

function stubMobile(): void {
  stubMatch(true);
}

function stubMatch(matches: boolean): void {
  vi.stubGlobal(
    "matchMedia",
    (query: string) => ({
      matches: query.includes("max-width") ? matches : false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }),
  );
}
