import Anthropic from "@anthropic-ai/sdk";
import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import {
  InvalidModelOutput,
  type StructuredGenerateRequest,
  type StructuredGenerator,
} from "./model-output";

export const CLAUDE_EFFORTS = ["low", "medium", "high"] as const;
export type ClaudeEffort = (typeof CLAUDE_EFFORTS)[number];

// 考える分も max_tokens に入る。
const CLAUDE_MAX_TOKENS = 16000;

// SDK の既定は 10 分で、画面の問い合わせには長すぎる。
const CLAUDE_TIMEOUT_MS = 120_000;

type CreateMessage = (
  params: Anthropic.MessageCreateParamsNonStreaming,
) => Promise<Pick<Anthropic.Message, "content" | "stop_reason">>;

export function claudeGenerator(
  createMessage: CreateMessage,
  effort: ClaudeEffort,
): StructuredGenerator {
  return {
    async generate(request: StructuredGenerateRequest): Promise<string> {
      const message = await createMessage({
        model: request.model,
        max_tokens: CLAUDE_MAX_TOKENS,
        system: request.system,
        messages: [{ role: "user", content: request.contents }],
        output_config: {
          effort,
          format: {
            type: "json_schema",
            schema: transformJSONSchema(request.responseJsonSchema),
          },
        },
      });
      // 途中で切れた出力、断られた出力、形に合わなかった出力は読まない。
      if (message.stop_reason !== "end_turn") {
        throw new InvalidModelOutput(
          `モデルの出力が途中で終わりました(${message.stop_reason})`,
        );
      }
      const text = message.content.filter((block) => block.type === "text").at(-1)?.text;
      if (text === undefined || text.length === 0) {
        throw new InvalidModelOutput("モデルの出力が空です");
      }
      return text;
    },
  };
}

export function claudeGeneratorFromApiKey(
  apiKey: string,
  effort: ClaudeEffort,
): StructuredGenerator {
  const client = new Anthropic({ apiKey, timeout: CLAUDE_TIMEOUT_MS });
  return claudeGenerator((params) => client.messages.create(params), effort);
}
