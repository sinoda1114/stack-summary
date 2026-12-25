import { z } from "zod";
import {
  InvalidModelOutput,
  type StructuredGenerateRequest,
  type StructuredGenerator,
} from "./model-output";

// 仮。llama-3.3 の既定 max_tokens は 256。
export const WORKERS_AI_MAX_TOKENS = 8192;

const JSON_MODE_FAILED = "JSON Mode couldn't be met";

// 戻りの形はモデルで違う。llama 系は response、gemma・qwen・deepseek は OpenAI 形式の choices に入る。
const workersAiOutputSchema = z.union([
  z
    .object({ response: z.union([z.string(), z.record(z.string(), z.unknown())]) })
    .transform((value) => value.response),
  z
    .object({
      choices: z.tuple(
        [z.object({ message: z.object({ content: z.string() }) })],
        z.unknown(),
      ),
    })
    .transform((value) => value.choices[0].message.content),
]);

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
): StructuredGenerator {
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
          max_tokens: WORKERS_AI_MAX_TOKENS,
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
  const parsed = workersAiOutputSchema.safeParse(raw);
  if (!parsed.success) {
    return null;
  }
  return typeof parsed.data === "string"
    ? parsed.data
    : JSON.stringify(parsed.data);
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
