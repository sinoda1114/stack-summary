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

export type GeminiRuntime = {
  modelLight: string;
  modelHeavy: string;
  importMaxChars: number;
};

export function readGeminiRuntime(env: {
  GEMINI_MODEL_LIGHT: string;
  GEMINI_MODEL_HEAVY: string;
  IMPORT_MAX_CHARS: string;
}): GeminiRuntime | null {
  const modelLight = env.GEMINI_MODEL_LIGHT.trim();
  const modelHeavy = env.GEMINI_MODEL_HEAVY.trim();
  const maxCharsText = env.IMPORT_MAX_CHARS.trim();
  if (
    modelLight.length === 0 ||
    modelHeavy.length === 0 ||
    !/^[1-9][0-9]*$/.test(maxCharsText)
  ) {
    return null;
  }
  const importMaxChars = Number(maxCharsText);
  if (!Number.isSafeInteger(importMaxChars)) {
    return null;
  }
  return { modelLight, modelHeavy, importMaxChars };
}
