import { MantineProvider } from "@mantine/core";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { STAR_ORDER_PAUSE_MS } from "../../src/client/hooks/useStarOrder";
import { OverviewPage } from "../../src/client/pages/OverviewPage";
import type { OverviewCategory, OverviewTech } from "../../src/client/shelf";

type Call = { method: string; url: string; body: unknown };

let calls: Call[];
let refuse: { code: string; message: string } | null;
let offline: boolean;
/** サーバーが返す控え。before は、書く直前に保存されていた値。 */
let undo: { saved: string; before?: unknown };
let shown: OverviewCategory[];
/** 保存を止めておくときに、止めた保存を順に再開する関数をためる。 */
let held: (() => void)[] | null;

beforeEach(() => {
  calls = [];
  refuse = null;
  offline = false;
  undo = { saved: "before" };
  shown = overview();
  held = null;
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
    const url = String(input);
    const method = init?.method ?? "GET";
    if (method === "GET") {
      if (offline) {
        throw new TypeError("offline");
      }
      const data = url.startsWith("/api/overview") ? shown : url === "/api/subcategories" ? choices() : url === "/api/tags" ? [] : { reason: "軽い", siteUrl: null, memos: [] };
      return Response.json({ success: true, data, error: null });
    }
    calls.push({ method, url, body: init?.body === undefined ? null : JSON.parse(String(init.body)) });
    if (held !== null) {
      const waiting = held;
      await new Promise<void>((resume) => waiting.push(resume));
    }
    return refuse === null
      ? Response.json({ success: true, data: { id: "made", undo }, error: null })
      : Response.json({ success: false, data: null, error: refuse }, { status: 409 });
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "elementFromPoint");
});

describe("全体図の上での編集", () => {
  it("技術をつかんで別の小分類へ動かすと、すぐにそこへ移る。評価の窓は開かず、スターも付かない。元に戻すと、前の行を送り返す", async () => {
    await renderPage();
    drag(tech("lang", "Rust"), tech("cms", "WordPress"));
    expect(names("lang")).toEqual(["Bash", "Bend"]);
    expect(names("cms")).toEqual(["WordPress", "Rust"]);
    expect(screen.queryByRole("link", { name: "詳しく見る" })).toBeNull();
    await screen.findByText("Rust を「CMS」へ移しました");
    expect(calls).toEqual([{ method: "POST", url: "/api/techs/rust/place", body: { fromId: "lang", toId: "cms" } }]);

    await userEvent.click(await screen.findByRole("button", { name: "元に戻す" }));
    expect(await screen.findByText("元に戻しました")).toBeTruthy();
    expect(calls.at(-1)).toEqual({ method: "POST", url: "/api/arrangement/restore", body: undo });
    await waitFor(() => expect(names("lang")).toEqual(["Bash", "Bend", "Rust"]));
  });

  it("同じ小分類の中で放したときと Esc を押したときは、何も保存しない", async () => {
    await renderPage();
    drag(tech("lang", "Bend"), tech("lang", "Bash"));
    const held = tech("lang", "Bend");
    stubPoint(tech("cms", "WordPress"));
    fireEvent.pointerDown(held, { button: 0, clientX: 300, clientY: 300 });
    fireEvent.pointerMove(window, { clientX: 1, clientY: 5 });
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(window);
    expect(names("lang")).toEqual(["Bash", "Bend", "Rust"]);
    expect(calls).toEqual([]);
  });

  it("保存できなければ理由を出し、読み込み直した内容に戻す", async () => {
    await renderPage();
    refuse = { code: "not_found", message: "分類か技術が見つかりません" };
    drag(tech("lang", "Bend"), tech("cms", "WordPress"));
    expect((await screen.findByRole("alert")).textContent).toContain("保存できませんでした。分類か技術が見つかりません");
    expect(screen.queryByRole("button", { name: "元に戻す" })).toBeNull();
    await waitFor(() => expect(names("lang")).toEqual(["Bash", "Bend", "Rust"]));
  });

  it("続けて 2 つ動かしたら、後の操作だけを元に戻せる", async () => {
    await renderPage();
    held = [];
    drag(tech("lang", "Bend"), tech("cms", "WordPress"));
    drag(tech("lang", "Rust"), tech("cms", "WordPress"));
    await waitFor(() => expect(held).toHaveLength(1));
    held[0]?.();
    await waitFor(() => expect(held).toHaveLength(2));
    expect(screen.queryByRole("button", { name: "元に戻す" })).toBeNull();
    expect(names("cms")).toEqual(["WordPress", "Bend", "Rust"]);
    held[1]?.();
    expect(await screen.findByText("Rust を「CMS」へ移しました")).toBeTruthy();
  });

  it("読み込み直しを待つ間に動かしたものも、保存した後の内容で出す", async () => {
    await renderPage();
    held = [];
    await userEvent.click(screen.getByRole("button", { name: "基礎 の空の小分類 1 個を出す" }));
    await choose("検証 を編集", "消す");
    drag(tech("lang", "Bend"), tech("cms", "WordPress"));
    await waitFor(() => expect(held).toHaveLength(1));
    held[0]?.();
    await waitFor(() => expect(held).toHaveLength(2));
    drag(tech("lang", "Rust"), tech("cms", "WordPress"));
    held[1]?.();
    await waitFor(() => expect(held).toHaveLength(3));
    shown = overview().map((category) => ({
      ...category,
      subcategories: category.subcategories.map((item) => ({ ...item, techs: [...item.techs].reverse() })),
    }));
    held[2]?.();
    await waitFor(() => expect(names("lang")).toEqual(["Rust", "Bend", "Bash"]));
  });

  it("タブに戻って読み直している間にスターを付けたら、遅れて届いた前の内容では消さず、保存の後に読み直す", async () => {
    await renderPage();
    const serve = globalThis.fetch;
    const late: (() => void)[] = [];
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const response = await serve(input, init);
      if (String(input).startsWith("/api/overview") && late.length === 0) {
        await new Promise<void>((resume) => late.push(resume));
      }
      return response;
    });
    await returnToTab();
    await waitFor(() => expect(late).toHaveLength(1));
    await userEvent.click(tech("lang", "Bash"));
    showSavedStar();
    late[0]?.();
    expect(await screen.findByRole("button", { name: "Zig" })).toBeTruthy();
    expect(tech("lang", "Bash スター 1")).toBeTruthy();
  });

  it("保存を待つ間にタブへ戻っても、保存が終わってから読み直す", async () => {
    await renderPage();
    held = [];
    await userEvent.click(tech("lang", "Bash"));
    await waitFor(() => expect(held).toHaveLength(1));
    await returnToTab();
    showSavedStar();
    held[0]?.();
    expect(await screen.findByRole("button", { name: "Zig" })).toBeTruthy();
    expect(tech("lang", "Bash スター 1")).toBeTruthy();
  });

  it("元に戻せなかったときは、もう一度戻せる", async () => {
    await renderPage();
    drag(tech("lang", "Bend"), tech("cms", "WordPress"));
    await screen.findByText("Bend を「CMS」へ移しました");
    refuse = { code: "failed", message: "通信に失敗しました" };
    await userEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    expect((await screen.findByRole("alert")).textContent).toContain("元に戻せませんでした");
    refuse = null;
    await userEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    expect(await screen.findByText("元に戻しました")).toBeTruthy();
  });

  it("別の画面で変わっていて戻せなければ、理由と今の内容を出し、「元に戻す」は残さない", async () => {
    await renderPage();
    await openPanel("lang", "Bash");
    await userEvent.click(await screen.findByRole("button", { name: "採用中" }));
    await screen.findByText("Bash を「採用中」にしました");
    shown[0]?.subcategories[0]?.techs.splice(0, 1, { ...item("Bash"), status: "rejected" });
    refuse = { code: "changed", message: "別の画面か取り込みで、後から変わっています" };
    await userEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    expect((await screen.findByRole("alert")).textContent).toContain("元に戻せませんでした。別の画面か取り込みで、後から変わっています");
    expect(screen.queryByRole("button", { name: "元に戻す" })).toBeNull();
    await waitFor(() => expect(tech("lang", "Bash 見送り")).toBeTruthy());
  });

  it("絞り込みを外しても、全部を読み込み直せるまでは動かせない", async () => {
    await renderPage("?q=b");
    offline = true;
    await userEvent.clear(screen.getByLabelText("探す"));
    await screen.findByText(/前に読み込んだ内容を表示しています/);
    drag(tech("lang", "Bend"), tech("cms", "WordPress"));
    expect(calls).toEqual([]);
    expect(screen.queryByRole("button", { name: /を編集/ })).toBeNull();

    offline = false;
    await userEvent.click(screen.getByRole("button", { name: "もう一度読み込む" }));
    expect(await screen.findByRole("button", { name: "言語 を編集" })).toBeTruthy();
  });

  it("2 つの小分類にある技術を、もう片方の小分類へ動かすと、1 つにまとまる", async () => {
    shown[0]?.subcategories[1]?.techs.push({ id: "bash", name: "Bash", status: "unrated", memoCount: 0, stars: 0, siteUrl: null });
    await renderPage();
    drag(tech("lang", "Bash"), tech("runtime", "Bash"));
    expect(names("runtime")).toEqual(["Bun", "Bash"]);
    expect(names("lang")).toEqual(["Bend", "Rust"]);
    await waitFor(() => expect(calls).toHaveLength(1));
  });

  it("名前を出さない、1 つだけの小分類も、名前を変えられる", async () => {
    shown = shown.slice(0, 1).map((category) => ({
      ...category,
      subcategoryCount: 1,
      ungrouped: [],
      subcategories: category.subcategories.slice(0, 1),
    }));
    await renderPage();
    expect(screen.queryByRole("link", { name: "言語" })).toBeNull();
    await choose("言語 を編集", "名前を変える");
    await retype("書く言葉");
    await waitFor(() => expect(calls).toEqual([{ method: "PATCH", url: "/api/subcategories/lang", body: { name: "書く言葉" } }]));
  });

  it("技術ごと消すときは、残るメモの数を見せてから消し、元に戻せる", async () => {
    await renderPage();
    await openPanel("lang", "Bash");
    await userEvent.click(await screen.findByRole("button", { name: "技術ごと消す" }));
    expect(calls).toEqual([]);
    const confirm = within(screen.getByRole("group", { name: "Bash を消す" }));
    await userEvent.click(confirm.getByRole("button", { name: "消す" }));
    expect(names("lang")).toEqual(["Bend", "Rust"]);
    await screen.findByText("Bash を消しました");
    await userEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    await waitFor(() =>
      expect(calls).toEqual([
        { method: "DELETE", url: "/api/techs/bash", body: null },
        { method: "POST", url: "/api/techs/restore", body: undo },
      ]),
    );
  });

  it("言葉で絞って 1 つの小分類しか見えていなくても、その小分類から外すだけにできる", async () => {
    await renderPage("?q=b");
    await openPanel("runtime", "Bun");
    await userEvent.click(await screen.findByRole("button", { name: /から外す/ }));
    await waitFor(() =>
      expect(calls).toEqual([{ method: "DELETE", url: "/api/techs/bun/subcategories/runtime", body: null }]),
    );
  });

  it("技術を押した窓から、別の小分類を探して移せる。絞り込み中もできる", async () => {
    await renderPage("?status=unrated");
    expect(screen.queryByRole("button", { name: /を編集/ })).toBeNull();
    await openPanel("lang", "Bash");
    const field = await screen.findByRole("combobox", { name: "別の小分類へ移す" });
    await waitFor(() => expect(field).toHaveProperty("disabled", false));
    await userEvent.type(field, "CMS");
    await userEvent.click(await screen.findByRole("option", { name: "CMS" }));
    expect(await screen.findByText("Bash を「CMS」へ移しました")).toBeTruthy();
    expect(calls).toEqual([{ method: "POST", url: "/api/techs/bash/place", body: { fromId: "lang", toId: "cms" } }]);
  });

  it("技術を押した窓から、別の小分類にも並べられる", async () => {
    await renderPage();
    await openPanel("lang", "Bash");
    const field = await screen.findByRole("combobox", { name: "別の小分類にも並べる" });
    await waitFor(() => expect(field).toHaveProperty("disabled", false));
    await userEvent.type(field, "CMS");
    await userEvent.click(await screen.findByRole("option", { name: "CMS" }));
    expect(await screen.findByText("Bash を「CMS」にも並べました")).toBeTruthy();
    expect(calls).toEqual([{ method: "POST", url: "/api/techs/bash/place", body: { fromId: null, toId: "cms" } }]);
  });

  it("押すたびにスターが 1 つ増えて色が濃くなり、同じ技術はどの小分類でもそろう", async () => {
    shown[0]?.subcategories[1]?.techs.push({ ...item("Bash") });
    await renderPage();
    await userEvent.click(tech("lang", "Bash"));
    await userEvent.click(tech("lang", "Bash スター 1"));
    expect(tech("runtime", "Bash スター 2").style.background).not.toBe("");
    expect(tech("lang", "Bend").style.background).toBe("");
    await waitFor(() => expect(calls.at(-1)).toEqual({ method: "PATCH", url: "/api/techs/bash", body: { stars: 2 } }));
  });

  it("5 の次は 0 に戻り、元に戻すと 5 になる", async () => {
    shown[0]?.subcategories[0]?.techs.splice(1, 1, { ...item("Bend"), stars: 5 });
    undo.before = 5;
    await renderPage();
    await userEvent.click(tech("lang", "Bend スター 5"));
    expect(tech("lang", "Bend")).toBeTruthy();
    await screen.findByText("Bend のスターを 0 に戻しました");
    await userEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    await screen.findByText("元に戻しました");
    expect(tech("lang", "Bend スター 5")).toBeTruthy();
    expect(calls).toEqual([
      { method: "PATCH", url: "/api/techs/bend", body: { stars: 0 } },
      { method: "POST", url: "/api/edits/restore", body: undo },
    ]);
  });

  it("保存を待つ間に続けて押して 0 に戻っても、直前に見えていた 5 に戻せる", async () => {
    shown[0]?.subcategories[0]?.techs.splice(1, 1, { ...item("Bend"), stars: 3 });
    undo.before = 5;
    await renderPage();
    held = [];
    await userEvent.click(tech("lang", "Bend スター 3"));
    await waitFor(() => expect(held).toHaveLength(1));
    await userEvent.click(tech("lang", "Bend スター 4"));
    await userEvent.click(tech("lang", "Bend スター 5"));
    const waiting = held;
    held = null;
    waiting[0]?.();
    await screen.findByText("Bend のスターを 0 に戻しました");
    held = [];
    await userEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    expect(tech("lang", "Bend スター 5")).toBeTruthy();
    await waitFor(() => expect(calls.map((call) => call.body)).toEqual([{ stars: 4 }, { stars: 5 }, { stars: 0 }, undo]));
  });

  it("元に戻した直後に、読み込み直しを待たずに押しても、サーバーが戻した数から数える", async () => {
    shown[0]?.subcategories[0]?.techs.splice(1, 1, { ...item("Bend"), stars: 4 });
    undo.before = 2;
    await renderPage();
    await openPanel("lang", "Bend");
    await userEvent.click(await screen.findByRole("button", { name: "スター 4" }));
    await screen.findByText("Bend のスターを 0 に戻しました");
    held = [];
    await userEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    await userEvent.click(tech("lang", "Bend スター 2"));
    const waiting = held;
    held = null;
    waiting[0]?.();
    await waitFor(() => expect(calls.map((call) => call.body)).toEqual([{ stars: 0 }, undo, { stars: 3 }]));
  });

  it("0 に戻した後にスターを付け直したら、「元に戻す」を取り下げる", async () => {
    shown[0]?.subcategories[0]?.techs.splice(1, 1, { ...item("Bend"), stars: 5 });
    await renderPage();
    await userEvent.click(tech("lang", "Bend スター 5"));
    await screen.findByRole("button", { name: "元に戻す" });
    await userEvent.click(tech("lang", "Bend"));
    expect(screen.queryByRole("button", { name: "元に戻す" })).toBeNull();
  });

  it("技術を消した保存を待つ間に別の技術へスターを付けても、消した技術を戻せる", async () => {
    await renderPage();
    held = [];
    await openPanel("lang", "Bash");
    await userEvent.click(await screen.findByRole("button", { name: "技術ごと消す" }));
    await userEvent.click(within(screen.getByRole("group", { name: "Bash を消す" })).getByRole("button", { name: "消す" }));
    await userEvent.click(tech("lang", "Bend"));
    const waiting = held;
    held = null;
    waiting[0]?.();
    await waitFor(() => expect(calls).toHaveLength(2));
    await screen.findByText("Bash を消しました");
    expect(screen.getByRole("button", { name: "元に戻す" })).toBeTruthy();
  });

  it("動かすのを Esc でやめ、同じ技術の上で放しても、スターは付かない", async () => {
    await renderPage();
    const held = tech("lang", "Bend");
    stubPoint(tech("cms", "WordPress"));
    fireEvent.pointerDown(held, { button: 0, clientX: 300, clientY: 300 });
    fireEvent.pointerMove(window, { clientX: 1, clientY: 5 });
    fireEvent.keyDown(window, { key: "Escape" });
    fireEvent.pointerUp(window);
    fireEvent.click(held);
    expect(tech("lang", "Bend")).toBeTruthy();
    expect(calls).toEqual([]);
  });

  it("スターの多い順に並べ、同じ数の中では受け取った順を保つ", async () => {
    shown[0]?.subcategories[0]?.techs.splice(1, 2, { ...item("Bend"), stars: 3 }, { ...item("Rust"), stars: 3 });
    await renderPage();
    expect(names("lang")).toEqual(["Bend", "Rust", "Bash"]);
  });

  it("マウスでは、続けて押している間は動かさず、行から離れると並べ直す", async () => {
    await renderPage();
    const user = userEvent.setup();
    await user.click(tech("lang", "Rust"));
    await user.click(tech("lang", "Rust スター 1"));
    expect(names("lang")).toEqual(["Bash", "Bend", "Rust"]);
    await user.hover(tech("cms", "WordPress"));
    expect(names("lang")).toEqual(["Rust", "Bash", "Bend"]);
  });

  it("キーボードでは、最後に押してから少し待って並べ直す。位置は失わない", async () => {
    await renderPage();
    tech("lang", "Rust").focus();
    await userEvent.keyboard("{Enter}");
    expect(names("lang")).toEqual(["Bash", "Bend", "Rust"]);
    await waitFor(() => expect(names("lang")).toEqual(["Rust", "Bash", "Bend"]), { timeout: STAR_ORDER_PAUSE_MS + 1000 });
    expect(document.activeElement).toBe(tech("lang", "Rust スター 1"));
  });

  it("「⋯」の窓でスターの数を直接選べる。並べ直すのは、窓を閉じてから", async () => {
    await renderPage();
    const user = userEvent.setup();
    await user.click(within(row("lang")).getByRole("button", { name: "Bend の評価と移動" }));
    await user.click(await screen.findByRole("button", { name: "スター 4" }));
    await waitFor(() => expect(calls.map((call) => call.body)).toEqual([{ stars: 4 }]));
    await user.hover(tech("cms", "WordPress"));
    expect(names("lang")).toEqual(["Bash", "Bend", "Rust"]);
    await user.unhover(tech("cms", "WordPress"));
    await user.keyboard("{Escape}");
    await waitFor(() => expect(names("lang")).toEqual(["Bend", "Bash", "Rust"]), { timeout: STAR_ORDER_PAUSE_MS + 1000 });
  });

  it("「⋯」の窓を開いたまま別の技術を押しても、押した技術にスターが付く", async () => {
    await renderPage();
    await openPanel("lang", "Rust");
    await userEvent.click(await screen.findByRole("button", { name: "スター 5" }));
    const bash = tech("lang", "Bash");
    fireEvent.touchStart(bash);
    expect(names("lang")).toEqual(["Bash", "Bend", "Rust"]);
    fireEvent.click(bash);
    await waitFor(() =>
      expect(calls.map(({ url, body }) => ({ url, body }))).toEqual([
        { url: "/api/techs/rust", body: { stars: 5 } },
        { url: "/api/techs/bash", body: { stars: 1 } },
      ]),
    );
  });

  it("窓を開いたまま絞り込みで技術が消えても、その後の並べ直しは止まらない", async () => {
    await renderPage();
    await openPanel("lang", "Rust");
    await screen.findByRole("button", { name: "スター 5" });
    const all = shown;
    shown = overview().map((category) => ({
      ...category,
      subcategories: category.subcategories.map((sub) => ({ ...sub, techs: sub.techs.filter((item) => item.id === "bash") })),
    }));
    fireEvent.change(screen.getByLabelText("探す"), { target: { value: "bash" } });
    await waitFor(() => expect(names("lang")).toEqual(["Bash"]));
    shown = all;
    fireEvent.change(screen.getByLabelText("探す"), { target: { value: "" } });
    await waitFor(() => expect(names("lang")).toEqual(["Bash", "Bend", "Rust"]));
    fireEvent.click(tech("lang", "Rust"));
    await waitFor(() => expect(names("lang")).toEqual(["Rust", "Bash", "Bend"]), { timeout: STAR_ORDER_PAUSE_MS + 1000 });
  });

  it("並べ直して「ほか」の中へ下がったら、キーボードの位置を「ほか」へ移す", async () => {
    shown[0]?.subcategories[0]?.techs.splice(0, 3, { ...item("Bash"), stars: 5 }, ...["Bend", "Rust", "Go", "Zig", "Lua"].map(item));
    await renderPage("", "Bash スター 5");
    tech("lang", "Bash スター 5").focus();
    await userEvent.keyboard("{Enter}");
    // 同じ数の中では受け取った順なので、後ろの 5 件にスターを付けて Bash を下げる。
    for (const name of ["Bend", "Rust", "Go", "Zig"]) {
      fireEvent.click(tech("lang", name));
    }
    fireEvent.click(tech("lang", "Lua"));
    fireEvent.click(within(row("lang")).getByRole("button", { name: /閉じる/ }));
    tech("lang", "Bash").focus();
    await waitFor(() => expect(names("lang")).not.toContain("Bash"), { timeout: STAR_ORDER_PAUSE_MS + 1000 });
    expect(document.activeElement).toBe(within(row("lang")).getByRole("button", { name: /ほか/ }));
  });

  it("スターを保存できなければ理由を出し、元の数に戻す", async () => {
    await renderPage();
    refuse = { code: "not_found", message: "技術が見つかりません" };
    await userEvent.click(tech("lang", "Bash"));
    expect((await screen.findByRole("alert")).textContent).toContain("保存できませんでした。技術が見つかりません");
    await waitFor(() => expect(tech("lang", "Bash")).toBeTruthy());
  });

  it("小分類の名前をその場で変え、元に戻せる。同じ名前があれば知らせる", async () => {
    await renderPage();
    await choose("言語 を編集", "名前を変える");
    await retype("プログラミング言語");
    expect(await screen.findByRole("link", { name: "プログラミング言語" })).toBeTruthy();
    await userEvent.click(await screen.findByRole("button", { name: "元に戻す" }));
    await screen.findByText("元に戻しました");
    expect(calls).toEqual([
      { method: "PATCH", url: "/api/subcategories/lang", body: { name: "プログラミング言語" } },
      { method: "POST", url: "/api/edits/restore", body: undo },
    ]);

    refuse = { code: "name_taken", message: "その大分類には、同じ名前の小分類があります" };
    await choose("言語 を編集", "名前を変える");
    await retype("実行環境");
    expect((await screen.findByRole("alert")).textContent).toContain("同じ名前の小分類があります");
  });

  it("小分類を下へ動かし、追加して元に戻せる。空の小分類は「空の小分類」で出す", async () => {
    await renderPage();
    expect(screen.queryByRole("link", { name: "検証" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "基礎 の空の小分類 1 個を出す" }));
    expect(screen.getByRole("link", { name: "検証" })).toBeTruthy();

    await choose("言語 を編集", "下へ");
    await screen.findByText("「言語」の順番を変えました");
    await userEvent.click(screen.getByRole("button", { name: "基礎 に小分類を追加" }));
    await userEvent.type(screen.getByRole("textbox", { name: "新しい小分類の名前" }), "日付{Enter}");
    await screen.findByText("「日付」を追加しました");
    await userEvent.click(screen.getByRole("button", { name: "元に戻す" }));
    await screen.findByText("元に戻しました");
    expect(calls).toEqual([
      { method: "POST", url: "/api/subcategories/lang/place", body: { categoryId: "base", order: ["runtime", "lang", "empty"] } },
      { method: "POST", url: "/api/subcategories", body: { categoryId: "base", name: "日付" } },
      { method: "POST", url: "/api/edits/restore", body: undo },
    ]);
  });

  it("技術の入った小分類は、置き場所を確かめてから消す。空ならすぐ消す", async () => {
    await renderPage();
    await choose("言語 を編集", "消す");
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("中の技術 3 件（Bash、Bend、Rust）とメモは消えません");
    expect(calls).toEqual([]);
    await userEvent.click(within(dialog).getByRole("button", { name: "消す" }));
    await screen.findByText("「言語」を消しました");

    await userEvent.click(screen.getByRole("button", { name: "基礎 の空の小分類 1 個を出す" }));
    await choose("検証 を編集", "消す");
    await screen.findByText("「検証」を消しました");
    expect(calls.map(({ method, url }) => `${method} ${url}`)).toEqual([
      "DELETE /api/subcategories/lang",
      "DELETE /api/subcategories/empty",
    ]);
  });
});

function item(name: string): OverviewTech {
  return { id: name.toLowerCase(), name, status: "unrated", memoCount: 0, stars: 0, siteUrl: null };
}

function overview(): OverviewCategory[] {
  return [
    {
      id: "base",
      name: "基礎",
      subcategoryCount: 3,
      subcategories: [
        { id: "lang", name: "言語", techs: ["Bash", "Bend", "Rust"].map(item) },
        { id: "runtime", name: "実行環境", techs: [item("Bun")] },
        { id: "empty", name: "検証", techs: [] },
      ],
      ungrouped: [],
    },
    {
      id: "api",
      name: "外部",
      subcategoryCount: 2,
      subcategories: [
        { id: "cms", name: "CMS", techs: [item("WordPress")] },
        { id: "pay", name: "決済", techs: [item("Stripe")] },
      ],
      ungrouped: [],
    },
  ];
}

/** Bash のスターを保存した後の、サーバーの内容。読み直したことが分かるよう、技術を 1 つ増やす。 */
function showSavedStar(): void {
  shown = overview();
  shown[0]?.subcategories[0]?.techs.splice(0, 1, { ...item("Bash"), stars: 1 }, item("Zig"));
}

async function returnToTab(): Promise<void> {
  await act(async () => void document.dispatchEvent(new Event("visibilitychange")));
}

function choices() {
  return overview().flatMap((category) =>
    category.subcategories.map(({ id, name }) => ({ id, name, categoryId: category.id, categoryName: category.name })),
  );
}

async function renderPage(search = "", first = "Bash"): Promise<void> {
  // 開いた行は履歴の key ごとに覚えるので、テストごとに変える。
  const entry = { pathname: "/", search, key: crypto.randomUUID() };
  render(
    <MantineProvider env="test">
      <MemoryRouter initialEntries={[entry]}>
        <OverviewPage />
      </MemoryRouter>
    </MantineProvider>,
  );
  await screen.findAllByRole("button", { name: first });
}

async function choose(menu: string, item: string): Promise<void> {
  await userEvent.click(screen.getByRole("button", { name: menu }));
  await userEvent.click(await screen.findByRole("menuitem", { name: item }));
}

async function retype(name: string): Promise<void> {
  const field = screen.getByRole("textbox", { name: "小分類の名前" });
  await userEvent.clear(field);
  await userEvent.type(field, `${name}{Enter}`);
}

function row(id: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(`[data-row="${id}"]`);
  if (found === null) {
    throw new Error(`${id} の行がありません`);
  }
  return found;
}

function names(rowId: string): (string | null)[] {
  return [...row(rowId).querySelectorAll("[data-tech]")].map((item) => item.firstElementChild?.textContent ?? null);
}

function tech(rowId: string, name: string): HTMLElement {
  return within(row(rowId)).getByRole("button", { name });
}

async function openPanel(rowId: string, name: string): Promise<void> {
  await userEvent.click(within(row(rowId)).getByRole("button", { name: `${name} の評価と移動` }));
}

/** jsdom は配置を計算しない。どこを指しても target に当たることにする。 */
function stubPoint(target: HTMLElement): void {
  document.elementFromPoint = () => target;
}

function drag(held: HTMLElement, target: HTMLElement): void {
  stubPoint(target);
  fireEvent.pointerDown(held, { button: 0, clientX: 900, clientY: 300 });
  fireEvent.pointerMove(window, { clientX: 10, clientY: 20 });
  fireEvent.pointerUp(window);
  fireEvent.click(held);
}
