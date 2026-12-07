import { builtinModules } from "node:module";
import { posix } from "node:path";
import type ts from "typescript";
import { importAdvice, specifierOf } from "../node/source-rules.ts";
import type { SourceFinding } from "../shape.ts";

export const CLIENT_SERVER_LAYOUT = "(client-server layout)";
type Compiler = typeof ts;

const JUDGED = /^(?:bin|src|test)\//;
/** The folders delivered as they are, to the server and to the user's computer, without node_modules. */
const DELIVERED = /^(?:bin|src)\//;
const SIDE = /^src\/(client|server)\//;

/** Node's type stripping drops only `import type` and `export type ... from`; `import { type X }` stays as `import {}` and loads the package. */
function isErased(ts: Compiler, node: ts.Node): boolean {
  if (ts.isExportDeclaration(node)) return node.isTypeOnly;
  return ts.isImportDeclaration(node) && node.importClause?.phaseModifier === ts.SyntaxKind.TypeKeyword;
}

function packageAdvice(specifier: string): string {
  if (builtinModules.includes(specifier)) return `Import the built-in as node:${specifier}`;
  return `Import only relative .ts files and node: built-ins here: bin/ and src/ are delivered without node_modules; a package's types may come in with import type`;
}

/**
 * The rules only this shape has, in bin/, src/ and test/: relative imports name their .ts file, "server-only" is
 * reported, an entry in bin/ imports one side only and no test code, and the delivered folders import no package at run time.
 */
export function clientServerSourceRules(path: string, source: ts.SourceFile, ts: Compiler): SourceFinding[] {
  const findings: SourceFinding[] = [];
  if (!JUDGED.test(path)) return findings;
  const add = (rule: string, node: ts.Node, message: string): void => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;
    findings.push({ rule, line, message: `${message} ${CLIENT_SERVER_LAYOUT}` });
  };
  let side: string | undefined;
  const visit = (node: ts.Node): void => {
    const specifier = specifierOf(ts, node);
    const text = specifier?.text ?? "";
    if (specifier !== undefined && text === "server-only") {
      add("server-only", specifier, 'Remove "server-only": it is a Next.js package, and neither program has a client bundle');
    } else if (specifier !== undefined && text.startsWith(".")) {
      const advice = importAdvice(text);
      if (advice !== undefined) add("node-import", specifier, advice);
      const target = path.startsWith("bin/") ? posix.join(posix.dirname(path), text) : "";
      if (target.startsWith("bin/")) {
        add("entry-side", specifier, "An entry in bin/ imports no other entry: move the start-up code they share into src/client/ or src/server/");
      }
      if (target.startsWith("test/")) {
        add(
          "entry-side",
          specifier,
          "An entry in bin/ imports no test code: test/ is not delivered, so move the code the entry needs into src/client/ or src/server/",
        );
      }
      const reached = SIDE.exec(target)?.[1];
      side ??= reached;
      if (reached !== undefined && reached !== side) {
        add(
          "entry-side",
          specifier,
          `An entry in bin/ runs one program: import src/${side}/ or src/${reached}/, not both, and move what both use into src/shared/`,
        );
      }
    } else if (specifier !== undefined && DELIVERED.test(path) && !text.startsWith("node:") && !isErased(ts, node)) {
      add("runtime-package", specifier, packageAdvice(text));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return findings;
}
