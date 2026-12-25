import Anthropic from "@anthropic-ai/sdk";
import { transformJSONSchema } from "@anthropic-ai/sdk/lib/transform-json-schema";
import {
  InvalidModelOutput,
  type StructuredGenerateRequest,
  type StructuredGenerator,
} from "./model-output";

// 考える分も max_tokens に入る。
const CLAUDE_MAX_TOKENS = 16000;

// medium にしても、はっきりした改善は無かった（docs/02_SPECIFICATION.md §6.8）。
const CLAUDE_EFFORT = "low";

// SDK の既定は 1 回 10 分、再試行 2 回で、画面の問い合わせには長すぎる。待つのは合わせて約 2 分まで。
const CLAUDE_TIMEOUT_MS = 60_000;
const CLAUDE_MAX_RETRIES = 1;

// binding は federated_credentials の束ね。認証は Cloudflare が付けるので、Worker は鍵もトークンも持たない。
export function claudeGenerator(binding: AnthropicCredentialBinding): StructuredGenerator {
  const client = new Anthropic({
    // SDK が値を求めるだけの置き字。束ねが取り除き、短期のトークンに置き換える。
    apiKey: "federated",
    baseURL: "https://api.anthropic.com",
    timeout: CLAUDE_TIMEOUT_MS,
    maxRetries: CLAUDE_MAX_RETRIES,
    fetch: (input, init) => binding.fetch(input, init),
  });
  return {
    async generate(request: StructuredGenerateRequest): Promise<string> {
      const message = await client.messages
        .create({
          model: request.model,
          max_tokens: CLAUDE_MAX_TOKENS,
          // 続けて呼ぶときに同じ指示を読み直す費用を減らす。分類では一覧も指示に入る(§6.7)。
          system: [{ type: "text", text: request.system, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: request.contents }],
          output_config: {
            effort: CLAUDE_EFFORT,
            format: {
              type: "json_schema",
              schema: transformJSONSchema(request.responseJsonSchema),
            },
          },
        })
        .catch(throwBindingReason);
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

// 束ねの失敗の理由（anthropic_exchange_denied など）は、SDK のエラーの cause にしか入らない。
function throwBindingReason(error: unknown): never {
  if (error instanceof Anthropic.APIConnectionError && error.cause instanceof Error) {
    throw error.cause;
  }
  throw error;
}
