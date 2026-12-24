import { describe, expect, it, vi } from "vitest";
import { inquireSchema } from "../../src/worker/ai/prompts/inquire.v1";
import {
  InvalidModelOutput,
  generateValidated,
  type StructuredGenerateRequest,
} from "../../src/worker/ai/model-output";
import { splitMemos } from "../../src/worker/ai/split-memos";
import {
  WORKERS_AI_MAX_TOKENS,
  WORKERS_AI_SPLIT_MAX_TOKENS,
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

  it("50000 字の分割 JSON は出力上限で切れず、再試行も同じ上限を使う", async () => {
    const text = "あ".repeat(50000);
    const output = {
      memos: [
        {
          title: "長いメモ",
          body: text,
          memoDate: null,
          urls: [] as string[],
        },
      ],
      skippedCount: 0,
    };
    const json = JSON.stringify(output);
    // 実測前の下限。1 文字を 1 トークンと置くと、8192 ではこの JSON が入らない。
    expect(json.length).toBeGreaterThan(WORKERS_AI_MAX_TOKENS);

    const binding = truncatingBinding(json);
    const split = await splitMemos(
      workersAiGenerator(binding, { maxTokens: WORKERS_AI_SPLIT_MAX_TOKENS }),
      {
        model: "test-model-heavy",
        text,
      },
    );
    expect(split).toEqual(output);
    expect(binding.calls).toHaveLength(1);
    expect(binding.calls[0]?.input.max_tokens).toBe(WORKERS_AI_SPLIT_MAX_TOKENS);
    expect(WORKERS_AI_SPLIT_MAX_TOKENS).toBeGreaterThanOrEqual(json.length);

    const retryBinding = truncatingBinding(json, { failFirst: true });
    await expect(
      splitMemos(
        workersAiGenerator(retryBinding, {
          maxTokens: WORKERS_AI_SPLIT_MAX_TOKENS,
        }),
        {
          model: "test-model-heavy",
          text,
        },
      ),
    ).resolves.toEqual(output);
    expect(retryBinding.calls).toHaveLength(2);
    expect(retryBinding.calls[0]?.input.max_tokens).toBe(
      retryBinding.calls[1]?.input.max_tokens,
    );
    expect(retryBinding.calls[1]?.input.max_tokens).toBeGreaterThanOrEqual(
      json.length,
    );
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

function truncatingBinding(
  json: string,
  options?: { failFirst?: boolean },
): WorkersAiBinding & {
  calls: { model: string; input: Record<string, unknown> }[];
} {
  const calls: { model: string; input: Record<string, unknown> }[] = [];
  return {
    calls,
    run: vi.fn(async (model: string, input: Record<string, unknown>) => {
      calls.push({ model, input });
      if (options?.failFirst === true && calls.length === 1) {
        return { response: "JSON Mode couldn't be met" };
      }
      const maxTokens = input.max_tokens;
      if (typeof maxTokens !== "number") {
        throw new Error("max_tokens がありません");
      }
      if (json.length > maxTokens) {
        return { response: json.slice(0, maxTokens) };
      }
      return { response: json };
    }),
  };
}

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
