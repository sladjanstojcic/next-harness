export const MAX_FILE_LINES = 250;
export const MAX_FOLDER_FILES = 10;
export const MAX_PAGE_LINES = 60;
export const SPLIT_ADVICE =
  "Split by responsibility: move one cohesive part (a rule, a query, a component) into its own file named after it; do not delete comments or join lines to fit.";
export const FULL_FOLDER_GUIDE = "tooling/harness/guides/full-folder.md";
export const FOLDER_SPLIT_ADVICE = `Split by topic, not by count: move the files of one topic into a folder named after it, never a folder that repeats this one's name with a suffix (printer-routes/ beside printer/). Code that several modules use gets a module of its own or goes where this layout keeps shared code. Read ${FULL_FOLDER_GUIDE} before you move files.`;
export const MAX_DEPTH = 4;
export const MAX_PARAMS = 5;
export const MAX_COMPLEXITY = 20;
export const MAX_FUNCTION_LINES = 80;
/** The share of a changed file's branches its own test must run, in percent. */
export const MIN_BRANCH_COVERAGE = 80;

/**
 * The way out of a full shared lib/ folder, at the workspace-relative path `lib` ("src/shared/lib/"), or of one of its
 * area subfolders; undefined for any other folder. `folder` is workspace-relative; `fixed` names the files the rules
 * keep at the root of lib/.
 */
export function sharedLibAdvice(folder: string, lib: string, fixed = "env.ts and log.ts"): string | undefined {
  const inside = `${folder}/`.startsWith(lib) ? `${folder}/`.slice(lib.length) : undefined;
  if (inside === "") {
    return `Move the helpers of one topic into a subfolder named after it (${lib}dates/); the files the rules name, such as ${fixed}, stay in ${lib}`;
  }
  return inside !== undefined && /^[^/]+\/$/.test(inside)
    ? `Split a second area in ${lib}, or move code that one feature alone uses into its module`
    : undefined;
}
