import type { GenerationRuntime } from "../env";
import { geminiGeneratorFromApiKey } from "./gemini";
import type { StructuredGenerator } from "./model-output";
import {
  WORKERS_AI_SPLIT_MAX_TOKENS,
  workersAiGenerator,
  type WorkersAiBinding,
} from "./workers-ai";

export type Generators = {
  generator: StructuredGenerator;
  splitGenerator: StructuredGenerator;
};

export function generatorsFor(
  runtime: GenerationRuntime,
  binding: WorkersAiBinding,
): Generators {
  switch (runtime.provider) {
    case "workers-ai":
      return {
        generator: workersAiGenerator(binding),
        splitGenerator: workersAiGenerator(binding, {
          maxTokens: WORKERS_AI_SPLIT_MAX_TOKENS,
        }),
      };
    case "gemini": {
      const generator = geminiGeneratorFromApiKey(runtime.apiKey);
      return { generator, splitGenerator: generator };
    }
    default: {
      const unreachable: never = runtime;
      return unreachable;
    }
  }
}
