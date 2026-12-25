import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    cloudflare({
      config() {
        // secrets.required があるため、vars に無い ACCESS と必須でない API キーは .dev.vars から読まれない。
        // 本番 upload に空文字を載せないよう、serve のときだけキーを足す。
        if (command !== "serve") {
          return;
        }
        return {
          vars: {
            ACCESS_TEAM_DOMAIN: "",
            ACCESS_AUD: "",
            ANTHROPIC_API_KEY: "",
            GEMINI_API_KEY: "",
          },
        };
      },
    }),
  ],
}));
