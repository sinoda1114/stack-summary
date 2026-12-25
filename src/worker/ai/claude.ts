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

// federated_credentials の束ね。認証は Cloudflare が付けるので、Worker は鍵もトークンも持たない。
export type ClaudeApi = {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
};

export function claudeGeneratorFromBinding(
  api: ClaudeApi,
  effort: ClaudeEffort,
): StructuredGenerator {
  const client = new Anthropic({
    // SDK が値を求めるだけの置き字。束ねが取り除き、短期のトークンに置き換える。
    apiKey: "federated",
    baseURL: "https://api.anthropic.com",
    timeout: CLAUDE_TIMEOUT_MS,
    fetch: (input, init) => api.fetch(input, init),
  });
  return claudeGenerator(async (params) => {
    try {
      return await client.messages.create(params);
    } catch (error) {
      // 束ねの失敗の理由（anthropic_exchange_denied など）は cause にしか入らない。
      if (error instanceof Anthropic.APIConnectionError && error.cause instanceof Error) {
        throw error.cause;
      }
      throw error;
    }
  }, effort);
}
