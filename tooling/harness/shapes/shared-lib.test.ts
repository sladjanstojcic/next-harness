import { posix } from "node:path";
import { describe, expect, it } from "vitest";
import type { PresetLayout } from "../presets/eslint-layouts.ts";
import { auditSource } from "../core/audit/content-rules.ts";
import { auditPaths } from "../core/audit/path-rules.ts";
import { codeIndex } from "../core/code-index.ts";
import { checkPath, resolveHarness } from "../core/path-check.ts";
import { makeRepo } from "../testing/temp-repo.ts";
import { expectedRules } from "../tools/eslint-preset.ts";
import { electronVite } from "./electron/electron-vite.ts";
import { FOLDER_SPLIT_ADVICE } from "./limits.ts";
import { nextModules, nextModulesAtRoot } from "./next-modules.ts";
import { nodeService } from "./node/node-service.ts";
import type { Shape } from "./shape.ts";
import { viteSpa } from "./vite/vite-spa.ts";

/** Electron bans console with a rule that says where logging belongs, the other layouts with no-console. */
const reportsConsole = (rules: Record<string, unknown>): boolean =>
  rules["no-console"] === "error" || JSON.stringify(rules["no-restricted-properties"] ?? []).includes('"object":"console"');

const config = (shape: string): Record<string, string> => ({
  "harness.config.ts": `export default { workspaces: [{ path: ".", shape: "${shape}" }] };\n`,
});

interface SharedLib {
  name: string;
  shape: Shape;
  files: Record<string, string>;
  lib: string;
  layout: PresetLayout;
  hooks: boolean;
  env: boolean;
}

const SHAPES: SharedLib[] = [
  { name: "next-modules", shape: nextModules, files: {}, lib: "src/shared/lib/", layout: "app", hooks: true, env: true },
  {
    name: "next-modules without src/",
    shape: nextModulesAtRoot,
    files: { "package.json": "{}\n", "app/page.tsx": "export default function Page() {\n  return null;\n}\n" },
    lib: "shared/lib/",
    layout: "app-root",
    hooks: true,
    env: true,
  },
  { name: "vite-spa", shape: viteSpa, files: config("vite-spa"), lib: "src/shared/lib/", layout: "spa", hooks: true, env: true },
  {
    name: "electron-vite",
    shape: electronVite,
    files: config("electron-vite"),
    lib: "src/renderer/src/shared/lib/",
    layout: "electron",
    hooks: true,
    env: false,
  },
  { name: "node-service", shape: nodeService, files: config("node-service"), lib: "src/shared/lib/", layout: "service", hooks: false, env: true },
];

describe.each(SHAPES)("shared/lib/ in $name", ({ shape, files, lib, layout, hooks, env }) => {
  const verdict = (path: string) => checkPath(path, resolveHarness(makeRepo(files).root));
  const reason = (path: string): string => {
    const found = verdict(path);
    return found.ok ? "" : found.reason;
  };

  it("takes one area subfolder, with a test beside each file", () => {
    for (const file of ["dates/format.ts", "dates/format.test.ts"]) expect(verdict(`${lib}${file}`), file).toEqual({ ok: true });
  });

  it("denies a second level as nesting, and says lib/ permits one area subfolder", () => {
    expect(verdict(`${lib}dates/iso/x.ts`)).toMatchObject({ ok: false, rule: "nesting" });
    expect(reason(`${lib}dates/iso/x.ts`)).toMatch(/shared\/lib\/ permits? one area subfolder/);
  });

  it("denies a generic area name and asks for the topic of its helpers", () => {
    expect(verdict(`${lib}helpers/x.ts`)).toMatchObject({ ok: false, rule: "generic-folder" });
    expect(reason(`${lib}helpers/x.ts`).startsWith(`Name the ${lib} subfolder after what its helpers are about (dates/, money/)`)).toBe(true);
  });

  it.runIf(hooks)("keeps shared/hooks/ flat", () => {
    expect(verdict(`${lib.replace(/lib\/$/, "hooks/")}forms/use-x.ts`)).toMatchObject({ ok: false, rule: "nesting" });
  });

  it("tells a full lib/ to move one topic into a subfolder, keeping the files the rules name, at places the path check takes", () => {
    const guidance = shape.folderGuidance(lib.slice(0, -1));
    expect(guidance).toContain(`Move the helpers of one topic into a subfolder named after it (${lib}dates/)`);
    expect(guidance).toContain(`the files the rules name, such as env.ts and log.ts, stay in ${lib}`);
    expect(guidance).not.toMatch(/lib\/ flat/);
    for (const destination of [`${lib}dates/x.ts`, `${lib}x.ts`]) expect(verdict(destination), destination).toEqual({ ok: true });
  });

  it("tells a full lib/ area to split a second area, at a place the path check takes", () => {
    const guidance = shape.folderGuidance(`${lib}dates`);
    expect(guidance).toContain(`Split a second area in ${lib}, or move code that one feature alone uses into its module`);
    expect(verdict(`${lib}money/x.ts`)).toEqual({ ok: true });
  });

  it.each([
    ["", ["Move the helpers of one topic into a subfolder", "such as env.ts and log.ts, stay in"]],
    ["dates/", ["Split a second area in"]],
  ])("reports a full %slib/ folder with its way out in the folder-size finding", (area, advice) => {
    const full = Object.fromEntries(Array.from({ length: 11 }, (_, index) => [`${lib}${area}file-${index}.ts`, "export {};\n"]));
    const [finding] = auditPaths(makeRepo({ ...files, ...full }).root, [`${lib}${area}file-0.ts`]);
    expect(finding?.rule).toBe("folder-size");
    for (const text of advice) expect(finding?.message).toContain(text);
    expect(finding?.message).toContain(FOLDER_SPLIT_ADVICE);
  });

  it("lists an area subfolder's exports in the shared/lib section of the code index", () => {
    const repo = makeRepo({ ...files, [`${lib}dates/format.ts`]: "export const formatDate = (): string => '';\n" });
    expect(codeIndex(repo.root)).toMatch(/## (?:renderer )?shared\/lib\n\n- `dates\/format\.ts`: `formatDate`/);
  });

  it("still reports console output in a log.ts inside an area subfolder", () => {
    expect(reportsConsole(expectedRules(`${lib}logging/log.ts`, layout))).toBe(true);
  });

  it.runIf(env)("still reports process.env in an env.ts inside an area subfolder", () => {
    const file = `${lib}config/env.ts`;
    const found = auditSource(makeRepo().root, { file, path: file, profile: shape.content }, "export const env = process.env;\n");
    expect(found.map(({ rule }) => rule)).toContain("env-access");
  });
});

describe("src/main/lib/ in electron-vite", () => {
  const verdict = (path: string) => checkPath(path, resolveHarness(makeRepo(config("electron-vite")).root));

  it("takes one area subfolder, denies a second level and a generic name", () => {
    for (const file of ["dates/format.ts", "dates/format.test.ts"]) expect(verdict(`src/main/lib/${file}`), file).toEqual({ ok: true });
    expect(verdict("src/main/lib/dates/iso/x.ts")).toMatchObject({ ok: false, rule: "nesting" });
    expect(verdict("src/main/lib/helpers/x.ts")).toMatchObject({
      ok: false,
      rule: "generic-folder",
      reason: expect.stringMatching(/^Name the src\/main\/lib\/ subfolder after what its helpers are about \(dates\/, money\/\)/) as unknown,
    });
  });

  it("keeps src/main/app/ flat", () => {
    expect(verdict("src/main/app/windows/main.ts")).toMatchObject({
      ok: false,
      rule: "nesting",
      reason: expect.stringContaining("Keep src/main/app/ flat") as unknown,
    });
  });

  it("tells a full area of src/main/lib/ where feature code goes, at a place the path check takes", () => {
    const guidance = electronVite.folderGuidance("src/main/lib/dates");
    expect(guidance.startsWith("Move feature code into src/main/modules/<module>/"), guidance).toBe(true);
    expect(verdict(posix.join("src/main/lib/dates", "../../modules/notes/domain/clock.ts"))).toEqual({ ok: true });
  });

  it("still reports console output in a log.ts inside an area subfolder", () => {
    expect(reportsConsole(expectedRules("src/main/lib/logging/log.ts", "electron"))).toBe(true);
    expect(reportsConsole(expectedRules("src/main/lib/log.ts", "electron"))).toBe(false);
  });
});
