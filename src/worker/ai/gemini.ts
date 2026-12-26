import { GoogleGenAI } from "@google/genai";
import {
  InvalidModelOutput,
  type StructuredGenerateRequest,
  type StructuredGenerator,
} from "./model-output";

const MEMO_DATE_PATTERN = String.raw`^\d{4}-\d{2}-\d{2}$`;

type GenerateContent = (params: {
  model: string;
  contents: string;
  config: {
    systemInstruction: string;
    responseMimeType: "application/json";
    responseJsonSchema: unknown;
  };
}) => Promise<{ text?: string }>;

export function geminiGenerator(
  generateContent: GenerateContent,
): StructuredGenerator {
  return {
    async generate(request: StructuredGenerateRequest): Promise<string> {
      const response = await generateContent({
        model: request.model,
        contents: request.contents,
        config: {
          systemInstruction: request.system,
          responseMimeType: "application/json",
          responseJsonSchema: geminiJsonSchema(request.responseJsonSchema),
        },
      });
      if (response.text === undefined || response.text.length === 0) {
        throw new InvalidModelOutput("モデルの出力が空です");
      }
      return response.text;
    },
  };
}

export function geminiGeneratorFromApiKey(apiKey: string): StructuredGenerator {
  // 既定の v1 には、設定で使う gemini-flash-latest などの別名が無い。
  const ai = new GoogleGenAI({ apiKey, apiVersion: "v1beta" });
  return geminiGenerator((params) => ai.models.generateContent(params));
}

// Gemini の JSON Schema は const と日付の pattern を受けないので、enum と format に置き換える。
export function geminiJsonSchema(node: unknown): unknown {
  if (Array.isArray(node)) {
    return node.map((item) => geminiJsonSchema(item));
  }
  if (typeof node !== "object" || node === null) {
    return node;
  }
  const record: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(node)) {
    record[key] = geminiJsonSchema(value);
  }
  if (typeof record.const === "string") {
    record.enum = [record.const];
    delete record.const;
  }
  if (record.pattern === MEMO_DATE_PATTERN) {
    delete record.pattern;
    record.format = "date";
  }
  return record;
}
