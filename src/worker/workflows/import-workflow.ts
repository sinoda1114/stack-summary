import {
  WorkflowEntrypoint,
  type WorkflowEvent,
  type WorkflowStep,
} from "cloudflare:workers";
import { choiceClassifier } from "../ai/choice-classifier";
import { clefBinding, clefDecider } from "../ai/clef";
import { clefClassifier } from "../ai/clef-classifier";
import { clefRelationJudge } from "../ai/relation-judge";
import { nearTechMatcher } from "../ai/clef-name-match";
import { generatorFor } from "../ai/generators";
import { workersAiBinding } from "../ai/workers-ai";
import { readGenerationRuntime } from "../env";
import { IMPORT_STEP_RETRY, failImport } from "./import-steps";
import { executeImport, type ImportStepRunner } from "./import-run";

export type ImportWorkflowParams = {
  importId: string;
  /** 失敗した取り込みのやり直し。保存まで済んでいれば、そのメモから続ける。 */
  resume?: boolean;
};

// 仮: Cloudflare Workflows。見込む上限は 1 日 3000 ステップ、呼び出しあたり CPU 10 ミリ秒。Queues は使わない。
export class ImportWorkflow extends WorkflowEntrypoint<Env, ImportWorkflowParams> {
  override async run(
    event: WorkflowEvent<ImportWorkflowParams>,
    step: WorkflowStep,
  ): Promise<void> {
    const runtime = readGenerationRuntime(this.env);
    if (runtime === null) {
      // 起動後に設定が消えた場合も、取り込みを queued のまま残さない。
      await step.do("fail", IMPORT_STEP_RETRY, () =>
        failImport(
          { db: this.env.DB, now: new Date().toISOString() },
          event.payload.importId,
          new Error("生成の設定がありません"),
        ),
      );
      return;
    }
    const decider = clefDecider(clefBinding(this.env.AI));
    const generator = generatorFor(runtime, workersAiBinding(this.env.AI));
    await executeImport(
      step as ImportStepRunner,
      {
        db: this.env.DB,
        generator,
        modelLight: runtime.modelLight,
        modelHeavy: runtime.modelHeavy,
        now: new Date().toISOString(),
        // 測ったのは Haiku だけなので、ほかの担当では Clef のままにする(§6.7)。
        classifier:
          runtime.provider === "claude"
            ? choiceClassifier(generator, runtime.modelClassify)
            : clefClassifier(decider),
        relationJudge: clefRelationJudge(decider),
        matchNear: nearTechMatcher(decider),
      },
      event.payload.importId,
      event.payload.resume,
    );
  }
}
