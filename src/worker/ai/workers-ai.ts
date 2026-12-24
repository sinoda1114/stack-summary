import {
  InvalidModelOutput,
  type StructuredGenerateRequest,
  type StructuredGenerator,
} from "./model-output";

// 仮。llama-3.3 の既定 max_tokens は 256。分割以外の生成向け。実測前の置き値。
export const WORKERS_AI_MAX_TOKENS = 8192;

// 仮。50000 字の分割は本文を JSON に戻すので 8192 では足りない。
// 1 文字を 1 トークンと置くと約 5 万トークン。65536 なら scout の 131000 文脈にも、
// 50000 字入力と足して収まる想定。実測前の置き値。
export const WORKERS_AI_SPLIT_MAX_TOKENS = 65536;

const JSON_MODE_FAILED = "JSON Mode couldn't be met";

export type WorkersAiBinding = {
  run(model: string, input: Record<string, unknown>): Promise<unknown>;
};

export function workersAiBinding(ai: Ai): WorkersAiBinding {
  return {
    async run(model, input) {
      return ai.run(model, input);
    },
  };
}

export function workersAiGenerator(
  binding: WorkersAiBinding,
  options?: { maxTokens?: number },
): StructuredGenerator {
  const maxTokens = options?.maxTokens ?? WORKERS_AI_MAX_TOKENS;
  return {
    async generate(request: StructuredGenerateRequest): Promise<string> {
      let raw: unknown;
      try {
        raw = await binding.run(request.model, {
          messages: [
            { role: "system", content: request.system },
            { role: "user", content: request.contents },
          ],
          response_format: {
            type: "json_schema",
            json_schema: request.responseJsonSchema,
          },
          max_tokens: maxTokens,
        });
      } catch (error) {
        if (isJsonModeFailure(error)) {
          throw new InvalidModelOutput(JSON_MODE_FAILED);
        }
        throw error;
      }
      return jsonTextFromWorkersAi(raw);
    },
  };
}

export function jsonTextFromWorkersAi(raw: unknown): string {
  if (isJsonModeFailure(raw)) {
    throw new InvalidModelOutput(JSON_MODE_FAILED);
  }
  const text = extractJsonText(raw);
  if (text === null || text.length === 0) {
    throw new InvalidModelOutput("モデルの出力が空です");
  }
  if (text === JSON_MODE_FAILED) {
    throw new InvalidModelOutput(JSON_MODE_FAILED);
  }
  return text;
}

function extractJsonText(raw: unknown): string | null {
  if (typeof raw !== "object" || raw === null || !("response" in raw)) {
    return null;
  }
  const response = raw.response;
  if (typeof response === "string") {
    return response;
  }
  if (typeof response === "object" && response !== null) {
    return JSON.stringify(response);
  }
  return null;
}

function isJsonModeFailure(value: unknown): boolean {
  if (typeof value === "string") {
    return value === JSON_MODE_FAILED;
  }
  if (value instanceof Error) {
    return value.message.includes(JSON_MODE_FAILED);
  }
  if (typeof value !== "object" || value === null) {
    return false;
  }
  if ("error" in value && value.error === JSON_MODE_FAILED) {
    return true;
  }
  if ("response" in value && value.response === JSON_MODE_FAILED) {
    return true;
  }
  return false;
}
