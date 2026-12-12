import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { usesShadcn } from "../presets/eslint-rules.ts";
import { designRulesFile, hasInterface, uiFolder } from "./design-rules.ts";
import { resolveHarness } from "./path-check.ts";

const dependencyGroup = z.record(z.string(), z.unknown()).optional();
const manifest = z.object({ dependencies: dependencyGroup, devDependencies: dependencyGroup });

function hasFormLibrary(workspaceDir: string): boolean {
  const file = path.join(workspaceDir, "package.json");
  if (!fs.existsSync(file)) return false;
  try {
    const parsed = manifest.safeParse(JSON.parse(fs.readFileSync(file, "utf8")));
    return parsed.success && [parsed.data.dependencies, parsed.data.devDependencies].some((group) => group?.["react-hook-form"] !== undefined);
  } catch {
    // a package.json that is not JSON names no form library
    return false;
  }
}

/**
 * How to build the interface in a workspace set up for shadcn (`components.json` at its top), where the shape keeps the
 * generated components in `ui`. The lint rule sees raw controls only; a hand-made layout is held by this text alone.
 */
function interfaceGuidance(workspaceDir: string, ui: string): string[] {
  return [
    "",
    "## Interface",
    "",
    `- Build the interface from the shadcn components in \`${ui}\` and from shadcn's own layouts and blocks (sidebar, page header, cards), unless the task says otherwise. A mockup decides what is on a screen and what it says; shadcn decides how it looks.`,
    "- Do not hand-style a look-alike of a component shadcn has, and keep a component's own variants and spacing.",
    "- If shadcn has no component for something, say so in the handoff before building it by hand.",
    ...(hasFormLibrary(workspaceDir)
      ? ["- A client form uses `react-hook-form` with the shadcn field components and a Zod schema from the module's `schemas.ts`."]
      : []),
  ];
}

export function codeIndex(root: string): string {
  const lines = ["# Code index", "", "Reuse these public APIs before adding code. Module internals stay inside their module."];
  const { workspaces } = resolveHarness(root);
  const rules = designRulesFile(root);
  // Before every workspace, so no list of exports can push it past the 8 KB cut.
  if (rules !== undefined && workspaces.some((workspace) => hasInterface(root, workspace)))
    lines.push(
      "",
      "## Design rules",
      "",
      `- Read \`${rules}\` before interface work and follow it. Before calling interface work done, check it in light and dark mode, at 390 px and with the keyboard.`,
    );
  for (const workspace of workspaces) {
    if (workspace.path !== "") lines.push("", `# ${workspace.path}`);
    const dir = path.join(root, workspace.path);
    const ui = uiFolder(workspace);
    // First in the workspace, so a long list of exports cannot push it past the 8 KB cut.
    if (ui !== undefined && usesShadcn(dir)) lines.push(...interfaceGuidance(dir, ui));
    lines.push(...workspace.shapeImpl.codeIndex(dir));
  }
  return fitted(lines);
}

const LIMIT = 8192;
const NOTE = "\n[Code index truncated at 8 KB. Read module public files for the remaining exports.]\n";
// The shared helpers and the backend stay listed whole: they are what an agent would otherwise write a second time.
const KEPT_SECTION = /^## (?:src\/backend|(?:renderer )?shared\/lib|src\/shared(?: \(.*\))?)$/;
const EXPORT_LINE = /^- `[^`]+`: /;

/**
 * The index within 8 KB: past it, the module sections lose their export lines one at a time from the last one up,
 * keeping their headings, and only when that is not enough are the bytes cut.
 */
function fitted(lines: readonly string[]): string {
  const markdown = (kept: readonly string[]): string => `${kept.join("\n")}\n`;
  if (Buffer.byteLength(markdown(lines)) <= LIMIT) return markdown(lines);
  const room = LIMIT - Buffer.byteLength(NOTE);
  let size = Buffer.byteLength(markdown(lines));
  const dropped = new Set<number>();
  const kept = (): string => markdown(lines.filter((_, at) => !dropped.has(at)));
  const drop = (at: number): void => {
    dropped.add(at);
    size -= Buffer.byteLength(lines[at] ?? "") + 1;
  };
  const headings = lines.flatMap((line, at) => (line.startsWith("## ") && !KEPT_SECTION.test(line) ? [at] : []));
  for (const start of headings.toReversed()) {
    const next = lines.findIndex((line, at) => at > start && line.startsWith("#"));
    const body = lines.slice(start + 1, next === -1 ? undefined : next);
    if (!body.some((line) => EXPORT_LINE.test(line)) || !body.every((line) => line === "" || EXPORT_LINE.test(line))) continue;
    for (let offset = body.length - 1; offset > 0 && size > room; offset--) {
      if (!EXPORT_LINE.test(body[offset] ?? "")) continue;
      drop(start + 1 + offset);
      // an emptied section keeps one blank line before the next heading, not two
      if (offset === 1) drop(start + 1);
    }
    if (size <= room) return kept() + NOTE;
  }
  const bytes = Buffer.from(kept());
  let end = LIMIT - Buffer.byteLength(NOTE);
  while (((bytes[end] ?? 0) & 0xc0) === 0x80) end--;
  return bytes.subarray(0, end).toString("utf8") + NOTE;
}
