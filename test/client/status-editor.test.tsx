import { MantineProvider } from "@mantine/core";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OverviewPage } from "../../src/client/pages/OverviewPage";
import { SettingsPage } from "../../src/client/pages/SettingsPage";
import { StatusProvider } from "../../src/client/statuses";
import { BUILT_IN_STATUSES, type CountedStatus } from "../../src/shared/statuses";

let statuses: CountedStatus[];
let failing: boolean;
let calls: { method: string; url: string; body: unknown }[];

beforeEach(() => {
  calls = [];
  failing = false;
  statuses = [
    ...BUILT_IN_STATUSES.map((item) => ({ ...item, count: 0 })),
    { id: "own-1", name: "検証中", icon: "clock", sortOrder: 4, count: 3 },
  ];
  vi.stubGlobal("scrollTo", () => undefined);
  vi.stubGlobal("ResizeObserver", class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    if (method !== "GET") {
      const body = init?.body === undefined ? null : JSON.parse(String(init.body));
      calls.push({ method, url, body });
      if (body?.name === "採用中" && method === "POST") {
        return Response.json(
          { success: false, data: null, error: { code: "name_taken", message: "同じ名前の状態があります" } },
          { status: 409 },
        );
      }
      if (method === "DELETE") {
        statuses = statuses.filter((item) => !url.endsWith(item.id));
      }
      return Response.json({ success: true, data: { id: "own-2" }, error: null });
    }
    if (failing && url === "/api/statuses") {
      return Response.json(
        { success: false, data: null, error: { code: "internal", message: "つながりません" } },
        { status: 500 },
      );
    }
    const data = url === "/api/statuses" ? statuses : url.startsWith("/api/overview") ? overview() : [];
    return Response.json({ success: true, data, error: null });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("状態の編集", () => {
  it("名前とアイコンを選んで足せる。まだ使っていないアイコンが先に選ばれている", async () => {
    open(<SettingsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "検証中" }));
    await userEvent.click(screen.getByRole("button", { name: "足す" }));
    const form = within(screen.getByRole("form", { name: "状態を足す" }));
    expect(form.getByRole("button", { name: "ハート" }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.type(form.getByLabelText("名前"), "社内で使用");
    await userEvent.click(form.getByRole("button", { name: "家" }));
    await userEvent.click(form.getByRole("button", { name: "保存" }));
    await waitFor(() => expect(screen.queryByRole("form")).toBeNull());
    expect(calls).toEqual([{ method: "POST", url: "/api/statuses", body: { name: "社内で使用", icon: "home" } }]);
  });

  it("保存できないときは、理由を出して入力を残す", async () => {
    open(<SettingsPage />);
    await screen.findByRole("button", { name: "検証中" });
    await userEvent.click(screen.getByRole("button", { name: "足す" }));
    await userEvent.type(screen.getByLabelText("名前"), "採用中");
    await userEvent.click(screen.getByRole("button", { name: "保存" }));
    await screen.findByText("同じ名前の状態があります");
    expect(screen.getByLabelText<HTMLInputElement>("名前").value).toBe("採用中");
  });

  it("足した状態だけ消せて、消す前に戻る技術の件数を見せる", async () => {
    open(<SettingsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "採用中" }));
    expect(screen.queryByRole("button", { name: "この状態を消す" })).toBeNull();
    await userEvent.click(await screen.findByRole("button", { name: "検証中" }));
    await userEvent.click(screen.getByRole("button", { name: "この状態を消す" }));
    expect(screen.getByText(/技術 3 件は、未評価に戻ります/)).toBeTruthy();
    expect(calls).toEqual([]);
    await userEvent.click(screen.getByRole("button", { name: "消す" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "検証中" })).toBeNull());
    expect(calls).toEqual([{ method: "DELETE", url: "/api/statuses/own-1", body: null }]);
  });

  it("足した状態は、全体図の名前の横、絞り込み、バーに出る", async () => {
    open(<OverviewPage />, "/?status=own-1");
    expect(await screen.findByRole("button", { name: "Hono 検証中" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "検証中 1" }).getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector('[data-mark="own-1"]')).toBeTruthy();
  });

  it("状態の一覧を読めないときは、全体図で伝えて、読み込み直せる", async () => {
    failing = true;
    open(<OverviewPage />, "/");
    await screen.findByText(/状態の名前とアイコンを読み込めませんでした/);
    failing = false;
    await userEvent.click(screen.getByRole("button", { name: "状態を読み込み直す" }));
    expect(await screen.findByRole("button", { name: "Hono 検証中" })).toBeTruthy();
    expect(screen.queryByText(/読み込めませんでした/)).toBeNull();
  });
});

function open(page: React.ReactNode, path = "/settings"): void {
  render(
    <MantineProvider env="test">
      <StatusProvider>
        <MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>
      </StatusProvider>
    </MantineProvider>,
  );
}

function overview() {
  const techs = [{ id: "hono", name: "Hono", status: "own-1", stars: 0, memoCount: 0 }];
  return [
    { id: "web", name: "Web", subcategoryCount: 1, subcategories: [{ id: "server", name: "サーバー", techs }], ungrouped: [] },
  ];
}
