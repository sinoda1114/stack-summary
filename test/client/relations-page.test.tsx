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
const graph: RelationGraph = {
  nodes: [
    { id: "workers", name: "Cloudflare Workers", status: "adopted", category: { id: "infra", name: "インフラ" } },
    { id: "hono", name: "Hono", status: "adopted", category: backend },
    { id: "zod", name: "Zod", status: "unrated", category: backend },
    { id: "mystery", name: "Mystery", status: "unrated", category: null },
  ],
  edges: [
    { fromId: "hono", toId: "workers", kind: "runs_on" },
    { fromId: "hono", toId: "zod", kind: "depends_on" },
    { fromId: "mystery", toId: "zod", kind: "related" },
  ],
};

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
  it("一覧で選ぶと、つながる技術だけを強調し、向きに合う言葉と詳細へのリンクを出す", async () => {
    const user = userEvent.setup();
    respond(graph);
    renderPage();

    expect((await screen.findByTestId("2d")).textContent).toBe("Cloudflare Workers,Hono,Zod,Mystery");
    const side = screen.getByRole("complementary", { name: "技術" });
    await user.click(within(side).getByRole("button", { name: /Hono/ }));

    expect(screen.getByTestId("2d").textContent).toBe("Cloudflare Workers,Hono,Zod");
    expect(within(side).getByRole("button", { name: /Cloudflare Workers/ }).textContent).toContain("動く場所");
    expect(within(side).getByRole("link", { name: "技術の詳細を開く" }).getAttribute("href")).toBe(
      "/techs/hono",
    );

    await user.click(within(side).getByRole("button", { name: /Zod/ }));
    expect(within(side).getByRole("button", { name: /Hono/ }).textContent).toContain("必要とされる");
    await user.click(screen.getByRole("button", { name: "選択を解除" }));
    expect(screen.getByTestId("2d").textContent).toBe("Cloudflare Workers,Hono,Zod,Mystery");
  });

  it("図の点を押しても選べる", async () => {
    respond(graph);
    renderPage();
    await userEvent.click(await screen.findByTestId("2d"));
    expect(screen.getByRole("heading", { name: "Cloudflare Workers" })).toBeTruthy();
  });

  it("大分類と名前で絞り、未分類も選べる", async () => {
    const user = userEvent.setup();
    respond(graph);
    renderPage();

    await user.click(await screen.findByRole("button", { name: /バックエンド/ }));
    expect((await screen.findByTestId("2d")).textContent).toBe("Hono,Zod");
    await user.type(screen.getByRole("textbox", { name: "技術を探す" }), "zo");
    expect(screen.getByTestId("2d").textContent).toBe("Zod");
    await user.clear(screen.getByRole("textbox", { name: "技術を探す" }));
    await user.click(screen.getByRole("button", { name: /未分類/ }));
    expect(screen.getByTestId("2d").textContent).toBe("Mystery");
  });

  it("3D への切り替えと選択を URL に残す", async () => {
    const user = userEvent.setup();
    respond(graph);
    renderPage("/relations?tech=hono");

    await screen.findByTestId("2d");
    await user.click(screen.getByRole("radio", { name: "3D" }));
    expect((await screen.findByTestId("3d")).textContent).toBe("Cloudflare Workers,Hono,Zod");
    expect(screen.getByTestId("url").textContent).toBe("?tech=hono&view=3d");
  });

  it("検索語は URL に残り、メニューから開き直すと消える", async () => {
    const user = userEvent.setup();
    respond(graph);
    renderPage("/relations?q=zo");

    const search = await screen.findByRole("textbox", { name: "技術を探す" });
    expect(search).toHaveProperty("value", "zo");
    await user.type(search, "d");
    expect(screen.getByTestId("url").textContent).toBe("?q=zod");
    await user.click(screen.getByRole("link", { name: "メニューの関係" }));
    expect(search).toHaveProperty("value", "");
    expect(screen.getByTestId("2d").textContent).toBe("Cloudflare Workers,Hono,Zod,Mystery");
  });

  it("3D を描けない端末では、一覧を残して 2D へ戻れる", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    drawn.fail3D = true;
    respond(graph);
    renderPage("/relations?view=3d");

    await userEvent.click(await screen.findByRole("button", { name: "2D で表示" }));
    expect(await screen.findByTestId("2d")).toBeTruthy();
  });

  it("関係が無いときはその旨を出す", async () => {
    respond({ nodes: [], edges: [] });
    renderPage();
    expect(await screen.findByText("関係はまだありません")).toBeTruthy();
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
    expect(screen.queryByText("関係はまだありません")).toBeNull();
    await act(async () => {
      finish(Response.json({ success: true, data: { nodes: [], edges: [] }, error: null }));
    });
    expect(await screen.findByText("関係はまだありません")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("読み込み中")).toBeNull());
  });
});

function respond(data: RelationGraph): void {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json({ success: true, data, error: null })),
  );
}

function renderPage(path = "/relations"): void {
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
  return <output data-testid="url">{useLocation().search}</output>;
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
