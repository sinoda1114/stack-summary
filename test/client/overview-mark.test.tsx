import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OverviewPage } from "../../src/client/pages/OverviewPage";
import { SettingsPage } from "../../src/client/pages/SettingsPage";
import type { TechStatus } from "../../src/shared/labels";

const UNDO = { saved: "before", before: "adopted" };

let saved: { url: string; body: unknown }[];

beforeEach(() => {
  saved = [];
  window.localStorage.clear();
  vi.stubGlobal("scrollTo", () => undefined);
  vi.stubGlobal("scrollBy", () => undefined);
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
    if (init?.method !== undefined) {
      saved.push({ url: String(input), body: JSON.parse(String(init.body)) });
      return Response.json({ success: true, data: { undo: UNDO }, error: null });
    }
    const url = String(input);
    const data = url.startsWith("/api/overview") ? overview() : url.startsWith("/api/techs/") ? { name: "Hono", aliases: [], reason: "軽いから", siteUrl: null, memos: [] } : [];
    return Response.json({ success: true, data, error: null });
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(HTMLElement.prototype, "setPointerCapture");
  Reflect.deleteProperty(document, "elementFromPoint");
});

describe("状態とスターの付け方", () => {
  it("技術を右クリックすると、スターと状態を続けて選べる。状態を選ぶと閉じる", async () => {
    await renderOverview();
    fireEvent.contextMenu(tech("Hono"), { clientX: 10, clientY: 10 });
    await userEvent.click(await screen.findByRole("menuitem", { name: "スター 4" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "様子見" }));
    expect(tech("Hono 様子見 スター 4")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(saved).toEqual([
      { url: "/api/techs/hono", body: { stars: 4 } },
      { url: "/api/techs/hono", body: { status: "watching" } },
    ]);
  });

  it("今付いている状態とスターをメニューでもう一度選ぶと、外れる", async () => {
    await renderOverview();
    fireEvent.contextMenu(tech("Astro 採用中"));
    await userEvent.click(await screen.findByRole("menuitem", { name: "スター 3" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "スター 3" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "採用中 外す" }));
    expect(tech("Astro")).toBeTruthy();
    await waitFor(() => expect(saved.map((call) => call.body)).toEqual([{ stars: 3 }, { stars: 0 }, { status: "unrated" }]));
  });

  it("「⋯」の窓でも、今の状態をもう一度押すと外れる", async () => {
    await renderOverview();
    await userEvent.click(screen.getByRole("button", { name: "Astro の評価と移動" }));
    await userEvent.click(await screen.findByRole("button", { name: "採用中", pressed: true }));
    await waitFor(() => expect(saved.map((call) => call.body)).toEqual([{ status: "unrated" }]));
  });

  it("技術のそばとメニューから、公式サイトを別のタブで開ける。URL が無い技術には出さない", async () => {
    await renderOverview();
    const link = screen.getByRole("link", { name: "Hono の公式サイト" });
    expect([link.getAttribute("href"), link.getAttribute("target")]).toEqual(["https://www.hono.dev/", "_blank"]);
    expect(screen.queryByRole("link", { name: "Astro の公式サイト" })).toBeNull();

    fireEvent.contextMenu(tech("Hono"));
    expect((await screen.findByRole("menuitem", { name: /^公式サイト/ })).getAttribute("href")).toBe("https://www.hono.dev/");
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    fireEvent.contextMenu(tech("Astro 採用中"));
    await screen.findByRole("menuitem", { name: "スター 1" });
    expect(screen.queryByRole("menuitem", { name: /^公式サイト/ })).toBeNull();
  });

  it("マウスを置いて待つと、説明と URL の見えるリンクが出る。通り過ぎただけでは出ず、離すと消える", async () => {
    await renderOverview();
    const cell = tech("Hono").parentElement as HTMLElement;
    vi.useFakeTimers();
    fireEvent.pointerEnter(cell, { pointerType: "mouse" });
    act(() => void vi.advanceTimersByTime(300));
    fireEvent.pointerLeave(cell);
    act(() => void vi.advanceTimersByTime(1000));
    expect(screen.queryByRole("button", { name: "詳しく見る" })).toBeNull();

    fireEvent.pointerEnter(cell, { pointerType: "mouse" });
    act(() => void vi.advanceTimersByTime(600));
    vi.useRealTimers();
    expect(await screen.findByText("軽いから")).toBeTruthy();
    expect(screen.getByRole("button", { name: "詳しく見る" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /公式サイト hono\.dev/ }).getAttribute("href")).toBe("https://www.hono.dev/");
    fireEvent.click(tech("Hono"));
    expect(tech("Hono スター 1")).toBeTruthy();

    fireEvent.pointerLeave(cell);
    expect(screen.queryByRole("button", { name: "詳しく見る" })).toBeNull();
  });

  it("「詳しく見る」で、メニューを開いたまま詳細を見せ、別ページは新しいタブで開く。もう一度押すと閉じる", async () => {
    await renderOverview();
    fireEvent.contextMenu(tech("Hono"));
    await userEvent.click(await screen.findByRole("menuitem", { name: "詳しく見る" }));
    const detail = await screen.findByRole("group", { name: "Hono の詳細" });
    expect(await within(detail).findByText("軽いから")).toBeTruthy();
    const page = within(detail).getByRole("menuitem", { name: "別ページで開く" });
    expect([page.getAttribute("href"), page.getAttribute("target")]).toEqual(["/techs/hono", "_blank"]);
    await userEvent.click(screen.getByRole("menuitem", { name: "詳細を閉じる" }));
    expect(screen.queryByRole("group", { name: "Hono の詳細" })).toBeNull();
    expect(screen.getByRole("menu")).toBeTruthy();
  });

  it("「⋯」の窓の「詳しく見る」も、ページを移らずに詳細を開く。別のタブで直した説明と状態は、戻ると出る", async () => {
    await renderOverview();
    await userEvent.click(screen.getByRole("button", { name: "Hono の評価と移動" }));
    await userEvent.click(await screen.findByRole("button", { name: "詳しく見る" }));
    const detail = await screen.findByRole("group", { name: "Hono の詳細" });
    expect(await within(detail).findByText("軽いから")).toBeTruthy();
    expect(tech("Hono")).toBeTruthy();

    const before = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await before(input, init);
      const text = (await response.text()).replaceAll("軽いから", "保守しやすいから");
      const body = JSON.parse(text, (_key, value) => (value?.id === "hono" ? { ...value, status: "adopted" } : value));
      return Response.json(body);
    });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await within(detail).findByText("保守しやすいから")).toBeTruthy();
    await userEvent.click(await screen.findByRole("menuitem", { name: "採用中 外す" }));
    await userEvent.click(await screen.findByRole("button", { name: "元に戻す" }));
    await waitFor(() => expect(saved.map((call) => call.body)).toEqual([{ status: "unrated" }, UNDO]));
  });

  it("前の読み込みが終わらないうちに戻ったら、後から届いた古い説明では上書きしない", async () => {
    const before = globalThis.fetch;
    const waiting: ((response: Response) => void)[] = [];
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      String(input) === "/api/techs/hono" ? new Promise<Response>((resolve) => waiting.push(resolve)) : before(input, init),
    );
    const answer = (index: number, reason: string) =>
      act(async () =>
        waiting[index]?.(Response.json({ success: true, data: { name: "Hono", aliases: [], reason, siteUrl: null, memos: [] }, error: null })),
      );
    await renderOverview();
    fireEvent.contextMenu(tech("Hono"));
    await waitFor(() => expect(waiting.length).toBe(1));
    document.dispatchEvent(new Event("visibilitychange"));
    await answer(1, "新しい説明");
    expect(await screen.findByText("新しい説明")).toBeTruthy();
    await answer(0, "古い説明");
    expect(screen.queryByText("古い説明")).toBeNull();
  });

  it("メニューの下で説明を読み、小分類を移す窓を開ける", async () => {
    await renderOverview();
    fireEvent.contextMenu(tech("Hono"));
    expect(await screen.findByText("軽いから")).toBeTruthy();
    await userEvent.click(screen.getByRole("menuitem", { name: "小分類を移す・消す" }));
    const panel = await screen.findByRole("dialog", { name: "Hono の評価と移動" });
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(within(panel).getByRole("combobox", { name: "別の小分類へ移す" })).toBeTruthy();
    expect(within(panel).queryByRole("button", { name: "採用中" })).toBeNull();
  });

  it("状態を付けた直後は、元に戻せる", async () => {
    await renderOverview();
    fireEvent.contextMenu(tech("Astro 採用中"));
    await userEvent.click(await screen.findByRole("menuitem", { name: "見送り" }));
    await screen.findByText("Astro を「見送り」にしました");
    await userEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    expect(tech("Astro 採用中")).toBeTruthy();
    await waitFor(() => expect(saved.at(-1)).toEqual({ url: "/api/edits/restore", body: UNDO }));
  });

  it("指の長押しでもメニューが開き、離してもスターは付かない。動かしたときは開かない", async () => {
    await renderOverview();
    vi.useFakeTimers();
    touch("pointerdown", tech("Hono"), 10);
    touch("pointermove", tech("Hono"), 40);
    act(() => void vi.advanceTimersByTime(600));
    expect(screen.queryByRole("menu")).toBeNull();

    touch("pointerdown", tech("Hono"), 10);
    act(() => void vi.advanceTimersByTime(600));
    touch("pointerup", tech("Hono"), 10);
    fireEvent.click(tech("Hono"));
    vi.useRealTimers();
    expect(await screen.findByRole("menu", { name: "Hono の状態とスター" })).toBeTruthy();
    expect(saved).toEqual([]);
  });

  it("長押しの後に指がずれても、遅れて contextmenu が届いても、次に押した状態が付く", async () => {
    await renderOverview();
    vi.useFakeTimers();
    touch("pointerdown", tech("Hono"), 10);
    act(() => void vi.advanceTimersByTime(600));
    vi.useRealTimers();
    touch("pointercancel", tech("Hono"), 10);
    fireEvent.contextMenu(document.querySelector(".mark-menu-back") as HTMLElement);
    const item = await screen.findByRole("menuitem", { name: "様子見" });
    touch("pointerdown", item, 10);
    touch("pointerup", item, 10);
    fireEvent.click(item);
    await waitFor(() => expect(saved.map((call) => call.body)).toEqual([{ status: "watching" }]));
  });

  it("キーボードで開いたメニューを閉じると、技術に戻る", async () => {
    await renderOverview();
    tech("Hono").focus();
    fireEvent.contextMenu(tech("Hono"));
    const first = await screen.findByRole("menuitem", { name: "スターなし" });
    first.focus();
    await userEvent.keyboard("{Escape}");
    await waitFor(() => expect(document.activeElement).toBe(tech("Hono")));
  });

  it("バーのアイコンを技術の上で放すと付く。重ねた技術に印が付き、外で放すと何もしない", async () => {
    await renderOverview();
    pick("want_to_try", tech("Hono"));
    expect(tech("Hono").dataset.drop).toBe("over");
    fireEvent.pointerUp(window);
    expect(tech("Hono 試したい").dataset.drop).toBeUndefined();

    pick("5", tech("Hono 試したい"));
    fireEvent.pointerUp(window);
    expect(tech("Hono 試したい スター 5")).toBeTruthy();

    pick("rejected", document.body);
    fireEvent.pointerUp(window);
    pick("rejected", tech("Astro 採用中"));
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(window);
    await waitFor(() => expect(saved.map((call) => call.body)).toEqual([{ status: "want_to_try" }, { stars: 5 }]));
  });

  it("運んでいる間に別の指を動かして離しても、付かない", async () => {
    await renderOverview();
    pick("5", tech("Hono"));
    document.elementFromPoint = () => tech("Astro 採用中");
    fireEvent(window, new PointerEvent("pointermove", { pointerId: 7, clientX: 50, clientY: 50 }));
    fireEvent(window, new PointerEvent("pointerup", { pointerId: 7 }));
    expect(saved).toEqual([]);
    fireEvent.pointerUp(window);
    await waitFor(() => expect(saved).toEqual([{ url: "/api/techs/hono", body: { stars: 5 } }]));
  });

  it("× でバーが丸いボタンになり、開き直しても覚えている。押すと元に戻る", async () => {
    await renderOverview();
    await userEvent.click(screen.getByRole("button", { name: "バーを小さくする" }));
    expect(bar()).toBeNull();
    cleanup();
    await renderOverview();
    expect(bar()).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "状態とスターのバーを出す" }));
    expect(bar()).toBeTruthy();
  });

  it("左端をつかむとバーが動き、画面の外には出ない。開き直しても場所を覚えている", async () => {
    vi.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(1016);
    vi.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(616);
    HTMLElement.prototype.setPointerCapture = () => undefined;
    await renderOverview();
    const grip = screen.getByTitle("つかんでバーを動かす");
    fireEvent.pointerDown(grip, { button: 0, isPrimary: true, clientX: 0, clientY: 0 });
    fireEvent.pointerMove(grip, { isPrimary: true, clientX: 258, clientY: 9999 });
    fireEvent.lostPointerCapture(grip);
    fireEvent.pointerMove(grip, { isPrimary: true, clientX: 900, clientY: 10 });
    expect(bar()?.style.transform).toBe("translate(-25%, -100%)");
    cleanup();
    await renderOverview();
    expect(bar()?.style.transform).toBe("translate(-25%, -100%)");
    expect(saved).toEqual([]);
  });

  it("設定で表示しないにすると、バーも丸いボタンも出ない", async () => {
    render(<MantineProvider env="test"><SettingsPage /></MantineProvider>);
    await userEvent.click(screen.getByRole("switch", { name: /^状態とスターのバーを表示しない/ }));
    cleanup();
    await renderOverview();
    expect(bar()).toBeNull();
    expect(screen.queryByRole("button", { name: "状態とスターのバーを出す" })).toBeNull();
  });
});

function overview() {
  const item = (id: string, name: string, status: TechStatus) => ({ id, name, status, stars: 0, memoCount: 0, siteUrl: id === "hono" ? "https://www.hono.dev/" : null });
  return [
    {
      id: "web",
      name: "Web",
      subcategoryCount: 2,
      subcategories: [
        { id: "server", name: "サーバー", techs: [item("hono", "Hono", "unrated")] },
        { id: "site", name: "サイト", techs: [item("astro", "Astro", "adopted")] },
      ],
      ungrouped: [],
    },
  ];
}

async function renderOverview(): Promise<void> {
  render(
    <MantineProvider env="test">
      <MemoryRouter initialEntries={[{ pathname: "/", key: crypto.randomUUID() }]}>
        <OverviewPage />
      </MemoryRouter>
    </MantineProvider>,
  );
  await screen.findByRole("button", { name: "Hono" });
}

function tech(name: string): HTMLElement {
  return screen.getByRole("button", { name });
}

function bar(): HTMLElement | null {
  return screen.queryByRole("group", { name: "状態とスターのバー" });
}

function touch(type: string, target: HTMLElement, clientX: number): void {
  fireEvent(target, new PointerEvent(type, { bubbles: true, pointerType: "touch", isPrimary: true, clientX, clientY: 10 }));
}

/** jsdom は配置を計算しない。どこを指しても over に当たることにする。 */
function pick(mark: string, over: HTMLElement): void {
  const item = document.querySelector(`[data-mark="${mark}"]`);
  if (item === null) {
    throw new Error(`${mark} がバーにありません`);
  }
  document.elementFromPoint = () => over;
  fireEvent.pointerDown(item, { button: 0, clientX: 300, clientY: 300 });
  fireEvent.pointerMove(window, { clientX: 100, clientY: 100 });
}
