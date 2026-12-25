import type { InquiryContext } from "../db/inquiry-context";
import {
  generateValidated,
  type StructuredGenerator,
} from "./model-output";
import {
  inquireSchema,
  inquireSystemPrompt,
  type InquireOutput,
} from "./prompts/inquire.v3";

export const EMPTY_INQUIRY_ANSWER = 
  "取り込んだメモと技術がまだありません。「取り込む」に文章を貼ると、メモと技術になります。";

export async function inquireStack(
  generator: StructuredGenerator,
  input: {
    model: string;
    question: string;
    context: InquiryContext;
  },
): Promise<InquireOutput> {
  if (input.context.memos.length === 0 && input.context.techs.length === 0) {
    return { answer: EMPTY_INQUIRY_ANSWER };
  }
  return generateValidated(
    generator,
    {
      model: input.model,
      system: inquireSystemPrompt,
      contents: JSON.stringify({
        question: input.question,
        ...input.context,
      }),
    },
    inquireSchema,
  );
}
