import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OverviewPage } from "../../src/client/pages/OverviewPage";

const UNDO = { saved: "before", before: 2 };

let saved: unknown[];
let failing: boolean;
let placedTwice: boolean;

beforeEach(() => {
  saved = [];
  failing = false;
  placedTwice = false;
  window.localStorage.clear();
  vi.stubGlobal("scrollTo", () => undefined);
  vi.stubGlobal("ResizeObserver", class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  });
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: query.includes("max-width"),
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  }));
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (init?.method !== undefined) {
      saved.push(JSON.parse(String(init.body)));
      return failing
        ? Response.json({ success: false, data: null, error: { code: "X", message: "通信エラー" } }, { status: 500 })
        : Response.json({ success: true, data: { undo: UNDO }, error: null });
    }
    const data = url.startsWith("/api/overview")
      ? overview()
      : url.startsWith("/api/techs/")
        ? { name: "Hono", aliases: [], reason: "軽いから", siteUrl: null, memos: [] }
        : [];
    return Response.json({ success: true, data, error: null });
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("スマホ幅でのスターと状態の付け方", () => {
  it("長押しのまま滑らせて離すと、重ねたスターが付き、前の数へ戻せる", async () => {
    await renderOverview();
    const palette = hold("Hono スター 2");
    placeCell(palette, "スター 4", 100);
    touch(window, "pointerMove", 110, 110);
    expect(palette.textContent).toContain("スター 4");
    touch(window, "pointerUp", 110, 110);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(tech("Hono スター 4")).toBeTruthy();
    await afterRelease();
    await userEvent.click(await screen.findByRole("button", { name: "元に戻す" }));
    expect(tech("Hono スター 2")).toBeTruthy();
    await waitFor(() => expect(saved).toEqual([{ stars: 4 }, UNDO]));
  });

  it("今付いているものに重ねて離すと外れ、何も無い所で離すと変えない", async () => {
    await renderOverview();
    let palette = hold("Hono スター 2");
    placeCell(palette, "スター 2", 100);
    touch(window, "pointerMove", 110, 110);
    expect(palette.textContent).toContain("スター 2 を外す");
    touch(window, "pointerUp", 600, 600);
    expect(tech("Hono スター 2")).toBeTruthy();
    expect(saved).toEqual([]);

    palette = hold("Hono スター 2");
    placeCell(palette, "スター 2", 100);
    touch(window, "pointerMove", 110, 110);
    touch(window, "pointerUp", 110, 110);
    expect(tech("Hono")).toBeTruthy();
    await waitFor(() => expect(saved).toEqual([{ stars: 0 }]));
  });

  it("動かさずに離すとパレットが残り、スターに続けて状態を選べる", async () => {
    await renderOverview();
    const palette = hold("Hono スター 2");
    touch(window, "pointerUp", 5, 5);
    await afterRelease();
    fireEvent.click(within(palette).getByRole("button", { name: "スター 5" }));
    fireEvent.click(within(palette).getByRole("button", { name: "様子見" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(tech("Hono 様子見 スター 5")).toBeTruthy();
    await waitFor(() => expect(saved).toEqual([{ stars: 5 }, { status: "watching" }]));
  });

  it("長押しの途中で指が動いたら、開かずに画面送りにする", async () => {
    await renderOverview();
    vi.useFakeTimers();
    touch(tech("Hono スター 2"), "pointerDown", 5, 5);
    touch(tech("Hono スター 2"), "pointerMove", 5, 30);
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("開いた後に指の操作が取り消されたら、何も付けずに閉じる", async () => {
    await renderOverview();
    const palette = hold("Hono スター 2");
    placeCell(palette, "スター 4", 100);
    touch(window, "pointerMove", 110, 110);
    touch(window, "pointerCancel", 110, 110);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(tech("Hono スター 2")).toBeTruthy();
    expect(saved).toEqual([]);
  });

  it("開いた後に遅れて届く contextmenu で、開き直さない", async () => {
    await renderOverview();
    const palette = hold("Hono スター 2");
    placeCell(palette, "スター 4", 100);
    touch(window, "pointerMove", 110, 110);
    fireEvent.contextMenu(tech("Hono スター 2"), { clientX: 110, clientY: 110 });
    touch(window, "pointerUp", 110, 110);
    expect(tech("Hono スター 4")).toBeTruthy();
    await afterRelease();
  });

  it("タップすると下から開き、説明を見ながら付けられる。選んでも閉じない", async () => {
    await renderOverview();
    await userEvent.click(tech("Hono スター 2"));
    const sheet = await screen.findByRole("dialog", { name: "Hono" });
    expect(await within(sheet).findByText("軽いから")).toBeTruthy();
    expect(within(sheet).getByRole("link", { name: "詳しく見る" }).getAttribute("href")).toBe("/techs/hono");
    await userEvent.click(within(sheet).getByRole("button", { name: "採用中" }));
    expect(within(sheet).getByRole("button", { name: "採用中" }).getAttribute("aria-pressed")).toBe("true");
    await userEvent.click(within(sheet).getByRole("button", { name: "採用中" }));
    await waitFor(() => expect(saved).toEqual([{ status: "adopted" }, { status: "unrated" }]));
    await userEvent.click(within(sheet).getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("スターを 0 に直接戻せる。はじめから 0 なら保存しない", async () => {
    await renderOverview();
    let palette = hold("Hono スター 2");
    placeCell(palette, "スター 0", 100);
    touch(window, "pointerMove", 110, 110);
    touch(window, "pointerUp", 110, 110);
    expect(tech("Hono")).toBeTruthy();
    await afterRelease();

    palette = hold("Bun");
    placeCell(palette, "スター 0", 100);
    touch(window, "pointerMove", 110, 110);
    expect(palette.textContent).not.toContain("外す");
    touch(window, "pointerUp", 110, 110);
    await afterRelease();
    expect(saved).toEqual([{ stars: 0 }]);
  });

  it("滑らせて離すと、待たずにスターの多い順へ並べ直す", async () => {
    await renderOverview();
    expect(order()).toEqual(["hono", "bun"]);
    const palette = hold("Bun");
    placeCell(palette, "スター 5", 100);
    touch(window, "pointerMove", 110, 110);
    touch(window, "pointerUp", 110, 110);
    expect(order()).toEqual(["bun", "hono"]);
    await afterRelease();
  });

  it("タップで選んでいる間は並べ直さず、閉じるとすぐ並べ直す", async () => {
    await renderOverview();
    const palette = hold("Bun");
    touch(window, "pointerUp", 5, 5);
    await afterRelease();
    fireEvent.click(within(palette).getByRole("button", { name: "スター 5" }));
    expect(order()).toEqual(["hono", "bun"]);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(order()).toEqual(["bun", "hono"]), { timeout: 500 });
  });

  it("浮いたバーは出さない", async () => {
    await renderOverview();
    expect(screen.queryByRole("group", { name: "状態とスターのバー" })).toBeNull();
    expect(screen.queryByRole("button", { name: "状態とスターのバーを出す" })).toBeNull();
  });

  it("別の小分類にも並ぶ技術は、押したほうだけを選んでいる形にする", async () => {
    placedTwice = true;
    await renderOverview();
    const second = screen.getAllByRole("button", { name: "Bun" })[1];
    if (second === undefined) {
      throw new Error("2 つ目の Bun が無い");
    }
    vi.useFakeTimers();
    touch(second, "pointerDown", 5, 5);
    act(() => vi.advanceTimersByTime(400));
    vi.useRealTimers();
    expect([...document.querySelectorAll("[data-held]")]).toEqual([second]);
    touch(window, "pointerUp", 5, 5);
    await afterRelease();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("状態で絞り込んでいても、下から開いた窓で付けている間は消さず、閉じると消す", async () => {
    await renderOverview("/?status=unrated");
    await userEvent.click(tech("Hono スター 2"));
    const sheet = await screen.findByRole("dialog", { name: "Hono" });
    await userEvent.click(within(sheet).getByRole("button", { name: "試したい" }));
    expect(within(sheet).getByRole("button", { name: "試したい" }).getAttribute("aria-pressed")).toBe("true");
    expect(document.querySelector('[data-tech="hono"]')).not.toBeNull();
    await userEvent.click(within(sheet).getByRole("button", { name: "閉じる" }));
    await waitFor(() => expect(document.querySelector('[data-tech="hono"]')).toBeNull());
    expect(tech("Bun")).toBeTruthy();
  });

  it("下から開いた窓の中でも、保存の失敗が分かる", async () => {
    await renderOverview();
    failing = true;
    await userEvent.click(tech("Bun"));
    const sheet = await screen.findByRole("dialog", { name: "Bun" });
    await userEvent.click(within(sheet).getByRole("button", { name: "スター 3" }));
    expect((await within(sheet).findByRole("alert")).textContent).toContain("通信エラー");
  });

  it("長押しで付けて保存できなければ知らせる", async () => {
    await renderOverview();
    failing = true;
    const palette = hold("Bun");
    placeCell(palette, "スター 3", 100);
    touch(window, "pointerMove", 110, 110);
    touch(window, "pointerUp", 110, 110);
    expect((await screen.findByRole("alert")).textContent).toContain("保存できませんでした。通信エラー");
  });

  it("分類の編集と「⋯」は出さない", async () => {
    await renderOverview();
    expect(screen.queryByRole("button", { name: /編集|小分類を追加|評価と移動/ })).toBeNull();
  });
});

function hold(name: string): HTMLElement {
  vi.useFakeTimers();
  touch(tech(name), "pointerDown", 5, 5);
  act(() => vi.advanceTimersByTime(400));
  vi.useRealTimers();
  return screen.getByRole("dialog");
}

/** 指を離した直後の click は、技術を押したことにしないため無視される。 */
async function afterRelease(): Promise<void> {
  await act(() => new Promise((resolve) => setTimeout(resolve, 120)));
}

/** 大きさの無い jsdom で、マス 1 つだけを指の下に置く。 */
function placeCell(palette: HTMLElement, name: string, at: number): void {
  for (const cell of within(palette).getAllByRole("button")) {
    const start = cell.getAttribute("aria-label") === name ? at : -1000;
    cell.getBoundingClientRect = () => new DOMRect(start, start, 40, 40);
  }
}

function touch(target: Element | Window, type: "pointerDown" | "pointerMove" | "pointerUp" | "pointerCancel", x: number, y: number): void {
  fireEvent[type](target, { pointerId: 1, pointerType: "touch", isPrimary: true, button: 0, clientX: x, clientY: y });
}

function tech(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

function order(): (string | undefined)[] {
  return [...document.querySelectorAll<HTMLElement>("[data-tech]")].map((item) => item.dataset.tech);
}

async function renderOverview(at = "/"): Promise<void> {
  render(
    <MantineProvider>
      <MemoryRouter initialEntries={[at]}>
        <OverviewPage />
      </MemoryRouter>
    </MantineProvider>,
  );
  await screen.findByRole("button", { name: "Hono スター 2" });
}

function overview() {
  const tech = (id: string, name: string, stars: number) => ({ id, name, status: "unrated", stars, memoCount: 1, siteUrl: null });
  return [
    {
      id: "backend",
      name: "バックエンド",
      subcategoryCount: 1,
      ungrouped: [],
      subcategories: [
        { id: "framework", name: "フレームワーク", techs: [tech("hono", "Hono", 2), tech("bun", "Bun", 0)] },
        ...(placedTwice ? [{ id: "runtime", name: "実行環境", techs: [tech("bun", "Bun", 0)] }] : []),
      ],
    },
  ];
}
