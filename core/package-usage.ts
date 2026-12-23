import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { workspaceOf, type WorkspaceEntry } from "../config.ts";
import { TEST_FILE } from "../shapes/shape.ts";
import { ts } from "../tools/typescript.ts";
import { listFiles } from "./audit/list-files.ts";

/** Every name of an entry file counts as used: a namespace import, `export *` or a dynamic import. */
export const ALL_NAMES = "*";

const manifest = z.object({ name: z.string(), exports: z.unknown().optional() });

/** The source files an `exports` value points at: a string, or the string leaves of its conditions. */
function targets(value: unknown): string[] {
  if (typeof value === "string") return [value];
  return typeof value === "object" && value !== null ? Object.values(value).flatMap(targets) : [];
}

/** The package-relative file an import specifier of the package resolves to through its `exports`; a `*` key matches one segment run. */
function entryFile(exported: readonly [string, string][], subpath: string): string | undefined {
  for (const [key, target] of exported) {
    if (key === subpath) return path.posix.normalize(target);
    const [before, after] = key.split("*");
    if (before === undefined || after === undefined || !subpath.startsWith(before) || !subpath.endsWith(after)) continue;
    return path.posix.normalize(target.replace("*", subpath.slice(before.length, subpath.length - after.length)));
  }
  return undefined;
}

type Recorder = (specifier: string, name: string) => void;

function recordImport(node: ts.ImportDeclaration, specifier: string, record: Recorder): void {
  const clause = node.importClause;
  const bindings = clause?.namedBindings;
  if (clause?.name !== undefined) record(specifier, "default");
  if (bindings !== undefined && ts.isNamespaceImport(bindings)) record(specifier, ALL_NAMES);
  if (bindings !== undefined && ts.isNamedImports(bindings))
    for (const element of bindings.elements) record(specifier, (element.propertyName ?? element.name).text);
}

function recordExport(node: ts.ExportDeclaration, specifier: string, record: Recorder): void {
  const clause = node.exportClause;
  if (clause === undefined || !ts.isNamedExports(clause)) record(specifier, ALL_NAMES);
  else for (const element of clause.elements) record(specifier, (element.propertyName ?? element.name).text);
}

function recordLoad(node: ts.CallExpression, record: Recorder): void {
  const callee = node.expression;
  const [argument] = node.arguments;
  const loads = callee.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(callee) && callee.text === "require");
  if (loads && argument !== undefined && ts.isStringLiteral(argument)) record(argument.text, ALL_NAMES);
}

/** The names one file takes from a module specifier, by statement; a call form takes them all. */
function importedNames(source: ts.SourceFile, record: Recorder): void {
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) recordImport(node, node.moduleSpecifier.text, record);
    else if (ts.isExportDeclaration(node) && node.moduleSpecifier !== undefined && ts.isStringLiteral(node.moduleSpecifier))
      recordExport(node, node.moduleSpecifier.text, record);
    else if (ts.isCallExpression(node)) recordLoad(node, record);
    ts.forEachChild(node, visit);
  };
  visit(source);
}

/**
 * What the rest of the repository imports from a package's public entries: entry file, relative to the package, to the
 * names taken from it. Knip runs inside the package and cannot see those imports, so the gate reads them here to tell an
 * export another workspace uses from one nobody uses. `production` leaves out the importers that are test code: tests,
 * fixtures and every file an e2e workspace owns among its `workspaces`, since a spec needs no test suffix. An entry
 * that is itself a fixture is a stand-in several workspaces' tests share: there a test is the caller, for the names it
 * takes one by one.
 */
export function importedFromPackage(root: string, workspacePath: string, production?: { workspaces: readonly WorkspaceEntry[] }): Map<string, Set<string>> {
  const used = new Map<string, Set<string>>();
  const file = path.join(root, workspacePath, "package.json");
  const parsed = fs.existsSync(file) ? manifest.safeParse(JSON.parse(fs.readFileSync(file, "utf8"))) : undefined;
  if (parsed?.success !== true) return used;
  const { name, exports } = parsed.data;
  const exported = (typeof exports === "object" && exports !== null ? Object.entries(exports) : [[".", exports] as const]).flatMap(([key, value]) =>
    targets(value).map((target): [string, string] => [key, target]),
  );
  const testCode = (file: string): boolean =>
    production !== undefined && (TEST_FILE.test(file) || workspaceOf(production.workspaces, file)?.entry.shape === "e2e");
  const outside = listFiles(root).filter((candidate) => /\.[cm]?tsx?$/.test(candidate) && !candidate.startsWith(`${workspacePath}/`));
  for (const candidate of outside) {
    const text = fs.readFileSync(path.join(root, candidate), "utf8");
    if (!text.includes(name)) continue;
    const fromTest = testCode(candidate);
    importedNames(ts.createSourceFile(candidate, text, ts.ScriptTarget.Latest, false), (specifier, imported) => {
      if (specifier !== name && !specifier.startsWith(`${name}/`)) return;
      const entry = entryFile(exported, `.${specifier.slice(name.length)}`);
      // The gate matches names across entries, so a test's `import *` of a fixture entry must not count for the package's other exports.
      if (entry === undefined || (fromTest && (!TEST_FILE.test(entry) || imported === ALL_NAMES))) return;
      used.set(entry, (used.get(entry) ?? new Set()).add(imported));
    });
  }
  return used;
}
