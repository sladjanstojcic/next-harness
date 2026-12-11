import { describe, expect, it } from "vitest";
import type { PresetLayout } from "../presets/eslint-layouts.ts";
import { auditSource } from "../core/audit/content-rules.ts";
import { auditPaths } from "../core/audit/path-rules.ts";
import { codeIndex } from "../core/code-index.ts";
import { ROOT_FOLDER_GUIDANCE } from "../core/root-layout.ts";
import { checkPath, resolveHarness } from "../core/path-check.ts";
import { makeRepo } from "./temp-repo.ts";
import { expectedRules } from "../tools/eslint/eslint-preset.ts";
import { electronVite } from "../shapes/electron/electron-vite.ts";
import { FOLDER_SPLIT_ADVICE } from "../shapes/limits.ts";
import { nextModules, nextModulesAtRoot } from "../shapes/next-modules.ts";
import { nodeService } from "../shapes/node/node-service.ts";
import type { Shape } from "../shapes/shape.ts";
import { viteSpa } from "../shapes/vite/vite-spa.ts";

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
  /** The files the rules keep at the root of lib/. */
  fixed: string[];
}

const SHAPES: SharedLib[] = [
  { name: "next-modules", shape: nextModules, files: {}, lib: "src/shared/lib/", layout: "app", hooks: true, env: true, fixed: ["env.ts", "log.ts"] },
  {
    name: "next-modules without src/",
    shape: nextModulesAtRoot,
    files: { "package.json": "{}\n", "app/page.tsx": "export default function Page() {\n  return null;\n}\n" },
    lib: "shared/lib/",
    layout: "app-root",
    hooks: true,
    env: true,
    fixed: ["env.ts", "log.ts"],
  },
  { name: "vite-spa", shape: viteSpa, files: config("vite-spa"), lib: "src/shared/lib/", layout: "spa", hooks: true, env: true, fixed: ["env.ts", "log.ts"] },
  {
    name: "electron-vite",
    shape: electronVite,
    files: config("electron-vite"),
    lib: "src/renderer/src/shared/lib/",
    layout: "electron",
    hooks: true,
    env: false,
    fixed: ["utils.ts"],
  },
  {
    name: "node-service",
    shape: nodeService,
    files: config("node-service"),
    lib: "src/shared/lib/",
    layout: "service",
    hooks: false,
    env: true,
    fixed: ["env.ts", "log.ts"],
  },
];

describe.each(SHAPES)("shared/lib/ in $name", ({ shape, files, lib, layout, hooks, env, fixed }) => {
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

  it("names in its nesting denial only shared folders the path check takes an area subfolder of", () => {
    const named = reason(`${lib}dates/iso/x.ts`).match(/\S*shared\/(?:components|hooks|lib)\//g) ?? [];
    expect(named.length).toBeGreaterThan(0);
    for (const folder of named) {
      const file = `${folder}dates/x.${folder.endsWith("components/") ? "tsx" : "ts"}`;
      expect(verdict(file), file).toEqual({ ok: true });
    }
  });

  it("denies an area subfolder whose whole name is not kebab-case", () => {
    expect(verdict(`${lib}dates.Bad/x.ts`)).toMatchObject({ ok: false, rule: "file-name" });
  });

  it("denies a generic area name and asks for the topic of its helpers", () => {
    expect(verdict(`${lib}helpers/x.ts`)).toMatchObject({ ok: false, rule: "generic-folder" });
    expect(reason(`${lib}helpers/x.ts`).startsWith(`Name the ${lib} subfolder after what its helpers are about (dates/, money/)`)).toBe(true);
  });

  it.runIf(hooks)("takes one area subfolder in shared/hooks/ and denies a second level", () => {
    const folder = lib.replace(/lib\/$/, "hooks/");
    expect(verdict(`${folder}forms/use-x.ts`)).toEqual({ ok: true });
    expect(verdict(`${folder}forms/text/use-x.ts`)).toMatchObject({ ok: false, rule: "nesting" });
  });

  it("tells a full lib/ to move one topic into a subfolder, keeping the files the rules name, at places the path check takes", () => {
    const guidance = shape.folderGuidance(lib.slice(0, -1));
    expect(guidance).toContain(`Move the helpers of one topic into a subfolder named after it (${lib}dates/)`);
    expect(guidance).toContain(`the files the rules name, such as ${fixed.join(" and ")}, stay in ${lib}`);
    expect(guidance).not.toMatch(/lib\/ flat/);
    for (const destination of [`${lib}dates/x.ts`, ...fixed.map((file) => `${lib}${file}`)]) expect(verdict(destination), destination).toEqual({ ok: true });
  });

  it("tells a full lib/ area to split a second area, at a place the path check takes", () => {
    const guidance = shape.folderGuidance(`${lib}dates`);
    expect(guidance).toContain(`Split a second area in ${lib}, or move code that one feature alone uses into its module`);
    expect(verdict(`${lib}money/x.ts`)).toEqual({ ok: true });
  });

  it.each([
    ["", ["Move the helpers of one topic into a subfolder", "the files the rules name, such as"]],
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

  it("takes one area subfolder in src/main/app/ and denies a second level", () => {
    expect(verdict("src/main/app/windows/main.ts")).toEqual({ ok: true });
    expect(verdict("src/main/app/windows/main/frame.ts")).toMatchObject({
      ok: false,
      rule: "nesting",
      reason: expect.stringContaining("src/main/app/ permits one area subfolder") as unknown,
    });
  });

  it("denies an area subfolder whose whole name is not kebab-case", () => {
    expect(verdict("src/main/lib/helpers.v2/x.ts")).toMatchObject({ ok: false, rule: "file-name" });
  });

  it("tells a full src/main/lib/ to move one topic into a subfolder, keeping log.ts and open-external.ts, at places the path check takes", () => {
    const guidance = electronVite.folderGuidance("src/main/lib");
    expect(guidance).toContain("Move the helpers of one topic into a subfolder named after it (src/main/lib/dates/)");
    expect(guidance).toContain("such as log.ts and open-external.ts, stay in src/main/lib/");
    for (const file of ["dates/x.ts", "log.ts", "open-external.ts"]) expect(verdict(`src/main/lib/${file}`), file).toEqual({ ok: true });
  });

  it("tells a full area of src/main/lib/ to split a sibling area, at a place the path check takes", () => {
    expect(electronVite.folderGuidance("src/main/lib/dates")).toContain("Split a second area in src/main/lib/");
    expect(verdict("src/main/lib/money/x.ts")).toEqual({ ok: true });
  });

  it("still reports console output in a log.ts inside an area subfolder", () => {
    expect(reportsConsole(expectedRules("src/main/lib/logging/log.ts", "electron"))).toBe(true);
    expect(reportsConsole(expectedRules("src/main/lib/log.ts", "electron"))).toBe(false);
  });
});

describe("the shared lib/ advice of a full folder", () => {
  const full = (folder: string): Record<string, string> =>
    Object.fromEntries(Array.from({ length: 11 }, (_, index) => [`${folder}/file-${index}.ts`, "export {};\n"]));

  it.each(["apps/api", "tooling/api", "scripts/api"])("reaches the library of a workspace at %s", (workspace) => {
    const repo = makeRepo({
      "harness.config.ts": `export default { workspaces: [{ path: "${workspace}", shape: "node-service" }] };\n`,
      ...full(`${workspace}/src/shared/lib`),
      ...full(`${workspace}/src/shared/lib/dates`),
    });
    const [library] = auditPaths(repo.root, [`${workspace}/src/shared/lib/file-0.ts`]);
    expect(library?.message).toContain("Move the helpers of one topic into a subfolder named after it (src/shared/lib/dates/)");
    const [area] = auditPaths(repo.root, [`${workspace}/src/shared/lib/dates/file-0.ts`]);
    expect(area?.message).not.toContain(ROOT_FOLDER_GUIDANCE);
    expect(area?.message).toContain("Split a second area in src/shared/lib/");
  });

  it("keeps the root guidance for a full root tooling folder beside a service", () => {
    const repo = makeRepo({
      "harness.config.ts": 'export default { workspaces: [{ path: "tooling/api", shape: "node-service" }] };\n',
      ...full("tooling/release"),
    });
    const [finding] = auditPaths(repo.root, ["tooling/release/file-0.ts"]);
    expect(finding?.message).toContain(ROOT_FOLDER_GUIDANCE);
  });

  it("does not reach another folder whose path ends with the library's", () => {
    const repo = makeRepo({ ...SHAPES[1]?.files, ...full("public/shared/lib") });
    const [finding] = auditPaths(repo.root, ["public/shared/lib/file-0.ts"]);
    expect(finding?.rule).toBe("folder-size");
    expect(finding?.message).not.toContain("Move the helpers of one topic");
  });
});
