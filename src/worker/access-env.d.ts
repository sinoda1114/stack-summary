// GEMINI_API_KEY は、GENERATION_PROVIDER が "gemini" のときだけ要る secret で、wrangler.jsonc の必須に入れないので、型だけここで足す。
// CLAUDE は federated_credentials の束ね。識別子を手元の .env.local から足すので（vite.config.ts）、型だけここで足す。
// ACCESS_* はダッシュボード var。wrangler.jsonc の vars に置くと deploy で上書きされるので、型だけここで足す。
interface Env {
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  CLAUDE?: AnthropicCredentialBinding;
  GEMINI_API_KEY?: string;
}

declare namespace Cloudflare {
  interface Env {
    ACCESS_TEAM_DOMAIN: string;
    ACCESS_AUD: string;
    CLAUDE?: AnthropicCredentialBinding;
    GEMINI_API_KEY?: string;
  }
}
