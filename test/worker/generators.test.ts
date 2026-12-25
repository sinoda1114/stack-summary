import { describe, expect, it } from "vitest";
import { claudeGenerator } from "../../src/worker/ai/claude";
import { geminiGenerator, geminiJsonSchema } from "../../src/worker/ai/gemini";
import { generatorFor } from "../../src/worker/ai/generators";
import { InvalidModelOutput } from "../../src/worker/ai/model-output";
import { classifySchema } from "../../src/worker/ai/prompts/classify.v1";
import { splitRangeSchema } from "../../src/worker/ai/prompts/split.v2";
import { readGenerationRuntime } from "../../src/worker/env";

const settings = {
  GENERATION_PROVIDER: "workers-ai",
  WORKERS_AI_MODEL_LIGHT: "workers-light",
  WORKERS_AI_MODEL_HEAVY: "workers-heavy",
  CLAUDE_MODEL_LIGHT: "claude-light",
  CLAUDE_MODEL_HEAVY: "claude-heavy",
  CLAUDE_EFFORT: "low",
  ANTHROPIC_API_KEY: "claude-key",
  GEMINI_MODEL_LIGHT: "gemini-light",
  GEMINI_MODEL_HEAVY: "gemini-heavy",
  GEMINI_API_KEY: "key",
  IMPORT_MAX_CHARS: "50000",
};

const request = {
  model: "model",
  system: "system",
  contents: "contents",
  responseJsonSchema: { const: "existing" },
};

describe("生成の担当の切り替え", () => {
  it("workers-ai は GEMINI_API_KEY が無くても Workers AI のモデルを読む", () => {
    expect(
      readGenerationRuntime({ ...settings, GEMINI_API_KEY: undefined }),
    ).toEqual({
      provider: "workers-ai",
      modelLight: "workers-light",
      modelHeavy: "workers-heavy",
      importMaxChars: 50000,
    });
  });

  it("gemini は担当の値を変えるだけで Gemini のモデルとキーを読む", () => {
    expect(
      readGenerationRuntime({ ...settings, GENERATION_PROVIDER: "gemini" }),
    ).toEqual({
      provider: "gemini",
      apiKey: "key",
      modelLight: "gemini-light",
      modelHeavy: "gemini-heavy",
      importMaxChars: 50000,
    });
  });

  it("claude は担当の値を変えるだけで Claude のモデルとキーを読む", () => {
    expect(
      readGenerationRuntime({ ...settings, GENERATION_PROVIDER: "claude" }),
    ).toEqual({
      provider: "claude",
      apiKey: "claude-key",
      effort: "low",
      modelLight: "claude-light",
      modelHeavy: "claude-heavy",
      importMaxChars: 50000,
    });
  });

  it.each([
    ["claude でキーが無い", { GENERATION_PROVIDER: "claude", ANTHROPIC_API_KEY: undefined }],
    ["claude でモデルが空", { GENERATION_PROVIDER: "claude", CLAUDE_MODEL_LIGHT: "" }],
    ["claude で考える量が知らない値", { GENERATION_PROVIDER: "claude", CLAUDE_EFFORT: "x" }],
    ["知らない担当", { GENERATION_PROVIDER: "other" }],
    ["gemini でキーが無い", { GENERATION_PROVIDER: "gemini", GEMINI_API_KEY: undefined }],
    ["gemini でキーが空", { GENERATION_PROVIDER: "gemini", GEMINI_API_KEY: " " }],
    ["gemini でモデルが空", { GENERATION_PROVIDER: "gemini", GEMINI_MODEL_HEAVY: " " }],
    ["workers-ai で軽いモデルが空", { WORKERS_AI_MODEL_LIGHT: " " }],
    ["workers-ai で重いモデルが空", { WORKERS_AI_MODEL_HEAVY: " " }],
    ["文字数上限が数でない", { IMPORT_MAX_CHARS: "x" }],
  ])("%s なら設定を読まない", (_name, change) => {
    expect(readGenerationRuntime({ ...settings, ...change })).toBeNull();
  });

  it("workers-ai は AI バインディングを呼ぶ", async () => {
    const runtime = readGenerationRuntime(settings);
    if (runtime === null) {
      throw new Error("設定を読めません");
    }
    const models: string[] = [];
    const generator = generatorFor(runtime, {
      async run(model) {
        models.push(model);
        return { response: "{}" };
      },
    });
    await expect(generator.generate(request)).resolves.toBe("{}");
    expect(models).toEqual(["model"]);
  });
});

describe("Claude 生成器", () => {
  const splitRequest = {
    ...request,
    responseJsonSchema: splitRangeSchema.toJSONSchema(),
  };
  const text = (value: string) => ({ type: "text" as const, text: value, citations: null });

  it("構造化出力で呼び、考えた部分を飛ばして最後の本文を返す", async () => {
    const calls: unknown[] = [];
    const generator = claudeGenerator(async (params) => {
      calls.push(params);
      return {
        stop_reason: "end_turn",
        content: [
          { type: "thinking", thinking: "", signature: "s" },
          text('{"memos":[]}'),
        ],
      };
    }, "low");
    await expect(generator.generate(splitRequest)).resolves.toBe('{"memos":[]}');
    expect(calls).toMatchObject([
      {
        model: "model",
        system: "system",
        messages: [{ role: "user", content: "contents" }],
        output_config: { effort: "low", format: { type: "json_schema" } },
      },
    ]);
    const memo = JSON.stringify(calls);
    expect(memo).not.toContain('"minimum":');
    expect(memo).not.toContain('"pattern":');
  });

  it.each(["max_tokens", "refusal", "schema_enforcement_failed"] as const)(
    "%s で終わった応答は、本文があっても InvalidModelOutput にする",
    async (stopReason) => {
      const generator = claudeGenerator(
        async () => ({ stop_reason: stopReason, content: [text('{"memos":[]}')] }),
        "low",
      );
      await expect(generator.generate(splitRequest)).rejects.toBeInstanceOf(
        InvalidModelOutput,
      );
    },
  );

  it("本文の無い応答は InvalidModelOutput にする", async () => {
    const generator = claudeGenerator(
      async () => ({ stop_reason: "end_turn", content: [] }),
      "low",
    );
    await expect(generator.generate(splitRequest)).rejects.toBeInstanceOf(
      InvalidModelOutput,
    );
  });
});

describe("Gemini 生成器", () => {
  it("構造化出力で呼び、テキストを返す", async () => {
    const calls: unknown[] = [];
    const generator = geminiGenerator(async (params) => {
      calls.push(params);
      return { text: '{"answer":"Hono"}' };
    });
    await expect(generator.generate(request)).resolves.toBe('{"answer":"Hono"}');
    expect(calls).toEqual([
      {
        model: "model",
        contents: "contents",
        config: {
          systemInstruction: "system",
          responseMimeType: "application/json",
          responseJsonSchema: { enum: ["existing"] },
        },
      },
    ]);
  });

  it.each([{}, { text: "" }])("空の出力は InvalidModelOutput にする", async (response) => {
    const generator = geminiGenerator(async () => response);
    await expect(generator.generate(request)).rejects.toBeInstanceOf(
      InvalidModelOutput,
    );
  });

  it("const は enum、日付の pattern は format にする", () => {
    const classify = JSON.stringify(
      geminiJsonSchema(classifySchema.toJSONSchema()),
    );
    expect(classify).toContain('"existing"');
    expect(classify).not.toContain('"const"');
    const split = JSON.stringify(
      geminiJsonSchema(splitRangeSchema.toJSONSchema()),
    );
    expect(split).toContain('"format":"date"');
    expect(split).not.toContain("pattern");
  });
});
