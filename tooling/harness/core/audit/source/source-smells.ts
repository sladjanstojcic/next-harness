import { TEST_FILE } from "../../../shapes/next-modules.ts";
import type { ts } from "../../../tools/typescript.ts";
import type { Finding } from "../finding.ts";
import { commentsOf } from "../inline-disable.ts";

const PROCESS_REFERENCE = /(?:docs\/superpowers|docs\/plans|\.superpowers)\/|\b(?:spec line|ruling|review round|finding) \d+\b|\btask \d+:/i;
const PROCESS_MESSAGE = "Comments say why the code is this way; the history of the work (plan, task, review round) belongs in the commit or the plan.";

/** Comments that cite the plan, a task or a review round, which say nothing to a reader of the code. */
export function sourceSmells(file: string, source: ts.SourceFile): Finding[] {
  if (TEST_FILE.test(file)) return [];
  return commentsOf(source)
    .filter(({ text }) => PROCESS_REFERENCE.test(text))
    .map(({ pos }) => ({ rule: "process-comment", file, line: source.getLineAndCharacterOfPosition(pos).line + 1, message: PROCESS_MESSAGE }));
}
