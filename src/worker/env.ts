import { CLAUDE_EFFORTS, type ClaudeEffort } from "./ai/claude";

export type ImportTextProblem = "empty" | "too_long";

export function importTextProblem(
  text: string,
  maxChars: number,
): ImportTextProblem | null {
  if (text.trim().length === 0) {
    return "empty";
  }
  if (text.length > maxChars) {
    return "too_long";
  }
  return null;
}

type GenerationSettings = {
  modelLight: string;
  modelHeavy: string;
  importMaxChars: number;
};

export type GenerationRuntime =
  | (GenerationSettings & { provider: "workers-ai" })
  | (GenerationSettings & {
      provider: "claude";
      apiKey: string;
      effort: ClaudeEffort;
    })
  | (GenerationSettings & { provider: "gemini"; apiKey: string });

export function readGenerationRuntime(env: {
  GENERATION_PROVIDER: string;
  WORKERS_AI_MODEL_LIGHT: string;
  WORKERS_AI_MODEL_HEAVY: string;
  CLAUDE_MODEL_LIGHT: string;
  CLAUDE_MODEL_HEAVY: string;
  CLAUDE_EFFORT: string;
  ANTHROPIC_API_KEY?: string;
  GEMINI_MODEL_LIGHT: string;
  GEMINI_MODEL_HEAVY: string;
  GEMINI_API_KEY?: string;
  IMPORT_MAX_CHARS: string;
}): GenerationRuntime | null {
  const importMaxChars = readPositiveInteger(env.IMPORT_MAX_CHARS);
  if (importMaxChars === null) {
    return null;
  }
  switch (env.GENERATION_PROVIDER.trim()) {
    case "workers-ai": {
      const models = readModels(
        env.WORKERS_AI_MODEL_LIGHT,
        env.WORKERS_AI_MODEL_HEAVY,
      );
      return models === null
        ? null
        : { provider: "workers-ai", ...models, importMaxChars };
    }
    case "claude": {
      const models = readModels(env.CLAUDE_MODEL_LIGHT, env.CLAUDE_MODEL_HEAVY);
      const apiKey = env.ANTHROPIC_API_KEY?.trim() ?? "";
      const effort = CLAUDE_EFFORTS.find((item) => item === env.CLAUDE_EFFORT.trim());
      return models === null || apiKey.length === 0 || effort === undefined
        ? null
        : { provider: "claude", apiKey, effort, ...models, importMaxChars };
    }
    case "gemini": {
      const models = readModels(env.GEMINI_MODEL_LIGHT, env.GEMINI_MODEL_HEAVY);
      const apiKey = env.GEMINI_API_KEY?.trim() ?? "";
      return models === null || apiKey.length === 0
        ? null
        : { provider: "gemini", apiKey, ...models, importMaxChars };
    }
    default:
      return null;
  }
}

function readModels(
  light: string,
  heavy: string,
): { modelLight: string; modelHeavy: string } | null {
  const modelLight = light.trim();
  const modelHeavy = heavy.trim();
  if (modelLight.length === 0 || modelHeavy.length === 0) {
    return null;
  }
  return { modelLight, modelHeavy };
}

function readPositiveInteger(value: string): number | null {
  const text = value.trim();
  if (!/^[1-9][0-9]*$/.test(text)) {
    return null;
  }
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) ? parsed : null;
}
