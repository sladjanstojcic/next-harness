import { posix } from "node:path";
import type ts from "typescript";
import { TEST_FILE, type SourceFinding } from "../shape.ts";
import { specifierOf } from "./boundary.ts";
import { isGlobalValue, isRequire, POCKETBASE_LAYOUT as LAYOUT } from "./source-rules.ts";

type Compiler = typeof ts;

const MODULE_FILE = /^pb_hooks\/modules\/([^/]+)\//;
const PUBLIC_ENTRY = /^pb_hooks\/modules\/[^/]+(?:\/index(?:\.[jt]s)?)?$/;
const FIXTURE = /\.fixture(?:\.[jt]s)?$/;
const DATA_FILE = /^pb_hooks\/modules\/[^/]+\/data\//;
const DOMAIN_FILE = /^pb_hooks\/modules\/[^/]+\/domain\//;

const PUBLIC_API = `Require a module through its index.js, as in \`\${__hooks}/modules/<module>/index.js\`; keep a module's other files to the module itself ${LAYOUT}.`;
const LIB_NOT_MODULES = `pb_hooks/lib/ holds the helpers every module uses and requires no module; code that needs a module belongs in pb_hooks/modules/<module>/ ${LAYOUT}.`;
const DOMAIN_PURE = `Keep a module's domain/ rule plain TypeScript: require, PocketBase globals ($app, $http, $os and the rest) and the module's data/ belong in data/ or handlers.ts ${LAYOUT}.`;

/** A require through the hooks folder's absolute path, `${__hooks}/<rest>`, as the folder path it names. */
function hooksPath(ts: Compiler, node: ts.Node): string | undefined {
  if (!isRequire(ts, node) || !ts.isCallExpression(node)) return undefined;
  const [argument] = node.arguments;
  if (argument === undefined || !ts.isTemplateExpression(argument) || argument.head.text !== "" || argument.templateSpans.length !== 1) return undefined;
  const [span] = argument.templateSpans;
  return span !== undefined && ts.isIdentifier(span.expression) && span.expression.text === "__hooks" ? posix.join("pb_hooks", span.literal.text) : undefined;
}

/** The workspace path a node loads: a relative specifier from the file's folder, or a require through `__hooks`. */
function targetOf(ts: Compiler, node: ts.Node, path: string): string | undefined {
  const specifier = specifierOf(ts, node);
  if (specifier === undefined) return hooksPath(ts, node);
  return specifier.startsWith(".") ? posix.join(posix.dirname(path), specifier) : undefined;
}

/** Whether `target` is another module's file that is neither its index nor a stand-in tests share. */
function pastPublicEntry(path: string, target: string): boolean {
  const into = MODULE_FILE.exec(`${target}/`)?.[1];
  if (into === undefined || MODULE_FILE.exec(path)?.[1] === into) return false;
  return !PUBLIC_ENTRY.test(target) && !FIXTURE.test(target);
}

/**
 * The boundaries of pb_hooks/modules/: a module is reached only through its index, lib/ requires no module, and a
 * domain/ rule has no require, no PocketBase global and no data/. They read require through `${__hooks}` and import()
 * types as well as imports, since an entry names a module only there.
 */
export function pocketbaseModuleRules(path: string, source: ts.SourceFile, ts: Compiler): SourceFinding[] {
  if (!path.startsWith("pb_hooks/")) return [];
  const findings: SourceFinding[] = [];
  const add = (rule: string, node: ts.Node, message: string): void => {
    findings.push({ rule, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, message });
  };
  const pureDomain = DOMAIN_FILE.test(path) && !TEST_FILE.test(path);
  const visit = (node: ts.Node): void => {
    const target = targetOf(ts, node, path);
    if (target !== undefined && pastPublicEntry(path, target)) add("module-public-api", node, PUBLIC_API);
    if (target !== undefined && path.startsWith("pb_hooks/lib/") && MODULE_FILE.test(`${target}/`)) add("lib-not-modules", node, LIB_NOT_MODULES);
    const impure = (target !== undefined && DATA_FILE.test(target)) || isRequire(ts, node) || (!ts.isTypeNode(node) && isGlobalValue(ts, node));
    if (pureDomain && impure) add("domain-pure", node, DOMAIN_PURE);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return findings;
}
