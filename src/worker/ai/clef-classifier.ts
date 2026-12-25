import {
  CHOICE_RULES,
  classificationChoices,
  proposalFromChoice,
} from "./classification-choices";
import type {
  ClassificationProposal,
  Classifier,
  ClassifierInput,
} from "./classifier";
import type { ClefChoiceAnswer, ClefDecideInput, ClefDecider } from "./clef";
import { InvalidModelOutput } from "./model-output";

export const CLEF_CLASSIFY_VERSION = "clef-flash.v3";

export function clefClassifier(decider: ClefDecider): Classifier {
  return {
    version: CLEF_CLASSIFY_VERSION,
    async classify(input) {
      const request = classificationRequest(input);
      if (request === null) {
        return { categoryId: null, subcategories: [], confidence: 0 };
      }
      const ask = async () => proposalFromChoices(input, (await decider.decide(request)).answers);
      // 答えが形に合わないときだけ、もう 1 回聞く。
      return ask().catch((error: unknown) => {
        if (error instanceof InvalidModelOutput) {
          return ask();
        }
        throw error;
      });
    },
  };
}

export function classificationRequest(
  input: ClassifierInput,
): ClefDecideInput | null {
  const criteria = classificationChoices(input);
  if (criteria === null) {
    return null;
  }
  return {
    state: {
      name: input.tech.name,
      context: input.tech.context,
    },
    questions: {
      subcategory: {
        type: "choice",
        instructions: `この技術の分類を、渡した選択肢から1つ選ぶ。${CHOICE_RULES}`,
        criteria,
      },
    },
  };
}

export function proposalFromChoices(
  input: ClassifierInput,
  answers: Record<string, ClefChoiceAnswer>,
): ClassificationProposal {
  const answer = answers.subcategory;
  if (answer === undefined) {
    throw new InvalidModelOutput("分類の選択肢がありません");
  }
  return proposalFromChoice(input, answer.choice, answer.confidence);
}
