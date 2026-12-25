import { TEST_FILE } from "../../../shapes/next-modules.ts";
import type { ContentMessage, ContentProfile } from "../../../shapes/shape.ts";
import { ts } from "../../../tools/typescript.ts";
import type { Finding } from "../finding.ts";

export function message(profile: ContentProfile, key: ContentMessage, values: Record<string, string> = {}): string {
  return profile.messages[key].replace(/\{(\w+)\}/g, (placeholder, name: string) => values[name] ?? placeholder);
}

/** The test-determinism advice of a shape whose profile gives none: tests sit beside the code they cover. */
const COLOCATED_SETUP = "needs a seed, frozen clock or mock in this colocated test file; keep test setup beside the code it covers.";
const seedMarkers = ["useFakeTimers", "setSystemTime", "mock.timers", "mockImplementation", "seed(", "fc.assert", "fc.property"];

function property(node: ts.Node): { object: ts.Expression; name: string } | undefined {
  if (ts.isPropertyAccessExpression(node)) return { object: node.expression, name: node.name.text };
  if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression)) return { object: node.expression, name: node.argumentExpression.text };
  return undefined;
}

function isName(node: ts.Node, name: string): boolean {
  return ts.isIdentifier(node) && node.text === name;
}

function nondeterminism(node: ts.Node): string | undefined {
  if (ts.isNewExpression(node) && isName(node.expression, "Date") && (node.arguments?.length ?? 0) === 0) return "new Date()";
  if (!ts.isCallExpression(node)) return undefined;
  if (isName(node.expression, "fetch")) return "fetch()";
  const call = property(node.expression);
  if (call && isName(call.object, "Date") && call.name === "now") return "Date.now()";
  if (call && isName(call.object, "Math") && call.name === "random") return "Math.random()";
  return undefined;
}

function rawError(node: ts.Node): boolean {
  if (!ts.isIdentifier(node)) return false;
  if (["error", "err", "e"].includes(node.text)) return true;
  for (let parent: ts.Node | undefined = node.parent; parent; parent = parent.parent) {
    if (ts.isCatchClause(parent) && parent.variableDeclaration && isName(parent.variableDeclaration.name, node.text)) return true;
  }
  return false;
}

/**
 * A read Next inlines at build time: `process.env.NEXT_PUBLIC_*` in a profile that allows it, or
 * `process.env.NEXT_RUNTIME` in `instrumentation.ts`, where Next's guide checks it so the edge build skips Node code.
 */
function isPublicRead(profile: ContentProfile, env: ts.Node, path: string): boolean {
  const name = property(env.parent)?.name;
  if (name === "NEXT_RUNTIME" && /(?:^|\/)instrumentation\.ts$/.test(path)) return true;
  return profile.publicEnvAllowed === true && name?.startsWith("NEXT_PUBLIC_") === true;
}

/** Rules on single expressions: reads of process.env, raw error text and nondeterminism in a unit test. */
export function expressionFindings(file: string, path: string, profile: ContentProfile | undefined, source: ts.SourceFile): Finding[] {
  const findings: Finding[] = [];
  const add = (rule: string, message: string, node: ts.Node): void => {
    findings.push({ rule, file, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, message });
  };
  const checkEnvironment = profile?.envScope?.test(path) === true && path !== profile.envFile && profile.envAllowed?.test(path) !== true;
  const checkErrors = !TEST_FILE.test(path) && profile?.errorScope?.test(path) === true;
  const integration = profile?.integrationTests?.test(path) === true;
  const checkDeterminism = TEST_FILE.test(file) && !integration && !seedMarkers.some((marker) => source.text.includes(marker));
  const visit = (node: ts.Node): void => {
    const access = property(node);
    if (profile && checkEnvironment && access?.name === "env" && isName(access.object, "process") && !isPublicRead(profile, node, path)) {
      add("env-access", message(profile, "envAccess"), node);
    }
    const errorString = ts.isCallExpression(node) && isName(node.expression, "String") && node.arguments.some(rawError);
    if (profile && checkErrors && ((access && rawError(access.object) && ["message", "stack"].includes(access.name)) || errorString)) {
      add("error-text", message(profile, "errorText"), node);
    }
    const leak = checkDeterminism ? nondeterminism(node) : undefined;
    if (leak) add("test-determinism", `${leak} ${profile?.messages.testDeterminism ?? COLOCATED_SETUP}`, node);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return findings;
}
