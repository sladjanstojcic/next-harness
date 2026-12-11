import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { ShapeName } from "../../../config.ts";
import { shapeOf } from "../../../shapes/index.ts";
import { FOLDER_SPLIT_ADVICE, FULL_FOLDER_GUIDE } from "../../../shapes/limits.ts";
import { GUIDE_LIMITS, guideName, readGuide } from "./guides.ts";

const SHAPES: readonly ShapeName[] = [
  "next-modules",
  "package",
  "electron-vite",
  "vite-spa",
  "makerkit-app",
  "makerkit-feature",
  "supabase",
  "e2e",
  "pocketbase",
  "node-client-server",
];
const PLACEHOLDERS: Readonly<Record<string, string>> = {
  module: "billing",
  area: "pricing",
  name: "invoice",
  suite: "checkout",
  segment: "invoices",
  collection: "docs",
  locale: "en",
  timestamp: "20261113120000",
  digits: "001",
  NN: "01",
  namespace: "billing",
};
/** A folder the tree names without a file gets one; these folders take only names of their own kind. */
const FILE_IN: Readonly<Record<string, string>> = { hooks: "use-invoice.ts", actions: "invoice-action.ts", assets: "logo.svg" };

/**
 * The file put in a folder the tree lists without one: a route folder under app/ takes a page, other folders a module.
 * Next's app/ is at the top or in src/; a deeper one, such as Electron's src/main/app/, holds no routes.
 */
function fileIn(folder: string): string {
  const parts = folder.split("/").slice(0, -1);
  const last = parts.at(-1) ?? "";
  return FILE_IN[last] ?? (parts.slice(0, 2).includes("app") && !last.startsWith("_") ? "page.tsx" : "invoice.ts");
}

/** Workspace paths the guide's first `text` block names, with placeholders filled and a file in each folder that names none. */
function treePaths(guide: string): string[] {
  const tree = /```text\n([\s\S]*?)```/.exec(guide)?.[1] ?? "";
  const lines = tree.split("\n").filter((line) => line.trim() !== "");
  const parents: string[] = [];
  const paths: string[] = [];
  lines.forEach((line, index) => {
    const depth = (line.length - line.trimStart().length) / 2;
    const nextDepth = ((lines[index + 1] ?? "").length - (lines[index + 1] ?? "").trimStart().length) / 2;
    const names = (line.trim().split(/\s{2,}/)[0] ?? "").split(", ").filter((entry) => !entry.includes(" "));
    for (const entry of names) {
      const filled = entry
        .replace(/<(\w+)>/g, (_, key: string) => PLACEHOLDERS[key] ?? `<${key}>`)
        .replace(/^\*/, "index")
        .replaceAll("*", "");
      const path = `${depth === 0 ? "" : (parents[depth - 1] ?? "")}${filled}`;
      if (!path.endsWith("/")) paths.push(path);
      else if (names.length === 1 && nextDepth > depth) parents[depth] = path;
      else paths.push(`${path}${fileIn(path)}`);
    }
  });
  return paths;
}

describe("the guides", () => {
  it.each(Object.entries(GUIDE_LIMITS))("%s stays within %i lines and has its sections", (name, limit) => {
    const text = readGuide(name);
    expect(text.split("\n").length).toBeLessThanOrEqual(limit);
    const sections =
      name === "common" ? ["## Checks and the lock", "## Repair budget", "## What linters cannot see"] : ["## Architecture and why", "## Where code goes"];
    expect(text.match(/^## .+$/gm)).toEqual(sections);
    expect(text).not.toMatch(/harness:(?:start|end)/);
  });

  it("has a guide for every shape and for the layout without src/", () => {
    for (const shape of SHAPES) expect(() => readGuide(guideName({ shape }))).not.toThrow();
    expect(guideName({ shape: "next-modules", sourceRoot: "" })).toBe("next-modules-root");
    expect(guideName({ shape: "next-modules", sourceRoot: "src/" })).toBe("next-modules");
  });

  it.each([...SHAPES, "next-modules-root"])("%s names only paths its shape accepts", (name) => {
    const shape = name === "next-modules-root" ? shapeOf("next-modules", "") : shapeOf(name as ShapeName);
    const paths = treePaths(readGuide(name));
    expect(paths.length).toBeGreaterThan(0);
    const refused = paths.flatMap((path) => {
      const top = path.split("/")[0] ?? "";
      const known = path.includes("/") ? shape.topFolders.includes(top) : shape.topEntries.includes(top) || shape.topEntryPattern?.test(top) === true;
      const verdict = shape.checkPath(path);
      return !path.includes("<") && known && verdict.ok ? [] : [`${path}: ${verdict.ok ? "not a top entry" : verdict.reason}`];
    });
    expect(refused).toEqual([]);
  });

  it.each(Object.keys(GUIDE_LIMITS))("%s keeps every inline code span on one line", (name) => {
    const prose = readGuide(name).replace(/```[\s\S]*?```/g, "");
    const split = prose.split("\n").filter((line) => (line.match(/`/g) ?? []).length % 2 === 1);
    expect(split).toEqual([]);
  });

  it("pocketbase names its entries, migrations, the require rule and the denied revert, within 40 lines", () => {
    expect(GUIDE_LIMITS.pocketbase).toBe(40);
    const text = readGuide("pocketbase");
    expect(text.split("\n").length).toBeLessThanOrEqual(40);
    for (const named of ["pb_hooks/<name>.pb.ts", "pb_migrations/", "require", "migrate down"]) expect(text).toContain(named);
  });

  it("pocketbase types require by its type argument, declared in types/require.d.ts, and names the widened any", () => {
    const text = readGuide("pocketbase").replace(/\s+/g, " ");
    for (const named of [
      'require<typeof import("./modules/<module>/index.js")>(...)',
      "`lib/` requires no module",
      "no cast",
      "types/require.d.ts",
      "console is denied by lint.",
      "`Omit`",
      "`&`",
    ]) {
      expect(text).toContain(named);
    }
    expect(text).not.toContain("lint pass");
  });

  it("the full-folder guide exists at the path the advice names and stays within 40 lines", () => {
    expect(FOLDER_SPLIT_ADVICE).toContain(`Read ${FULL_FOLDER_GUIDE} `);
    const file = join(import.meta.dirname, "../../../../..", FULL_FOLDER_GUIDE);
    expect(existsSync(file)).toBe(true);
    expect(readFileSync(file, "utf8").trim().split("\n").length).toBeLessThanOrEqual(40);
  });

  it("throws on an unknown name", () => {
    expect(() => readGuide("nope")).toThrow('No guide for "nope"');
  });
});
