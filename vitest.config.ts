import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

process.env.OWNER_EMAIL ??= "owner@example.com";

const TEAM_DOMAIN = "https://team.cloudflareaccess.com";
const AUDIENCE = "test-aud";
const OWNER_EMAIL = "owner@example.com";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => {
      const migrations = await readD1Migrations("migrations");
      return {
        // Workers AI は手元の模擬が無い。テストは決定器を差し込むので、遠隔の束ねは開かない。
        remoteBindings: false,
        wrangler: { configPath: "./wrangler.jsonc" },
        miniflare: {
          // 既存データのある DB に、後からマイグレーションを当てる確認に使う。
          d1Databases: { UPGRADE_DB: "upgrade" },
          bindings: {
            ACCESS_TEAM_DOMAIN: TEAM_DOMAIN,
            ACCESS_AUD: AUDIENCE,
            OWNER_EMAIL,
            APP_ORIGIN: "https://stack.example.com",
            GENERATION_PROVIDER: "workers-ai",
            WORKERS_AI_MODEL_LIGHT: "test-model-light",
            WORKERS_AI_MODEL_HEAVY: "test-model-heavy",
            IMPORT_MAX_CHARS: "50000",
            TEST_MIGRATIONS: migrations,
          },
        },
      };
    }),
  ],
  test: {
    maxWorkers: 2,
    setupFiles: ["./test/apply-migrations.ts"],
    include: ["test/worker/**/*.ts"],
  },
});
