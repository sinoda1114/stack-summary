// ANTHROPIC_API_KEY と GEMINI_API_KEY は、その担当を選んだときだけ要る secret で、wrangler.jsonc の必須に入れないので、型だけここで足す。
// ACCESS_* はダッシュボード var。wrangler.jsonc の vars に置くと deploy で上書きされるので、型だけここで足す。
interface Env {
  ACCESS_TEAM_DOMAIN: string;
  ACCESS_AUD: string;
  ANTHROPIC_API_KEY?: string;
  GEMINI_API_KEY?: string;
}

declare namespace Cloudflare {
  interface Env {
    ACCESS_TEAM_DOMAIN: string;
    ACCESS_AUD: string;
    ANTHROPIC_API_KEY?: string;
    GEMINI_API_KEY?: string;
  }
}
