import { builtinModules } from "node:module";
import { posix } from "node:path";
import type ts from "typescript";
import { importAdvice, isTypeOnlyImport, specifierOf } from "../node/source-rules.ts";
import type { SourceFinding } from "../shape.ts";

export const CLIENT_SERVER_LAYOUT = "(client-server layout)";
type Compiler = typeof ts;

const JUDGED = /^(?:bin|src|test)\//;
/** The folders delivered as they are, to the server and to the user's computer, without node_modules. */
const DELIVERED = /^(?:bin|src)\//;
const SIDE = /^src\/(client|server)\//;

function packageAdvice(specifier: string): string {
  if (builtinModules.includes(specifier)) return `Import the built-in as node:${specifier}`;
  return `Import only relative .ts files and node: built-ins here: bin/ and src/ are delivered without node_modules; a package's types may come in with import type`;
}

/**
 * The rules only this shape has, in bin/, src/ and test/: relative imports name their .ts file, "server-only" is
 * reported, an entry in bin/ imports one side only, and the delivered folders import no package at run time.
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
      const reached = path.startsWith("bin/") ? SIDE.exec(posix.join(posix.dirname(path), text))?.[1] : undefined;
      side ??= reached;
      if (reached !== undefined && reached !== side) {
        add(
          "entry-side",
          specifier,
          `An entry in bin/ runs one program: import src/${side}/ or src/${reached}/, not both, and move what both use into src/shared/`,
        );
      }
    } else if (specifier !== undefined && DELIVERED.test(path) && !text.startsWith("node:") && !isTypeOnlyImport(ts, node) && !(ts.isExportDeclaration(node) && node.isTypeOnly)) {
      add("runtime-package", specifier, packageAdvice(text));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return findings;
}
