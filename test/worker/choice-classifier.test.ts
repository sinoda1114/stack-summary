import { describe, expect, it } from "vitest";
import { choiceClassifier } from "../../src/worker/ai/choice-classifier";
import { classifyTech, type ClassifierInput } from "../../src/worker/ai/classifier";
import {
  InvalidModelOutput,
  type StructuredGenerateRequest,
} from "../../src/worker/ai/model-output";
import { excerptAround } from "../../src/worker/ai/prompts/classify-choice.v1";

const input: ClassifierInput = {
  tech: { name: "Hono", context: "画面の話\nReact で作る\n\nサーバーは hono\n軽くて速い\nほかの話" },
  categories: [
    { id: "backend", name: "バックエンド" },
    { id: "frontend", name: "フロントエンド" },
  ],
  subcategories: [
    { id: "backend.web", categoryId: "backend", name: "Web フレームワーク", examples: ["Elysia"] },
  ],
};

describe("生成モデルに選ばせる分類", () => {
  it("小分類、大分類だけ、未分類のどれかを 1 つ付ける", async () => {
    expect(await classify("backend.web")).toEqual({
      kind: "classified",
      categoryId: "backend",
      subcategories: [{ kind: "existing", subcategoryId: "backend.web" }],
    });
    expect(await classify("category.frontend")).toEqual({
      kind: "classified",
      categoryId: "frontend",
      subcategories: [],
    });
    expect(await classify("unclassified")).toEqual({ kind: "unclassified" });
  });

  it("一覧に無い ID は受け付けず、選べる ID だけを出力の形で渡す", async () => {
    const requests: StructuredGenerateRequest[] = [];
    await expect(classify("backend.unknown", requests)).rejects.toBeInstanceOf(InvalidModelOutput);
    expect(requests).toHaveLength(2);
    expect(requests[0]?.responseJsonSchema).toMatchObject({
      properties: {
        choice: { enum: ["unclassified", "backend.web", "category.backend", "category.frontend"] },
      },
    });
  });

  it("メモの全文ではなく、名前が出てくる行の前後だけを渡す", async () => {
    const requests: StructuredGenerateRequest[] = [];
    await classify("backend.web", requests);
    expect(requests[0]?.contents).toContain("サーバーは hono\\n軽くて速い");
    expect(requests[0]?.contents).not.toContain("React で作る");
    expect(requests[0]?.contents).toContain("backend.web: バックエンド / Web フレームワーク。例: Elysia");
  });

  it("名前が本文に無ければ、本文の先頭を渡す", () => {
    expect(excerptAround("あ".repeat(700), ["Hono"])).toBe("あ".repeat(600));
  });

  it("長い行の後ろに名前があっても、名前を切らない", () => {
    expect(excerptAround(`${"あ".repeat(700)}Hono を使う`, ["Hono"])).toContain("Hono を使う");
  });

  it("別の製品名の一部より、独立した名前を先に探す", () => {
    const context = `MongoDB ${"あ".repeat(700)}\n次\nGoで書く`;
    expect(excerptAround(context, ["Go"])).toBe("Goで書く");
    expect(excerptAround("題 Cloudflare Workers\n前\n関係ない行\nWorkers の説明", ["Cloudflare Workers", "Workers"]))
      .toBe("題 Cloudflare Workers\n前\nWorkers の説明");
  });

  it("登録名が本文に無ければ、メモでの呼び方で探す", async () => {
    const requests: StructuredGenerateRequest[] = [];
    const tech = { name: "Hono.js", otherNames: ["Hono"], context: input.tech.context };
    await classifyTech(classifier("unclassified", requests), { ...input, tech });
    expect(requests[0]?.contents).toContain("サーバーは hono");
    expect(requests[0]?.contents).not.toContain("React で作る");
  });

  it("分類が 1 つも無ければ、モデルを呼ばない", async () => {
    const requests: StructuredGenerateRequest[] = [];
    const empty = { ...input, categories: [], subcategories: [] };
    expect(await classifyTech(classifier("unclassified", requests), empty)).toEqual({ kind: "unclassified" });
    expect(requests).toEqual([]);
  });
});

function classify(choice: string, requests: StructuredGenerateRequest[] = []) {
  return classifyTech(classifier(choice, requests), input);
}

function classifier(choice: string, requests: StructuredGenerateRequest[]) {
  return choiceClassifier(
    {
      async generate(request) {
        requests.push(request);
        return JSON.stringify({ whatItIs: "説明", choice });
      },
    },
    "light",
  );
}
