import { existsSync, readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { workspaceOf } from "../../config.ts";
import { TEST_FILE } from "../../shapes/next-modules.ts";
import { pocketbaseBoundary } from "../../shapes/pocketbase/boundary.ts";
import type { ContentMessage, ContentProfile } from "../../shapes/shape.ts";
import { ts } from "../../tools/typescript.ts";
import { isVendoredIn, resolveHarness, type Harness } from "../path-check.ts";
import { BACKEND_PACKAGES, backendPackageFindings } from "./backend-packages.ts";
import type { Finding } from "./finding.ts";
import { inlineDisableFindings } from "./inline-disable.ts";
import { expressionFindings, message } from "./source/expression-rules.ts";
import { sourceSmells } from "./source/source-smells.ts";

export interface ContentTarget {
  file: string;
  path: string;
  profile?: ContentProfile;
  pageLines?: number;
  backendPackages?: readonly string[];
  /** The repository's pocketbase workspace folders, whose import boundary every file keeps. */
  pocketbaseWorkspaces?: readonly string[];
}

export function importTarget(node: ts.Node): string | undefined {
  if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
    return node.moduleSpecifier.text;
  }
  if (
    ts.isCallExpression(node) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === "require"))
  ) {
    const argument = node.arguments[0];
    if (argument && ts.isStringLiteral(argument)) return argument.text;
  }
  return undefined;
}

/** The longest matching alias prefix wins, so "~/config/" beats "~/" whatever the profile's key order. */
export function resolveTarget(profile: ContentProfile, file: string, target: string): string {
  const alias = Object.entries(profile.aliases)
    .filter(([prefix]) => target.startsWith(prefix))
    .sort(([a], [b]) => b.length - a.length)[0];
  if (alias !== undefined) return posix.normalize(`${alias[1]}${target.slice(alias[0].length)}`);
  if (target.startsWith(".")) return posix.normalize(posix.join(posix.dirname(file), target));
  return target;
}

/** An import erased at compile time: `import type`, or named imports that are all `type`. */
export function isTypeOnlyImport(node: ts.Node): boolean {
  if (!ts.isImportDeclaration(node) || node.importClause === undefined) return false;
  const clause = node.importClause;
  if (clause.isTypeOnly) return true;
  const bindings = clause.namedBindings;
  return (
    clause.name === undefined &&
    bindings !== undefined &&
    ts.isNamedImports(bindings) &&
    bindings.elements.length > 0 &&
    bindings.elements.every((element) => element.isTypeOnly)
  );
}

function calleeRoot(node: ts.Expression): string | undefined {
  if (ts.isIdentifier(node)) return node.text;
  if (ts.isPropertyAccessExpression(node) || ts.isCallExpression(node)) return calleeRoot(node.expression);
  return undefined;
}

interface Scanned {
  directives: { node: ts.Node; text: string }[];
  imports: { node: ts.Node; target: string; relative: boolean }[];
  hasServerOnly: boolean;
  hasBuilder: boolean;
}

function scan(profile: ContentProfile, path: string, source: ts.SourceFile): Scanned {
  const scanned: Scanned = { directives: [], imports: [], hasServerOnly: false, hasBuilder: false };
  const { directives, imports } = scanned;
  const visit = (node: ts.Node): void => {
    if (ts.isExpressionStatement(node) && ts.isStringLiteral(node.expression)) directives.push({ node, text: node.expression.text });
    const target = importTarget(node);
    if (target !== undefined) imports.push({ node, target: resolveTarget(profile, path, target), relative: target.startsWith(".") });
    if (ts.isImportDeclaration(node) && target === "server-only" && !node.importClause?.isTypeOnly) scanned.hasServerOnly = true;
    if (ts.isCallExpression(node) && profile.actionBuilders.includes(calleeRoot(node.expression) ?? "")) scanned.hasBuilder = true;
    ts.forEachChild(node, visit);
  };
  visit(source);
  return scanned;
}

function lineOf(source: ts.SourceFile, node?: ts.Node): number {
  return node ? source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1 : 1;
}

function auditDirectives({ file, path, profile }: ContentTarget, source: ts.SourceFile): Finding[] {
  if (profile === undefined) return [];
  const scanned = scan(profile, path, source);
  return [
    ...placementFindings(file, path, profile, source, scanned),
    ...clientPlacementFindings(file, path, profile, source, scanned),
    ...importFindings(file, path, profile, source, scanned),
  ];
}

/** Where the "server-only" import and the "use server" directive may stand. */
function placementFindings(
  file: string,
  path: string,
  profile: ContentProfile,
  source: ts.SourceFile,
  { directives, hasServerOnly, hasBuilder }: Scanned,
): Finding[] {
  const { findings, add } = collector(file, profile, source);
  const serverDirectives = directives.filter(({ text }) => text === "use server");
  // In a shape without actions the misplaced directive is the whole story: asking for "server-only" beside it pulls the other way.
  const standsAlone = profile.noActions === true && serverDirectives.length > 0;
  if (profile.serverFile?.test(path) && !TEST_FILE.test(path) && !hasServerOnly && !standsAlone) add("server-only", "serverOnly");
  if (profile.actionFile || profile.noActions) {
    const isAction = profile.actionFile?.test(path) ?? false;
    const invalidServer = serverDirectives.find(({ node }) => !isAction || node !== source.statements[0]);
    if (invalidServer || (isAction && (!serverDirectives.some(({ node }) => node === source.statements[0]) || !hasBuilder))) {
      add("use-server-placement", "useServer", invalidServer?.node ?? serverDirectives[0]?.node);
    }
  }
  return findings;
}

function clientPlacementFindings(file: string, path: string, profile: ContentProfile, source: ts.SourceFile, { directives }: Scanned): Finding[] {
  if (!profile.clientFile || profile.clientFile.test(path)) return [];
  return directives
    .filter(({ text }) => text === "use client")
    .map(({ node }) => ({ file, rule: "use-client-placement", line: lineOf(source, node), message: message(profile, "useClient") }));
}

/** The findings of one file, and how to add one with its line and its profile's message. */
function collector(
  file: string,
  profile: ContentProfile,
  source: ts.SourceFile,
): { findings: Finding[]; add: (rule: string, key: ContentMessage, node?: ts.Node) => void } {
  const findings: Finding[] = [];
  const add = (rule: string, key: ContentMessage, node?: ts.Node): void => {
    findings.push({ file, rule, line: lineOf(source, node), message: message(profile, key) });
  };
  return { findings, add };
}

function importFindings(file: string, path: string, profile: ContentProfile, source: ts.SourceFile, { directives, imports }: Scanned): Finding[] {
  const { findings, add } = collector(file, profile, source);
  const clientDirectives = directives.filter(({ text }) => text === "use client");
  const { sourceRoot } = profile;
  for (const { node, target, relative } of imports) {
    const isServer = /(?:^|\/)server(?:\.(?:js|ts)x?$|\/|$)/.test(target);
    if (clientDirectives.length > 0 && isServer && !isTypeOnlyImport(node) && profile.actionImport?.test(target) !== true)
      add("client-imports-server", "clientImportsServer", node);
    if (profile.publicIndex?.test(path) && (isServer || profile.actionImport?.test(target))) add("index-exports", "indexExports", node);
    // With a source root only the files under it are judged, and their relative imports stay under it too.
    const judged = sourceRoot === undefined || path.startsWith(sourceRoot);
    const leavesSource = relative && sourceRoot !== undefined && !target.startsWith(sourceRoot);
    if (profile.packageBoundary !== undefined && judged && (target === ".." || target.startsWith("../") || leavesSource)) {
      findings.push({
        file,
        rule: "package-boundary",
        line: lineOf(source, node),
        message: profile.packageBoundary,
      });
    }
  }
  return findings;
}

const LAYOUT_LOADING =
  "This layout wraps its children in <Suspense>, so a page that loads data on navigation replaces the whole layout with that fallback. Add loading.tsx beside this layout, with a skeleton of the page, so the layout stays on screen.";

const holdsChildren = (node: ts.Node): boolean => (ts.isIdentifier(node) && node.text === "children") || ts.forEachChild(node, holdsChildren) === true;

/** The first <Suspense> whose subtree renders the layout's children. */
function suspenseAroundChildren(node: ts.Node): ts.Node | undefined {
  if (ts.isJsxElement(node) && /(?:^|\.)Suspense$/.test(node.openingElement.tagName.getText()) && holdsChildren(node)) return node;
  return ts.forEachChild(node, suspenseAroundChildren);
}

/** Content findings for one file against the given target's profile; auditContent resolves the target from the workspace. */
export function auditSource(root: string, target: ContentTarget, text: string): Finding[] {
  const source = ts.createSourceFile(target.file, text, ts.ScriptTarget.Latest, true);
  const { file, path, profile } = target;
  const findings = auditDirectives(target, source);
  if (profile?.inlineDisable !== undefined) findings.push(...inlineDisableFindings(file, source, profile.inlineDisable));
  for (const found of profile?.sourceRules?.(path, source, ts) ?? []) findings.push({ file, ...found });
  findings.push(...backendPackageFindings(target, source, target.backendPackages ?? []), ...sourceSmells(file, source));
  for (const found of pocketbaseBoundary(file, source, target.pocketbaseWorkspaces ?? [], ts)) findings.push({ file, ...found });
  return [...findings, ...fileFindings(root, target, source), ...expressionFindings(file, path, profile, source)];
}

/** Rules on the file as a whole: a page's length, a domain file's test and a layout's loading state. */
function fileFindings(root: string, { file, path, profile, pageLines }: ContentTarget, source: ts.SourceFile): Finding[] {
  const findings: Finding[] = [];
  const add = (rule: string, message: string, node?: ts.Node): void => {
    findings.push({ rule, file, line: lineOf(source, node), message });
  };
  const count = source.text.split(/\r\n|\r|\n/).length - (/(?:\r\n|\r|\n)$/.test(source.text) ? 1 : 0);
  if (profile && pageLines !== undefined && /(?:^|\/)page\.tsx$/.test(path) && count > pageLines) {
    add("thin-page", message(profile, "thinPage", { count: String(count), max: String(pageLines) }));
  }
  if (profile?.domainFile?.test(path) && !TEST_FILE.test(path)) {
    const test = file.replace(/\.ts$/, ".test.ts");
    if (!existsSync(join(root, test))) add("domain-test", message(profile, "domainTest", { test }));
  }
  const suspense = profile?.routeLayout?.test(path) === true ? suspenseAroundChildren(source) : undefined;
  if (suspense && !["loading.tsx", "loading.jsx", "loading.js"].some((name) => existsSync(join(root, posix.dirname(file), name)))) {
    add("layout-loading", LAYOUT_LOADING, suspense);
  }
  return findings;
}

function targetOf(harness: Harness, file: string): ContentTarget {
  const pocketbaseWorkspaces = harness.workspaces.filter(({ shape }) => shape === "pocketbase").map(({ path }) => path);
  const found = workspaceOf(harness.workspaces, file);
  if (found === undefined) return { file, path: file, pocketbaseWorkspaces };
  const shape = found.entry.shapeImpl;
  const backendPackages = [...BACKEND_PACKAGES, ...(harness.config.backendPackages ?? [])];
  return { file, path: found.path, profile: shape.content, pageLines: shape.limits.pageLines, backendPackages, pocketbaseWorkspaces };
}

export function auditContent(root: string, files: string[]): Finding[] {
  const harness = resolveHarness(root);
  return files
    .filter((file) => /\.tsx?$/.test(file) && !isVendoredIn(harness, file))
    .flatMap((file) => auditSource(root, targetOf(harness, file), readFileSync(join(root, file), "utf8")));
}
