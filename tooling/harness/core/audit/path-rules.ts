import { posix } from "node:path";
import { workspaceOf } from "../../config.ts";
import { FOLDER_SPLIT_ADVICE, MAX_FOLDER_FILES } from "../../shapes/limits.ts";
import { TEST_FILE } from "../../shapes/next-modules.ts";
import { classify, readLegacy } from "../classes.ts";
import { checkPath, isVendoredIn, resolveHarness, sourceRootAt, type Harness } from "../path-check.ts";
import { ROOT_FOLDER_GUIDANCE, ROOT_KEBAB_FOLDERS } from "../root-layout.ts";
import type { Finding } from "./finding.ts";
import { listFiles } from "./list-files.ts";
import { splitByCountFindings } from "./split-by-count.ts";

function isRoute(harness: Harness, file: string): boolean {
  const found = workspaceOf(harness.workspaces, file);
  const routeRoot = found?.entry.shapeImpl.routeRoot;
  return routeRoot !== undefined && found !== undefined && found.path.startsWith(routeRoot) && checkPath(file, harness).ok;
}

/** A service at tooling/api follows its own shape; only tooling/ and scripts/ of the repository take the root advice. */
function folderDestination(found: { entry: Harness["workspaces"][number]; path: string } | undefined, folder: string): string {
  if (found === undefined) return ROOT_FOLDER_GUIDANCE;
  const atRoot = found.entry.path === "" && ROOT_KEBAB_FOLDERS.some((root) => `${folder}/`.startsWith(`${root}/`));
  return atRoot ? ROOT_FOLDER_GUIDANCE : found.entry.shapeImpl.folderGuidance(found.path);
}

/** A file that counts towards its folder's size and split: source code, not a test, type test or fixture. */
export const isFolderSource = (file: string): boolean => /\.(?:tsx?|jsx?|mjs|cjs)$/.test(file) && !TEST_FILE.test(file);

/** The source files, without tests, directly in each folder. */
function sourceFolders(files: string[]): Map<string, string[]> {
  const folders = new Map<string, string[]>();
  for (const file of files) {
    if (!isFolderSource(file)) continue;
    const folder = posix.dirname(file);
    const members = folders.get(folder) ?? [];
    members.push(file);
    folders.set(folder, members);
  }
  return folders;
}

function folderFindings(harness: Harness, folders: Map<string, string[]>, selected: Set<string>): Finding[] {
  const findings: Finding[] = [];
  for (const [folder, members] of folders) {
    const found = workspaceOf(harness.workspaces, folder);
    const shape = found?.entry.shapeImpl;
    const local = found?.path ?? folder;
    if (shape?.unlimitedFolders?.some((unlimited) => `${local}/`.startsWith(`${unlimited}/`))) continue;
    const limit = shape?.limits.folderFiles ?? MAX_FOLDER_FILES;
    if (members.length <= limit) continue;
    const destination = folderDestination(found, folder);
    for (const file of members.filter((member) => selected.has(member))) {
      findings.push({
        rule: "folder-size",
        file,
        message: `${folder}/ has ${members.length} source files (maximum ${limit}). ${destination.replace(/\.?$/, ".")} ${FOLDER_SPLIT_ADVICE}`,
      });
    }
  }
  return findings;
}

function duplicateFindings(harness: Harness, inventory: string[], selected: Set<string>): Finding[] {
  const names = new Map<string, { file: string; scope: string }[]>();
  for (const file of inventory) {
    const found = workspaceOf(harness.workspaces, file);
    const scope = found?.entry.shapeImpl.sameNameScope(found.path);
    if (found === undefined || scope === undefined) continue;
    const key = `${found.entry.path}/${posix.basename(file)}`;
    const members = names.get(key) ?? [];
    members.push({ file, scope });
    names.set(key, members);
  }
  const findings: Finding[] = [];
  for (const [key, members] of names) {
    const name = posix.basename(key);
    const first = members[0]?.file ?? "";
    const root = workspaceOf(harness.workspaces, first)?.entry.shapeImpl.moduleRoot ?? sourceRootAt(harness, first);
    for (const member of members) {
      if (!selected.has(member.file)) continue;
      const others = members.filter((other) => other.scope !== member.scope);
      if (others.length === 0) continue;
      findings.push({
        rule: "duplicate-file-name",
        file: member.file,
        message: `${name} also exists in ${others.map((other) => other.file).join(", ")}. Move reusable code to ${root}shared/lib/ or ${root}shared/components/, or use module-specific names in ${root}modules/.`,
      });
    }
  }
  return findings;
}

export function auditPaths(root: string, files: string[]): Finding[] {
  const harness = resolveHarness(root);
  const selected = new Set(files);
  const findings: Finding[] = [];
  for (const file of selected) {
    const verdict = checkPath(file, harness);
    if (!verdict.ok) findings.push({ rule: verdict.rule, file, message: verdict.reason });
  }
  // The kit's files are not the project's to move: they count neither towards a folder's size nor as a duplicate name.
  const legacy = readLegacy(root, harness.config);
  const listed = listFiles(root);
  const inventory = listed.filter((file) => classify(file, harness, legacy) !== "upstream");
  // A folder's size and split are judged on its own files: vendored files and routes are not the project's to split.
  const folders = sourceFolders(inventory.filter((file) => !isVendoredIn(harness, file) && !isRoute(harness, file)));
  // A folder that holds the kit's or vendored files beside one own file was not made for that file.
  const neighbours = sourceFolders(listed);
  return [
    ...findings,
    ...folderFindings(harness, folders, selected),
    ...splitByCountFindings({ harness, folders, neighbours, selected, existing: new Set(listed) }),
    ...duplicateFindings(harness, inventory, selected),
  ];
}
