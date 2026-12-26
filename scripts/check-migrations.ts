import { spawnSync } from "node:child_process";

// 引数を渡すと、本番ではなく手元の D1 を見る（例: --local --persist-to <dir>）。
const target = process.argv.length > 2 ? process.argv.slice(2) : ["--remote"];
const { status, stdout } = spawnSync(
  process.execPath,
  ["node_modules/wrangler/bin/wrangler.js", "d1", "migrations", "list", "DB", "--config", "wrangler.jsonc", ...target],
  { encoding: "utf8", stdio: ["inherit", "pipe", "inherit"] },
);

// 未適用があっても終了コードは 0 なので、文で見分ける。一覧を読めないときも止める。
if (status !== 0 || !stdout.includes("No migrations to apply")) {
  console.error(stdout ?? "");
  console.error(
    "未適用の migration があるか、一覧を読めなかったので、deploy を止めました。\n" +
      "未適用のものは、先に npx wrangler d1 migrations apply DB --remote で適用してください。\n" +
      "Cloudflare にログインしていなければ、先に npx wrangler login を実行してください。",
  );
  process.exitCode = 1;
}
