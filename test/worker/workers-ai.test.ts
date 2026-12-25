import { describe, expect, it, vi } from "vitest";
import { inquireSchema } from "../../src/worker/ai/prompts/inquire.v2";
import {
  InvalidModelOutput,
  generateValidated,
  type StructuredGenerateRequest,
} from "../../src/worker/ai/model-output";
import {
  WORKERS_AI_MAX_TOKENS,
  jsonTextFromWorkersAi,
  workersAiGenerator,
  type WorkersAiBinding,
} from "../../src/worker/ai/workers-ai";

const request: StructuredGenerateRequest = {
  model: "test-model-light",
  system: "system",
  contents: "contents",
  responseJsonSchema: { type: "object" },
};

describe("Workers AI 生成器", () => {
  it("JSON mode で env.AI.run 相当を呼び、文字列の response を返す", async () => {
    const binding = fakeBinding([{ response: '{"answer":"Hono"}' }]);
    const generator = workersAiGenerator(binding);
    await expect(generator.generate(request)).resolves.toBe('{"answer":"Hono"}');
    expect(binding.calls).toEqual([
      {
        model: "test-model-light",
        input: {
          messages: [
            { role: "system", content: "system" },
            { role: "user", content: "contents" },
          ],
          response_format: {
            type: "json_schema",
            json_schema: { type: "object" },
          },
          max_tokens: WORKERS_AI_MAX_TOKENS,
        },
      },
    ]);
  });

  it("オブジェクトの response は JSON テキストにする", async () => {
    const generator = workersAiGenerator(
      fakeBinding([{ response: { answer: "Hono" } }]),
    );
    await expect(generator.generate(request)).resolves.toBe('{"answer":"Hono"}');
  });

  it("choices に入った応答も読む", async () => {
    const generator = workersAiGenerator(
      fakeBinding([
        { choices: [{ message: { role: "assistant", content: '{"answer":"Hono"}' } }] },
      ]),
    );
    await expect(generator.generate(request)).resolves.toBe('{"answer":"Hono"}');
  });

  it("choices が空、または本文が無い戻りは InvalidModelOutput にする", async () => {
    for (const raw of [{ choices: [] }, { choices: [{ message: { content: null } }] }]) {
      await expect(
        workersAiGenerator(fakeBinding([raw])).generate(request),
      ).rejects.toBeInstanceOf(InvalidModelOutput);
    }
  });

  it("response 欄が無い戻りは InvalidModelOutput にする", async () => {
    const generator = workersAiGenerator(fakeBinding([{ answer: "Hono" }]));
    await expect(generator.generate(request)).rejects.toBeInstanceOf(
      InvalidModelOutput,
    );
  });

  it("空応答は InvalidModelOutput にする", async () => {
    const emptyText = workersAiGenerator(fakeBinding([{ response: "" }]));
    await expect(emptyText.generate(request)).rejects.toBeInstanceOf(
      InvalidModelOutput,
    );

    const missing = workersAiGenerator(fakeBinding([{}]));
    await expect(missing.generate(request)).rejects.toBeInstanceOf(
      InvalidModelOutput,
    );
  });

  it("JSON Mode 不履行は InvalidModelOutput にする", async () => {
    const fromText = workersAiGenerator(
      fakeBinding([{ response: "JSON Mode couldn't be met" }]),
    );
    await expect(fromText.generate(request)).rejects.toBeInstanceOf(
      InvalidModelOutput,
    );

    const fromThrow = workersAiGenerator({
      async run() {
        throw new Error("JSON Mode couldn't be met");
      },
    });
    await expect(fromThrow.generate(request)).rejects.toBeInstanceOf(
      InvalidModelOutput,
    );
  });

  it("スキーマ不履行は generateValidated が InvalidModelOutput にする", async () => {
    const generator = workersAiGenerator(
      fakeBinding([
        { response: '{"answer":""}' },
        { response: '{"answer":""}' },
      ]),
    );
    await expect(
      generateValidated(generator, request, inquireSchema),
    ).rejects.toBeInstanceOf(InvalidModelOutput);
  });

  it("generateValidated は Zod から JSON Schema を作って渡す", async () => {
    const binding = fakeBinding([{ response: '{"answer":"Hono"}' }]);
    await expect(
      generateValidated(workersAiGenerator(binding), request, inquireSchema),
    ).resolves.toEqual({ answer: "Hono" });
    expect(binding.calls[0]?.input.response_format).toEqual({
      type: "json_schema",
      json_schema: inquireSchema.toJSONSchema(),
    });
  });

  it("通信の失敗はそのまま投げる", async () => {
    const generator = workersAiGenerator({
      async run() {
        throw new Error("network");
      },
    });
    await expect(generator.generate(request)).rejects.toThrow("network");
  });
});

describe("Workers AI の戻り", () => {
  it("response の文字列とオブジェクトだけを JSON テキストにする", () => {
    expect(jsonTextFromWorkersAi({ response: '{"answer":"Hono"}' })).toBe(
      '{"answer":"Hono"}',
    );
    expect(jsonTextFromWorkersAi({ response: { answer: "Hono" } })).toBe(
      '{"answer":"Hono"}',
    );
    expect(() => jsonTextFromWorkersAi('{"answer":"Hono"}')).toThrow(
      InvalidModelOutput,
    );
  });
});

function fakeBinding(responses: readonly unknown[]): WorkersAiBinding & {
  calls: { model: string; input: Record<string, unknown> }[];
} {
  const calls: { model: string; input: Record<string, unknown> }[] = [];
  return {
    calls,
    run: vi.fn(async (model: string, input: Record<string, unknown>) => {
      calls.push({ model, input });
      const response = responses[calls.length - 1];
      if (response === undefined) {
        throw new Error("偽バインディングの応答が足りません");
      }
      return response;
    }),
  };
}
