import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { constants } from "node:os";

const [kind, ...args] = process.argv.slice(2);
const vitest = ["node_modules/vitest/vitest.mjs", "run"];
const commands = kind === "test"
  ? [vitest, [...vitest, "--config", "vitest.client.config.ts", ...args]]
  : [["node_modules/vite/bin/vite.js", "build", ...args]];

async function run(executable, argv) {
  return await new Promise((resolve, reject) => {
    const child = spawn(executable, argv, { stdio: "inherit" });
    const handlers = ["SIGINT", "SIGTERM", "SIGHUP"].map((signal) => {
      const forward = () => child.kill(signal);
      process.on(signal, forward);
      return [signal, forward];
    });
    child.once("error", reject);
    child.once("exit", (code, signal) => {
      for (const [name, forward] of handlers) process.off(name, forward);
      resolve(code ?? 128 + constants.signals[signal]);
    });
  });
}

if (kind !== "test" && kind !== "build") {
  console.error("usage: local-job.mjs {test|build} [arguments...]");
  process.exitCode = 2;
} else if (process.platform === "darwin") {
  const gate = fileURLToPath(new URL("./local-job.py", import.meta.url));
  process.exitCode = await run("python3", [gate, kind, JSON.stringify(commands.map(
    (command) => [process.execPath, ...command],
  ))]);
} else {
  for (const command of commands) {
    process.exitCode = await run(process.execPath, command);
    if (process.exitCode) break;
  }
}
