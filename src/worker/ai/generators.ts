import type { GenerationRuntime } from "../env";
import { claudeGeneratorFromApiKey } from "./claude";
import { geminiGeneratorFromApiKey } from "./gemini";
import type { StructuredGenerator } from "./model-output";
import { workersAiGenerator, type WorkersAiBinding } from "./workers-ai";

export function generatorFor(
  runtime: GenerationRuntime,
  binding: WorkersAiBinding,
): StructuredGenerator {
  switch (runtime.provider) {
    case "workers-ai":
      return workersAiGenerator(binding);
    case "claude":
      return claudeGeneratorFromApiKey(runtime.apiKey, runtime.effort);
    case "gemini":
      return geminiGeneratorFromApiKey(runtime.apiKey);
    default: {
      const unreachable: never = runtime;
      return unreachable;
    }
  }
}
