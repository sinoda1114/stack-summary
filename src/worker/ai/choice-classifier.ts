import { classificationChoices, proposalFromChoice } from "./classification-choices";
import type { Classifier } from "./classifier";
import { generateValidated, type StructuredGenerator } from "./model-output";
import {
  CLASSIFY_CHOICE_PROMPT_VERSION,
  classifyChoiceContents,
  classifyChoiceSchema,
  classifyChoiceSystemPrompt,
} from "./prompts/classify-choice.v1";

/** 生成モデルに、渡した分類から 1 つ選ばせる。選択肢は Clef と同じ。 */
export function choiceClassifier(generator: StructuredGenerator, model: string): Classifier {
  return {
    version: `${CLASSIFY_CHOICE_PROMPT_VERSION}/${model}`,
    async classify(input) {
      const choices = classificationChoices(input);
      if (choices === null) {
        return { categoryId: null, subcategories: [], confidence: 0 };
      }
      const output = await generateValidated(
        generator,
        {
          model,
          system: classifyChoiceSystemPrompt,
          contents: classifyChoiceContents(input.tech, choices),
        },
        classifyChoiceSchema(choices),
      );
      // このモデルは確信度を返さない。分類を拒む条件にも使っていない(§6.7)。
      return proposalFromChoice(input, output.choice, 1);
    },
  };
}
