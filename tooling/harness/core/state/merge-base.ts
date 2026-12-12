import { git, remoteDefault } from "./applied-refs.ts";
import { ts } from "../../tools/typescript.ts";

/** The merge base of HEAD with the remote default branch; null without that branch or when a shallow checkout lacks the common commit. */
export function mergeBase(root: string): string | null {
  const remote = remoteDefault(root);
  return remote === undefined ? null : git(root, ["merge-base", "HEAD", remote.commit]);
}

const SCRIPT = /\.[cm]?[jt]sx?$/;

function isSideEffectImport(clause: ts.ImportClause | undefined): boolean {
  if (clause === undefined) return true;
  const { isTypeOnly, name, namedBindings } = clause;
  return !isTypeOnly && name === undefined && namedBindings !== undefined && ts.isNamedImports(namedBindings) && namedBindings.elements.length === 0;
}

/**
 * A file's source without type-only imports or imports that bind names, and with the module string of each side-effect import and
 * re-export blanked, so a move that rewrote or merged its imports compares equal. An import that now binds another name
 * is not seen: the layout moves this serves rewrite where names come from, not which ones.
 */
function blanked(root: string, revision: string, file: string): string | null {
  const text = git(root, ["show", revision]);
  if (text === null) return null;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false);
  let result = "";
  let at = 0;
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && !isSideEffectImport(statement.importClause)) {
      result += text.slice(at, statement.getFullStart());
      at = statement.getEnd();
      continue;
    }
    if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) continue;
    const specifier = statement.moduleSpecifier;
    if (specifier === undefined) continue;
    result += `${text.slice(at, specifier.getStart(source))}""`;
    at = specifier.getEnd();
    // A semicolon right after the path is optional, and a path rewrite may add or drop it.
    if (text[at] === ";") at += 1;
  }
  return result + text.slice(at);
}

/** Whether a renamed file reads the same, in order, apart from its imports and the module paths of its re-exports. */
function onlyImportsChanged(root: string, base: string, from: string, to: string): boolean {
  const before = blanked(root, `${base}:${from}`, from);
  return before !== null && before === blanked(root, `HEAD:${to}`, to);
}

/**
 * The workspace-relative files that differ between the merge base and HEAD, deleted files left out; null without a
 * merge base. Renamed and edited scripts ignore imports that bind names, type-only imports and paths in side-effect imports and re-exports.
 */
export function changedSinceMergeBase(root: string, workspacePath: string): string[] | null {
  const base = mergeBase(root);
  if (base === null) return null;
  const prefix = workspacePath === "" ? "" : `${workspacePath}/`;
  // The whole repository, so a move into the workspace from another one is seen as a rename.
  const fields = (git(root, ["diff", "--name-status", "-M", "--diff-filter=d", "-z", base, "HEAD"]) ?? "").split("\0");
  const changed: string[] = [];
  for (let status = fields.shift(); status !== undefined && status !== ""; status = fields.shift()) {
    const file = fields.shift() ?? "";
    const to = status.startsWith("R") ? (fields.shift() ?? "") : file;
    // A layout move rewrites the imports of the files that stay too; only a renamed or edited script is compared.
    const compared = (status.startsWith("R") || status === "M") && SCRIPT.test(to);
    if (!compared || !onlyImportsChanged(root, base, file, to)) changed.push(to);
  }
  return changed.filter((file) => file.startsWith(prefix)).map((file) => file.slice(prefix.length));
}
