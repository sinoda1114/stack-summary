import { MantineProvider } from "@mantine/core";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Link, MemoryRouter, useLocation } from "react-router";
import { RelationsPage } from "../../src/client/pages/RelationsPage";
import type { RelationCanvasProps } from "../../src/client/relation-graph";
import type { RelationGraph } from "../../src/shared/relations";

// 図は canvas と WebGL で描くので jsdom では動かない。渡す値だけを確かめる。
const drawn = vi.hoisted(() => ({ fail3D: false }));
vi.mock("../../src/client/components/RelationGraph2D", () => ({
  default: (props: RelationCanvasProps) => <Drawn view="2d" {...props} />,
}));
vi.mock("../../src/client/components/RelationGraph3D", () => ({
  default: (props: RelationCanvasProps) => {
    if (drawn.fail3D) {
      throw new Error("WebGL がありません");
    }
    return <Drawn view="3d" {...props} />;
  },
}));

function Drawn(props: RelationCanvasProps & { view: string }) {
  const active = props.data.nodes.filter(props.isActive).map((node) => node.name);
  return (
    <button type="button" data-testid={props.view} onClick={() => props.onSelect("workers")}>
      {active.join(",")}
    </button>
  );
}

const backend = { id: "backend", name: "バックエンド" };
const server = { id: "backend.web", name: "API フレームワーク" };
const graph: RelationGraph = {
  nodes: [
    { id: "workers", name: "Cloudflare Workers", status: "adopted", stars: 5, category: { id: "infra", name: "インフラ" }, subcategories: [{ id: "infra.edge", name: "サーバーレス" }], tags: ["OSS"] },
    { id: "hono", name: "Hono", status: "adopted", stars: 3, category: backend, subcategories: [server], tags: ["OSS", "TypeScript"] },
    { id: "zod", name: "Zod", status: "unrated", stars: 0, category: backend, subcategories: [server], tags: ["TypeScript", "検証"] },
    { id: "mystery", name: "Mystery", status: "unrated", stars: 0, category: null, subcategories: [], tags: [] },
  ],
  edges: [
    { fromId: "hono", toId: "workers", kind: "runs_on" },
    { fromId: "hono", toId: "zod", kind: "depends_on" },
    { fromId: "mystery", toId: "zod", kind: "compared" },
  ],
};
const TECHS = "Cloudflare Workers,Hono,Zod,Mystery";
const ALL = "サーバーレス,API フレームワーク,未分類,Cloudflare Workers,Hono,Zod,Mystery";

beforeEach(() => {
  stubBrowser();
  drawn.fail3D = false;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("関係", () => {
  it("はじめは 3D で、まとまりを作らずに技術どうしのつながりを出す", async () => {
    respond(graph);
    renderPage("/relations");
    expect((await screen.findByTestId("3d")).textContent).toBe(TECHS);
  });

  it("分類でまとめると、小分類がまとまりになる", async () => {
    const user = userEvent.setup();
    respond(graph);
    renderPage("/relations");
    await user.click(await screen.findByRole("radio", { name: "分類" }));
    expect(screen.getByTestId("3d").textContent).toBe(ALL);
    expect(screen.getByTestId("url").textContent).toBe("?group=category");
  });

  it("つながりの図で選ぶと、つなぐ理由になった共通点を横に出す", async () => {
    const user = userEvent.setup();
    const others = Array.from({ length: 20 }, (_, index) => ({ id: `x${index}`, name: `X${index}`, status: "unrated", stars: 0, category: null, subcategories: [], tags: [] }));
    respond({ nodes: [...graph.nodes, ...others], edges: [] });
    renderPage("/relations?tech=hono");
    await screen.findByTestId("3d");
    const side = screen.getByRole("complementary", { name: "技術" });
    expect(within(side).getByRole("button", { name: /Zod/ }).textContent).toBe("ZodAPI フレームワーク、TypeScript");
    expect(within(side).queryByRole("button", { name: /Cloudflare Workers/ })).toBeNull();
    await user.click(within(side).getByRole("button", { name: /Zod/ }));
    expect(screen.getByTestId("3d").textContent).toBe("Hono,Zod");
  });

  it("一覧で選ぶと、つながるものだけを強調し、向きに合う言葉と詳細へのリンクを出す", async () => {
    const user = userEvent.setup();
    respond(graph);
    renderPage();
    await screen.findByTestId("3d");
    const side = screen.getByRole("complementary", { name: "技術" });
    await user.click(within(side).getByRole("button", { name: /Hono/ }));

    expect(screen.getByTestId("3d").textContent).toBe("API フレームワーク,Cloudflare Workers,Hono,Zod");
    expect(within(side).getByRole("button", { name: /Cloudflare Workers/ }).textContent).toContain("動く場所");
    expect(within(side).getByRole("link", { name: "技術の詳細を開く" }).getAttribute("href")).toBe("/techs/hono");

    await user.click(within(side).getByRole("button", { name: /Zod/ }));
    expect(within(side).getByRole("button", { name: /Hono/ }).textContent).toContain("必要とされる");
    expect(within(side).getByRole("button", { name: /Mystery/ }).textContent).toContain("比較");
    await user.click(within(side).getByRole("button", { name: /API フレームワーク/ }));
    expect(screen.getByTestId("3d").textContent).toBe("API フレームワーク,Hono,Zod");
    expect(within(side).getByText("2 件の技術")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "選択を解除" }));
    expect(screen.getByTestId("3d").textContent).toBe(ALL);
  });

  it("共通のタグでまとめると、2 つ以上の技術に付いたタグだけがまとまりになる", async () => {
    const user = userEvent.setup();
    respond(graph);
    renderPage();
    await user.click(await screen.findByRole("radio", { name: "共通のタグ" }));
    expect(screen.getByTestId("3d").textContent).toBe("OSS,TypeScript,Cloudflare Workers,Hono,Zod,Mystery");
    expect(screen.getByTestId("url").textContent).toBe("?group=tag");
  });

  it("比べた組に共通点もあれば、1 本の線に理由を並べる", async () => {
    const others = Array.from({ length: 20 }, (_, index) => ({ id: `x${index}`, name: `X${index}`, status: "unrated", stars: 0, category: null, subcategories: [], tags: [] }));
    respond({ nodes: [...graph.nodes, ...others], edges: [{ fromId: "zod", toId: "hono", kind: "compared" }] });
    renderPage("/relations?tech=hono");
    await screen.findByTestId("3d");
    const side = screen.getByRole("complementary", { name: "技術" });
    expect(within(side).getAllByRole("button", { name: /Zod/ }).map((item) => item.textContent)).toEqual([
      "ZodAPI フレームワーク、TypeScript比較",
    ]);
  });

  it("前に小分類を選んで保存した URL は、分類の図で開く", async () => {
    respond(graph);
    const user = userEvent.setup();
    renderPage("/relations?tech=subcategory:backend.web");
    expect((await screen.findByTestId("3d")).textContent).toBe("API フレームワーク,Hono,Zod");
    await user.click(screen.getByRole("radio", { name: "つながり" }));
    expect(screen.getByTestId("3d").textContent).toBe(TECHS);
    expect(screen.getByTestId("url").textContent).toBe("");
  });

  it("図の点を押しても選べる", async () => {
    respond(graph);
    renderPage();
    await userEvent.click(await screen.findByTestId("3d"));
    expect(screen.getByRole("heading", { name: "Cloudflare Workers" })).toBeTruthy();
  });

  it("大分類と名前で絞ると、当てはまる技術だけの図になる", async () => {
    const user = userEvent.setup();
    respond(graph);
    renderPage();

    await user.click(await screen.findByRole("button", { name: /バックエンド/ }));
    expect((await screen.findByTestId("3d")).textContent).toBe("API フレームワーク,Hono,Zod");
    await user.type(screen.getByRole("textbox", { name: "技術の名前" }), "zo");
    await waitFor(() => expect(screen.getByTestId("3d").textContent).toBe("API フレームワーク,Zod"));
    await user.click(screen.getByRole("button", { name: "絞り込みを外す" }));
    await waitFor(() => expect(screen.getByTestId("3d").textContent).toBe(ALL));
    await user.click(screen.getByRole("button", { name: /^未分類/ }));
    expect(screen.getByTestId("3d").textContent).toBe("未分類,Mystery");
  });

  it("URL のタグ、状態、スターで絞り、大分類の件数も絞った数にする", async () => {
    respond(graph);
    renderPage("/relations?group=category&tag=oss&status=adopted&stars=4");
    expect((await screen.findByTestId("3d")).textContent).toBe("サーバーレス,Cloudflare Workers");
    expect(screen.getByRole("button", { name: /^バックエンド/ }).textContent).toBe("バックエンド0");
  });

  it("URL の無くなった状態では絞らない", async () => {
    respond(graph);
    renderPage("/relations?group=category&status=deleted");
    expect((await screen.findByTestId("3d")).textContent).toBe(ALL);
  });

  it("技術のタグを押すと、そのタグで絞る", async () => {
    const user = userEvent.setup();
    respond(graph);
    renderPage("/relations?group=category&tech=hono");
    await screen.findByTestId("3d");
    const tags = screen.getByRole("group", { name: "タグで絞り込む" });
    await user.click(within(tags).getByRole("button", { name: "TypeScript" }));
    expect(screen.getByTestId("3d").textContent).toBe("API フレームワーク,Hono,Zod");
    expect(screen.getByTestId("url").textContent).toBe("?group=category&tag=TypeScript");
  });

  it("2D への切り替えでは選択と絞り込みを、一覧へは共通の絞り込みだけを残す", async () => {
    const user = userEvent.setup();
    respond(graph);
    renderPage("/relations?group=category&tech=hono&tag=OSS&stars=2");

    await screen.findByTestId("3d");
    await user.click(screen.getByRole("radio", { name: "2D" }));
    expect((await screen.findByTestId("2d")).textContent).toBe("API フレームワーク,Cloudflare Workers,Hono");
    expect(screen.getByTestId("url").textContent).toBe("?group=category&tech=hono&tag=OSS&stars=2&view=2d");
    await user.click(screen.getByRole("radio", { name: "一覧" }));
    expect(screen.getByTestId("path").textContent).toBe("/");
    expect(screen.getByTestId("url").textContent).toBe("?tag=OSS");
  });

  it("検索語は URL に残り、メニューから開き直すと消える", async () => {
    const user = userEvent.setup();
    respond(graph);
    renderPage("/relations?q=zo");

    const search = await screen.findByRole("textbox", { name: "技術の名前" });
    expect(search).toHaveProperty("value", "zo");
    await user.type(search, "d");
    expect(screen.getByTestId("url").textContent).toBe("?q=zod");
    await user.click(screen.getByRole("link", { name: "メニューの関係" }));
    expect(search).toHaveProperty("value", "");
    await waitFor(() => expect(screen.getByTestId("3d").textContent).toBe(TECHS));
  });

  it("3D を描けない端末では、一覧を残して 2D へ戻れる", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    drawn.fail3D = true;
    respond(graph);
    renderPage("/relations");

    await userEvent.click(await screen.findByRole("button", { name: "2D で表示" }));
    expect(await screen.findByTestId("2d")).toBeTruthy();
  });

  it("技術が無いときはその旨を出す", async () => {
    respond({ nodes: [], edges: [] });
    renderPage();
    expect(await screen.findByText("技術はまだありません")).toBeTruthy();
  });

  it("取得が終わるまでは読み込み中と出す", async () => {
    let finish: (response: Response) => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        () =>
          new Promise<Response>((resolve) => {
            finish = resolve;
          }),
      ),
    );
    renderPage();
    expect(await screen.findByText("読み込み中")).toBeTruthy();
    expect(screen.queryByText("技術はまだありません")).toBeNull();
    await act(async () => {
      finish(Response.json({ success: true, data: { nodes: [], edges: [] }, error: null }));
    });
    expect(await screen.findByText("技術はまだありません")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("読み込み中")).toBeNull());
  });
});

function respond(data: RelationGraph): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ success: true, data, error: null })),
  );
}

function renderPage(path = "/relations?group=category"): void {
  render(
    <MantineProvider>
      <MemoryRouter initialEntries={[path]}>
        <RelationsPage />
        <Url />
        <Link to="/relations">メニューの関係</Link>
      </MemoryRouter>
    </MantineProvider>,
  );
}

function Url() {
  const { pathname, search } = useLocation();
  return (
    <>
      <output data-testid="path">{pathname}</output>
      <output data-testid="url">{search}</output>
    </>
  );
}

function stubBrowser(): void {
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
  // jsdom は大きさを測れないので、図の枠に大きさがある状態を作る。
  vi.stubGlobal(
    "ResizeObserver",
    class {
      constructor(private readonly notify: (entries: unknown[]) => void) {}
      observe(target: Element) {
        const contentRect = { x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 600, width: 800, height: 600 };
        this.notify([{ target, contentRect }]);
      }
      unobserve() {}
      disconnect() {}
    },
  );
}
