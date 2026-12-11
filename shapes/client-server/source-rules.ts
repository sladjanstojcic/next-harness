import { posix } from "node:path";
import type ts from "typescript";
import { importAdvice, specifierOf } from "../node/source-rules.ts";
import { TEST_FILE, type SourceFinding } from "../shape.ts";

export const CLIENT_SERVER_LAYOUT = "(client-server layout)";
type Compiler = typeof ts;

/** A program's entry: a file at the top of its side that is not test code. */
const isEntry = (path: string): boolean => /^src\/(?:client|server)\/[^/]+\.ts$/.test(path) && !TEST_FILE.test(path);
/** Node applies no tsconfig paths, and this layout maps no package.json imports. */
const ALIAS = /^(?:#|@\/)/;

/** An entry imports its own side and src/shared/: no other entry, not the other side, and nothing outside src/. */
function entryImport(target: string, side: string, report: (message: string) => void): void {
  if (isEntry(target)) report(`An entry imports no other entry: move the start-up code they share into src/${side}/app/`);
  const other = /^src\/(client|server)\//.exec(target)?.[1];
  if (other !== undefined && other !== side) {
    report(`An entry runs one program: import src/${side}/ and src/shared/, not src/${other}/; move what both sides use into src/shared/`);
  } else if (other === undefined && !target.startsWith("src/shared/")) {
    report(`An entry imports only src/${side}/ and src/shared/, the folders delivered with it: move the code it needs into src/${side}/app/`);
  }
}

/**
 * The rules only this shape has, in src/: relative imports name their .ts file, an alias is sent to a relative import,
 * "server-only" is reported, and an entry at a side's top imports its own side and src/shared/ only.
 */
export function clientServerSourceRules(path: string, source: ts.SourceFile, ts: Compiler): SourceFinding[] {
  const findings: SourceFinding[] = [];
  if (!path.startsWith("src/")) return findings;
  const add = (rule: string, node: ts.Node, message: string): void => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    findings.push({ rule, line, message: `${message} ${CLIENT_SERVER_LAYOUT}` });
  };
  const side = isEntry(path) ? /^src\/(client|server)\//.exec(path)?.[1] : undefined;
  const visit = (node: ts.Node): void => {
    const specifier = specifierOf(ts, node);
    const text = specifier?.text ?? "";
    if (specifier !== undefined && text === "server-only") {
      add("server-only", specifier, 'Remove "server-only": it is a Next.js package, and neither program has a client bundle');
    } else if (specifier !== undefined && ALIAS.test(text)) {
      add("node-import", specifier, "Import src/ code by its relative path with the .ts extension: this layout maps no #/ or @/ alias");
    } else if (specifier !== undefined && text.startsWith(".")) {
      const advice = importAdvice(text);
      if (advice !== undefined) add("node-import", specifier, advice);
      if (side !== undefined) entryImport(posix.join(posix.dirname(path), text), side, (message) => add("entry-side", specifier, message));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return findings;
}
