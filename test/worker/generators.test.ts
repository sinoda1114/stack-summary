import { describe, expect, it } from "vitest";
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

  it.each([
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
