import { posix } from "node:path";
import { workspaceOf } from "../../config.ts";
import { FOLDER_SPLIT_ADVICE } from "../../shapes/limits.ts";
import { checkPath, type Harness } from "../path-check.ts";
import { ROOT_KEBAB_FOLDERS } from "../root-layout.ts";
import type { Finding } from "./finding.ts";

/**
 * What the two rules read: the project's own source files directly in each folder, every source file there with the
 * kit's and vendored ones, the files to report on, and every file, which a destination must not land on and which
 * holds the tool entries that are no source, such as a static sitemap.xml.
 */
export interface SplitInput {
  harness: Harness;
  folders: Map<string, string[]>;
  neighbours: Map<string, string[]>;
  selected: Set<string>;
  existing: Set<string>;
}

/** A name no layout fixes, put in place of a folder's own: the folder is named freely when the path check takes both. */
const AREA_PROBE = "area-probe";
/** A file its workspace's layout names as one a tool loads from a folder of its own: a Supabase Edge Function's index.ts. */
function isToolEntry(harness: Harness, file: string): boolean {
  const found = workspaceOf(harness.workspaces, file);
  return found?.entry.shapeImpl.toolEntry?.(found.path) === true;
}

/** A module of the layout: a folder in modules/ whose top takes only the entries the layout names, not any file name. */
const isModule = (harness: Harness, folder: string): boolean =>
  posix.basename(posix.dirname(folder)) === "modules" && !checkPath(posix.join(folder, `${AREA_PROBE}.ts`), harness).ok;

/** Every folder that holds source files at any depth, by its parent. */
function childrenByParent(folders: Map<string, string[]>): Map<string, Set<string>> {
  const children = new Map<string, Set<string>>();
  for (const start of folders.keys()) {
    for (let folder = start; folder !== "."; folder = posix.dirname(folder)) {
      const parent = posix.dirname(folder);
      const names = children.get(parent) ?? new Set<string>();
      names.add(posix.basename(folder));
      children.set(parent, names);
    }
  }
  return children;
}

/** The first place for `file` that the path check takes and no file holds yet. */
function freePlace(input: SplitInput, candidates: (string | undefined)[]): string | undefined {
  return candidates.find((candidate) => candidate !== undefined && !input.existing.has(candidate) && checkPath(candidate, input.harness).ok);
}

function suffixMessage(input: SplitInput, file: string, folder: string, sibling: string): string {
  const suffix = posix.basename(folder).slice(posix.basename(sibling).length + 1);
  const inside = file.slice(folder.length + 1);
  const [first, ...rest] = inside.split("/");
  const deeper = rest.length > 0 ? `${sibling}/${first}/${suffix}/${rest.join("/")}` : undefined;
  const place = freePlace(input, [`${sibling}/${suffix}/${inside}`, deeper, `${sibling}/${inside}`]);
  const area = place?.includes(`/${suffix}/`) === true ? `, making ${suffix}/ an area inside ${sibling}/` : "";
  const move = place === undefined ? "" : `move this file to ${place}${area}, or `;
  return `${folder}/ repeats the name of ${sibling}/ beside it with a suffix, a split by count: ${move}name the folder after its own topic. ${FOLDER_SPLIT_ADVICE}`;
}

/** A folder a tool reads by its name, a route segment or an Edge Function, holds that tool's entry at some depth. */
const namesToolFolder = (input: SplitInput, folder: string): boolean =>
  [...input.existing].some((file) => file.startsWith(`${folder}/`) && isToolEntry(input.harness, file));

/** A folder named after a sibling plus a suffix (printer-routes/ beside printer/): each selected source file under it. */
function suffixFindings(input: SplitInput, children: Map<string, Set<string>>): Finding[] {
  const findings: Finding[] = [];
  for (const [parent, names] of children) {
    for (const name of names) {
      const base = [...names].find((other) => name.startsWith(`${other}-`));
      const folder = posix.join(parent, name);
      // Moving a route's files under its sibling would change its URL.
      if (base === undefined || namesToolFolder(input, folder)) continue;
      for (const file of input.selected) {
        if (input.existing.has(file) && file.startsWith(`${folder}/`) && sourceIn(input, file)) {
          const sibling = posix.join(parent, base);
          findings.push({ rule: "folder-suffix-sibling", file, message: suffixMessage(input, file, folder, sibling), folders: [folder, sibling] });
        }
      }
    }
  }
  return findings;
}

const sourceIn = (input: SplitInput, file: string): boolean => input.folders.get(posix.dirname(file))?.includes(file) === true;

/** Whether the layout lets `folder` take any name: the path check takes `file` in it and in a folder named AREA_PROBE. */
function namedFreely(harness: Harness, folder: string, file: string): boolean {
  if (posix.dirname(folder) === ".") return false;
  const renamed = posix.join(posix.dirname(folder), AREA_PROBE, file.slice(folder.length + 1));
  return checkPath(file, harness).ok && checkPath(renamed, harness).ok;
}

const ONE_FILE = "A folder for one file is a split by count: keep the file beside its neighbours";

/** The source files at any depth under `folder`, the kit's and vendored ones included. */
const sourcesUnder = (input: SplitInput, folder: string): number =>
  [...input.neighbours].reduce((sum, [at, members]) => sum + (`${at}/`.startsWith(`${folder}/`) ? members.length : 0), 0);

/** A workspace's own folder is never an area, even when it holds only its configs. */
const isWorkspace = (input: SplitInput, folder: string): boolean => input.harness.workspaces.some(({ path }) => path === folder);

/** An area subfolder with one source file and no folder below it, unless that file is a tool's fixed entry. */
function areaFindings(input: SplitInput, children: Map<string, Set<string>>): Finding[] {
  const findings: Finding[] = [];
  for (const [folder, [file, ...others] = []] of input.folders) {
    if (file === undefined || others.length > 0 || children.has(folder) || !input.selected.has(file)) continue;
    if ((input.neighbours.get(folder)?.length ?? 0) > 1 || isWorkspace(input, folder)) continue;
    if (isModule(input.harness, folder) || isToolEntry(input.harness, file)) continue;
    if (!namedFreely(input.harness, folder, file)) continue;
    const place = freePlace(input, [posix.join(posix.dirname(folder), posix.basename(file))]);
    const example = place === undefined ? "" : `, as in ${place}`;
    findings.push({
      rule: "one-file-folder",
      file,
      message: `${folder}/ holds one source file. ${ONE_FILE}${example}, or move a whole topic into this folder.`,
      folders: [folder],
    });
  }
  return findings;
}

/** A module with one source file in all, unless that file is one of its entries, which sit directly in it. */
function moduleFindings(input: SplitInput, children: Map<string, Set<string>>): Finding[] {
  const findings: Finding[] = [];
  for (const [parent, names] of children) {
    for (const name of names) {
      const folder = posix.join(parent, name);
      if (!isModule(input.harness, folder)) continue;
      const files = [...input.folders].flatMap(([at, members]) => (`${at}/`.startsWith(`${folder}/`) ? members : []));
      const [file, ...others] = files;
      if (file === undefined || others.length > 0 || posix.dirname(file) === folder || !input.selected.has(file)) continue;
      if (sourcesUnder(input, folder) > 1) continue;
      if (!namedFreely(input.harness, folder, file)) continue;
      const message = `${folder}/ holds one source file. ${ONE_FILE} in the module whose topic it shares, or move a whole topic into this module.`;
      findings.push({ rule: "one-file-folder", file, message, folders: [folder] });
    }
  }
  return findings;
}

/**
 * Whether the split rules count a folder's source file: not in a root layout folder outside code, such as docs/ or one
 * from root.entries, unless it is tooling/, scripts/ or the root shape's own, and not a Playwright spec of an e2e workspace.
 */
export function splitJudged(harness: Harness, file: string): boolean {
  const found = workspaceOf(harness.workspaces, file);
  if (found?.entry.shape === "e2e" && file.endsWith(".spec.ts")) return false;
  if (found !== undefined && found.entry.path !== "") return true;
  const top = file.split("/")[0] ?? "";
  return !harness.root.folders.has(top) || ROOT_KEBAB_FOLDERS.includes(top) || found?.entry.shapeImpl.topEntries.includes(top) === true;
}

const judged = (harness: Harness, folders: Map<string, string[]>): Map<string, string[]> =>
  new Map([...folders].map(([at, files]) => [at, files.filter((file) => splitJudged(harness, file))] as const).filter(([, files]) => files.length > 0));

/** The two shapes a split by count takes: a sibling that repeats a folder's name with a suffix, and a folder for one file. */
export function splitByCountFindings(all: SplitInput): Finding[] {
  const input = { ...all, folders: judged(all.harness, all.folders), neighbours: judged(all.harness, all.neighbours) };
  // Kit folders are siblings and parents too: a suffix beside one is still a split, a folder above one is no leaf.
  const children = childrenByParent(input.neighbours);
  const areas = areaFindings(input, children);
  // A module whose one file sits in a one-file area is told once, by the area finding, which names a destination.
  const modules = moduleFindings(input, children).filter((finding) => !areas.some(({ file }) => file === finding.file));
  return [...suffixFindings(input, children), ...areas, ...modules];
}
