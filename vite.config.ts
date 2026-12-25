import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ command, mode }) => ({
  plugins: [
    react(),
    cloudflare({
      config(worker) {
        const serving = command === "serve";
        const claude = claudeCredential(mode, serving);
        // 識別子を忘れたまま本番へ出すと、取り込みと問い合わせが止まる。CI は deploy しないので通す。
        if (
          claude === null &&
          !serving &&
          worker.vars?.GENERATION_PROVIDER === "claude" &&
          !process.env.CI
        ) {
          throw new Error(
            ".env.local に CLAUDE_ORGANIZATION_ID と CLAUDE_FEDERATION_RULE_ID が要ります（docs/02_SPECIFICATION.md §6.8）",
          );
        }
        return {
          ...(claude === null ? {} : { federated_credentials: [claude] }),
          // secrets.required があるため、vars に無い ACCESS と必須でない API キーは .dev.vars から読まれない。
          // 本番 upload に空文字を載せないよう、serve のときだけキーを足す。
          ...(serving
            ? { vars: { ACCESS_TEAM_DOMAIN: "", ACCESS_AUD: "", GEMINI_API_KEY: "" } }
            : {}),
        };
      },
    }),
  ],
}));

// 組織と規則の識別子は公開リポジトリに書かず、手元の .env.local から読む。
function claudeCredential(mode: string, remote: boolean) {
  const env = loadEnv(mode, process.cwd(), "CLAUDE_");
  const organizationId = env.CLAUDE_ORGANIZATION_ID;
  const ruleId = env.CLAUDE_FEDERATION_RULE_ID;
  if (!organizationId || !ruleId) {
    return null;
  }
  return {
    binding: "CLAUDE",
    provider: "anthropic" as const,
    organization_id: organizationId,
    federation_rule_id: ruleId,
    ...(env.CLAUDE_WORKSPACE_ID ? { workspace_id: env.CLAUDE_WORKSPACE_ID } : {}),
    ...(remote ? { remote: true } : {}),
  };
}
