import { posix } from "node:path";
import type ts from "typescript";
import { TEST_FILE, type SourceFinding } from "../shape.ts";
import { specifierOf } from "./boundary.ts";
import { declaredNames, erasedType, isGlobalValue, isRequire, POCKETBASE_LAYOUT as LAYOUT } from "./source-rules.ts";

type Compiler = typeof ts;

const MODULE_FILE = /^pb_hooks\/modules\/([^/]+)\//;
const PUBLIC_ENTRY = /^pb_hooks\/modules\/[^/]+(?:\/index(?:\.[jt]s)?)?$/;
const FIXTURE = /\.fixture(?:\.[jt]s)?$/;
const TEST_TARGET = /\.(?:test|fixture)(?:\.[jt]s)?$/;
const ENTRY_FILE = /^pb_hooks\/[^/]+\.pb\.ts$/;
const DATA_FILE = /^pb_hooks\/modules\/[^/]+\/data\//;
const DOMAIN_FILE = /^pb_hooks\/modules\/[^/]+\/domain\//;

const PUBLIC_API = `Require a module through its index.js, as in \`\${__hooks}/modules/<module>/index.js\`; keep a module's other files to the module itself ${LAYOUT}.`;
const OUTSIDE_API = `Outside pb_hooks/, reach a module only through its index, as in \`import type { Note } from "../pb_hooks/modules/<module>/index.js"\`; a value the app and a module both need goes in shared/<name>.ts ${LAYOUT}.`;
const LIB_NOT_MODULES = `pb_hooks/lib/ holds the helpers every module uses and requires no module; code that needs a module belongs in pb_hooks/modules/<module>/ ${LAYOUT}.`;
const ENTRY_REQUIRE = `Require from an entry through the hooks folder, as in \`\${__hooks}/modules/<module>/index.js\`: PocketBase resolves a relative path from the folder it was started in, not from the entry ${LAYOUT}.`;
const TEST_ONLY = "Only test code loads a test, a fixture or a file in tests/";
const NOT_TO_TEST = `${TEST_ONLY}: move the value production needs into the module's domain/ or data/, as in pb_hooks/modules/<module>/domain/<name>.ts ${LAYOUT}.`;
const NOT_TO_TEST_LIB = `${TEST_ONLY}: move the helper production needs into pb_hooks/lib/<name>.ts, which an entry requires as \`\${__hooks}/lib/<name>.js\` ${LAYOUT}.`;
const NOT_TO_TEST_SHARED = `${TEST_ONLY}: move the plain value production needs into shared/<name>.ts, which tests may load too ${LAYOUT}.`;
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

/** Whether `target` is another module's file that is neither its index nor a stand-in tests share, which pb-not-to-test judges. */
function pastPublicEntry(path: string, target: string): boolean {
  const into = MODULE_FILE.exec(`${target}/`)?.[1];
  if (into === undefined || MODULE_FILE.exec(path)?.[1] === into) return false;
  return !PUBLIC_ENTRY.test(target) && !FIXTURE.test(target);
}

/** Where a production caller at `path` can move what it loaded from test code and still load it. */
function notToTest(path: string): string {
  if (MODULE_FILE.test(path)) return NOT_TO_TEST;
  return path.startsWith("pb_hooks/") ? NOT_TO_TEST_LIB : NOT_TO_TEST_SHARED;
}

/** The rules a load of `target` from `path` breaks, each with its message. */
function targetRules(path: string, target: string, testCode: boolean): [rule: string, message: string][] {
  const broken: [string, string][] = [];
  if (pastPublicEntry(path, target)) broken.push(["module-public-api", path.startsWith("pb_hooks/") ? PUBLIC_API : OUTSIDE_API]);
  if (!testCode && (TEST_TARGET.test(target) || target.startsWith("tests/"))) broken.push(["pb-not-to-test", notToTest(path)]);
  if (path.startsWith("pb_hooks/lib/") && MODULE_FILE.test(`${target}/`)) broken.push(["lib-not-modules", LIB_NOT_MODULES]);
  return broken;
}

/**
 * The boundaries of pb_hooks/modules/: the workspace reaches a module only through its index, only test code loads a
 * test, a fixture or a file in tests/, lib/ requires no module, and a domain/ rule has no require, no PocketBase global and no data/. They
 * read require through `${__hooks}` and import() types as well as imports, since an entry names a module only there. An
 * entry's relative require is reported, since PocketBase resolves it from its working folder, not from the entry.
 */
export function pocketbaseModuleRules(path: string, source: ts.SourceFile, ts: Compiler): SourceFinding[] {
  const findings: SourceFinding[] = [];
  const add = (rule: string, node: ts.Node, message: string): void => {
    findings.push({ rule, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, message });
  };
  const testCode = TEST_FILE.test(path) || path.startsWith("tests/");
  const pureDomain = DOMAIN_FILE.test(path) && !testCode;
  const declared = declaredNames(ts, source);
  const visit = (node: ts.Node, inType: boolean): void => {
    const entryLoad = ENTRY_FILE.test(path) && isRequire(ts, node) && specifierOf(ts, node)?.startsWith(".") === true;
    if (entryLoad) add("pb-require-path", node, ENTRY_REQUIRE);
    const target = entryLoad ? undefined : targetOf(ts, node, path);
    if (target !== undefined) for (const [rule, message] of targetRules(path, target, testCode)) add(rule, node, message);
    const impure = (target !== undefined && DATA_FILE.test(target)) || isRequire(ts, node) || (!inType && isGlobalValue(ts, node, declared));
    if (pureDomain && impure) add("domain-pure", node, DOMAIN_PURE);
    ts.forEachChild(node, (child) => visit(child, inType || erasedType(ts, node, child)));
  };
  visit(source, false);
  return findings;
}
