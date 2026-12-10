import { builtinModules } from "node:module";
import { posix } from "node:path";
import type ts from "typescript";
import { importAdvice, specifierOf } from "../node/source-rules.ts";
import type { SourceFinding } from "../shape.ts";

export const CLIENT_SERVER_LAYOUT = "(client-server layout)";
type Compiler = typeof ts;

const JUDGED = /^(?:src|test)\//;
/** The folder delivered as it is, to the server and to the user's computer, without node_modules. */
const DELIVERED = /^src\//;
/** A program's entry: a file at the top of its side. */
const ENTRY = /^src\/(client|server)\/[^/]+\.ts$/;

/** Node's type stripping drops only `import type` and `export type ... from`; `import { type X }` stays as `import {}` and loads the package. */
function isErased(ts: Compiler, node: ts.Node): boolean {
  if (ts.isExportDeclaration(node)) return node.isTypeOnly;
  return ts.isImportDeclaration(node) && node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
}

function packageAdvice(specifier: string): string {
  if (builtinModules.includes(specifier)) return `Import the built-in as node:${specifier}`;
  return `Import only relative .ts files and node: built-ins here: src/ is delivered without node_modules; a package's types may come in with import type`;
}

/** An entry imports its own side and src/shared/: no other entry, not the other side, and nothing outside src/, such as test code. */
function entryImport(target: string, side: string, report: (message: string) => void): void {
  if (ENTRY.test(target)) report(`An entry imports no other entry: move the start-up code they share into src/${side}/app/`);
  const other = /^src\/(client|server)\//.exec(target)?.[1];
  if (other !== undefined && other !== side) {
    report(`An entry runs one program: import src/${side}/ and src/shared/, not src/${other}/; move what both sides use into src/shared/`);
  } else if (other === undefined && !target.startsWith("src/shared/")) {
    report(`An entry imports only src/${side}/ and src/shared/, the folders delivered with it: move the code it needs into src/${side}/app/`);
  }
}

/**
 * The rules only this shape has, in src/ and test/: relative imports name their .ts file, "server-only" is reported,
 * an entry at a side's top imports its own side and src/shared/ only, and src/ imports no package at run time.
 */
export function clientServerSourceRules(path: string, source: ts.SourceFile, ts: Compiler): SourceFinding[] {
  const findings: SourceFinding[] = [];
  if (!JUDGED.test(path)) return findings;
  const add = (rule: string, node: ts.Node, message: string): void => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    findings.push({ rule, line, message: `${message} ${CLIENT_SERVER_LAYOUT}` });
  };
  const side = ENTRY.exec(path)?.[1];
  const visit = (node: ts.Node): void => {
    const specifier = specifierOf(ts, node);
    const text = specifier?.text ?? "";
    if (specifier !== undefined && text === "server-only") {
      add("server-only", specifier, 'Remove "server-only": it is a Next.js package, and neither program has a client bundle');
    } else if (specifier !== undefined && text.startsWith(".")) {
      const advice = importAdvice(text);
      if (advice !== undefined) add("node-import", specifier, advice);
      if (side !== undefined) entryImport(posix.join(posix.dirname(path), text), side, (message) => add("entry-side", specifier, message));
    } else if (specifier !== undefined && DELIVERED.test(path) && !text.startsWith("node:") && !isErased(ts, node)) {
      add("runtime-package", specifier, packageAdvice(text));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return findings;
}
