import { TEST_FILE } from "../../../shapes/next-modules.ts";
import { ts } from "../../../tools/typescript.ts";
import type { Finding } from "../finding.ts";
import { commentsOf } from "../inline-disable.ts";

const PROCESS_REFERENCE = /(?:docs\/superpowers|docs\/plans|\.superpowers)\/|\b(?:spec line|ruling|review round|finding) \d+\b|\btask \d+:/i;
const PROCESS_MESSAGE = "Comments say why the code is this way; the history of the work (plan, task, review round) belongs in the commit or the plan.";
const SWALLOWED_MESSAGE = "This catch drops the error. Log it, rethrow it, or say in a comment inside the block why dropping it is right.";

function catchClauses(node: ts.Node): ts.CatchClause[] {
  const nested: ts.CatchClause[] = [];
  ts.forEachChild(node, (child) => void nested.push(...catchClauses(child)));
  return ts.isCatchClause(node) ? [node, ...nested] : nested;
}

/**
 * `state.error`, `{ error: null }`, `<Alert error="…" />` and `const { error: e } = state` name a property; the
 * shorthand `{ error }` still reads the binding.
 */
const namesProperty = (node: ts.Identifier): boolean =>
  ((ts.isPropertyAccessExpression(node.parent) || ts.isPropertyAssignment(node.parent) || ts.isJsxAttribute(node.parent)) && node.parent.name === node) ||
  (ts.isBindingElement(node.parent) && node.parent.propertyName === node);

/** A destructured binding counts as read: taking a part of the error is handling it. */
function readsOrThrows(node: ts.Node, binding: ts.BindingName | undefined): boolean {
  if (ts.isThrowStatement(node) || (binding !== undefined && !ts.isIdentifier(binding))) return true;
  if (binding !== undefined && ts.isIdentifier(node) && node !== binding && node.text === binding.text && !namesProperty(node)) return true;
  return ts.forEachChild(node, (child) => readsOrThrows(child, binding)) === true;
}

/** Comments that cite the plan, a task or a review round, and catch blocks that drop the error without a word. */
export function sourceSmells(file: string, source: ts.SourceFile): Finding[] {
  if (TEST_FILE.test(file)) return [];
  const comments = commentsOf(source);
  const line = (pos: number): number => source.getLineAndCharacterOfPosition(pos).line + 1;
  const explained = ({ block }: ts.CatchClause): boolean => comments.some(({ pos }) => pos > block.getStart(source) && pos < block.end);
  const swallowed = catchClauses(source).filter((clause) => !explained(clause) && !readsOrThrows(clause.block, clause.variableDeclaration?.name));
  return [
    ...comments
      .filter(({ text }) => PROCESS_REFERENCE.test(text))
      .map(({ pos }) => ({ rule: "process-comment", file, line: line(pos), message: PROCESS_MESSAGE })),
    ...swallowed.map((clause) => ({ rule: "swallowed-error", file, line: line(clause.getStart(source)), message: SWALLOWED_MESSAGE })),
  ];
}
