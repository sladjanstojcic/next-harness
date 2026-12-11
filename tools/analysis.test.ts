import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { WorkspaceEntry } from "../config.ts";
import type { Finding } from "../core/audit/finding.ts";
import { runTool } from "../core/gates/run-tool.ts";
import { toolScripts } from "../core/init/tool-configs.ts";
import { makeRepo } from "../testing/temp-repo.ts";
import { templateRepo } from "../testing/template-repo.ts";
import { depcruise, jscpd, JSCPD_CACHE, knip } from "./analysis.ts";

const PRESET_ONLY = 'import { harnessKnip } from "./tooling/harness/presets/knip.ts";\n\nexport default harnessKnip();\n';

const workspace = (shape: WorkspaceEntry["shape"]): WorkspaceEntry => ({
  path: "packages/billing",
  shape,
  tools: "eslint-prettier",
  next: shape === "next-modules",
});

describe("where jscpd writes its report", () => {
  it.each(["package", "electron-vite", "vite-spa", "node-service"] as const)("in a %s workspace, the node_modules cache, since it has no .next/", (shape) => {
    const command = jscpd.check("/repo/packages/billing", workspace(shape)).command.join(" ");
    expect(command).toContain(`--output ${JSCPD_CACHE}`);
    expect(toolScripts(workspace(shape)).jscpd).toMatch(new RegExp(`--output ${JSCPD_CACHE}$`));
  });

  it("in a Next app, the preset's .next/jscpd/", () => {
    expect(jscpd.check("/repo/apps/web", workspace("next-modules")).command).not.toContain("--output");
    expect(toolScripts(workspace("next-modules")).jscpd).not.toContain("--output");
  });
});

describe("the depcruise report the Done gate reads", () => {
  const dependency = (resolved: string, couldNotResolve = false, coreModule = false) => ({ resolved, couldNotResolve, coreModule });
  const report = (modules: { source: string; dependencies: ReturnType<typeof dependency>[] }[], summary: object = { violations: [] }) =>
    JSON.stringify({ modules, summary });
  const run = (root: string, stdout: string, shape: WorkspaceEntry["shape"] = "next-modules", extra: Partial<WorkspaceEntry> = {}) => {
    let affected = new Set<string>();
    const findings = depcruise.report(root, { ...workspace(shape), ...extra }, new Set(["src/a.ts"]), (result) => (affected = result)).findings(stdout, 0);
    return { findings: findings.map(({ rule, file, message }) => ({ rule, file, message })), affected: [...affected].sort() };
  };

  it("affects every importer of a changed file, and each file whose import does not resolve to an installed package", () => {
    const { root } = makeRepo({
      "package.json": JSON.stringify({ dependencies: { zod: "4.0.0" }, devDependencies: { "@acme/ui": "1.0.0" } }),
      "node_modules/zod/package.json": "{}",
    });
    const stdout = report([
      { source: "src/a.ts", dependencies: [dependency("src/c.ts")] },
      { source: "src/b.ts", dependencies: [dependency("src/a.ts")] },
      { source: "src/c.ts", dependencies: [dependency("src/b.ts"), dependency("fs", false, true)] },
      { source: "src/d.ts", dependencies: [dependency("src/e.ts")] },
      { source: "src/f.ts", dependencies: [dependency("./gone", true)] },
      { source: "src/g.ts", dependencies: [dependency("zod/mini", true)] },
      { source: "src/h.ts", dependencies: [dependency("@acme/ui/button", true)] },
      { source: "src/i.ts", dependencies: [dependency("@/shared/lib/gone", true)] },
    ]);
    expect(run(root, stdout).affected).toEqual(["src/a.ts", "src/b.ts", "src/c.ts", "src/f.ts", "src/h.ts", "src/i.ts"]);
  });

  describe("the advice of a violation", () => {
    const violation = (name: string, comment?: string) => ({ rule: { name, comment }, from: "src/modules/notes/a.ts", to: "src/modules/ads/b.ts" });
    const summary = {
      ruleSetUsed: { forbidden: [{ name: "main-not-renderer", comment: "The main process never imports the renderer." }] },
      violations: [violation("main-not-renderer"), violation("no-deep-import", "Import a module through its index.ts.")],
    };
    const advice = (shape: WorkspaceEntry["shape"], extra: Partial<WorkspaceEntry> = {}, used: object = summary) =>
      run(makeRepo({ "package.json": "{}" }).root, report([], used), shape, extra).findings.map(({ message }) => message.split(". ").slice(1).join(". "));

    it("is the rule's own comment, or the comment the preset gives the rule in an Electron, Vite or Node workspace", () => {
      const own = "Import a module through its index.ts.";
      expect(advice("electron-vite")).toEqual(["The main process never imports the renderer.", own]);
      expect(advice("node-service")).toEqual(["The main process never imports the renderer.", own]);
      expect(advice("vite-spa")).toEqual(["The main process never imports the renderer.", own]);
    });

    it("is the module advice where the preset's comments do not apply or the report names no rule set", () => {
      const fallback = "Keep imports within the module or use its public API; cross-cutting code belongs in src/shared/lib/.";
      expect(advice("next-modules")[0]).toBe(fallback);
      expect(advice("vite-spa", {}, { violations: summary.violations })[0]).toBe(fallback);
    });

    it("names paths without src/ in a workspace with app/ at its top", () => {
      expect(advice("next-modules", { sourceRoot: "" })[0]).toBe(
        "Keep imports within the module or use its public API; cross-cutting code belongs in shared/lib/.",
      );
    });

    it("keeps the violation's own file and rule", () => {
      const [first] = run(makeRepo({ "package.json": "{}" }).root, report([], summary)).findings;
      expect(first).toEqual({
        rule: "main-not-renderer",
        file: "src/modules/notes/a.ts",
        message:
          "src/modules/notes/a.ts → src/modules/ads/b.ts. Keep imports within the module or use its public API; cross-cutting code belongs in src/shared/lib/.",
      });
    });
  });
});

describe("the advice of a jscpd finding", () => {
  const advice = (shape: WorkspaceEntry["shape"]): string | undefined => {
    const clone = (name: string) => ({ name, start: 1, end: 9 });
    const report = { duplicates: [{ firstFile: clone("/repo/src/server/a.ts"), secondFile: clone("/repo/src/server/b.ts") }] };
    const { root } = makeRepo({ "report/jscpd-report.json": JSON.stringify(report) });
    return jscpd.report("/repo", `${root}/report`, workspace(shape)).findings("", 0)[0]?.message;
  };

  it("in a node-client-server workspace, the module, the side's lib/ or src/shared/", () => {
    expect(advice("node-client-server")).toBe(
      "Duplicates src/server/b.ts:1; share the implementation within the module, in the side's lib/ when several of its modules use it, or in src/shared/ when both sides use it (client-server layout)",
    );
  });

  it("elsewhere, the module or the shared lib folder", () => {
    expect(advice("node-service")).toBe("Duplicates src/server/b.ts:1; share the implementation within the module or in src/shared/lib/.");
  });
});

describe("knip in production mode", () => {
  const test = 'import { expect, it } from "vitest";\nimport { sample } from "./x";\n\nit("samples", () => {\n  expect(sample()).toBe("notes");\n});\n';
  const page = (names: string) =>
    `import { ${names} } from "../shared/lib/x";\n\nexport default function Page() {\n  return <main>{[${names}].join()}</main>;\n}\n`;
  const production = async (files: Record<string, string>) => {
    const repo = templateRepo({ "src/shared/lib/x.test.ts": test, ...files });
    return runTool(repo.root, knip.production(repo.root));
  };
  const placed = (found: Finding[]) => found.map(({ rule, file, line }) => ({ rule, file, line }));

  it("reports a file that only its test imports", async () => {
    const found = await production({ "src/shared/lib/x.ts": 'export const sample = (): string => "notes";\n' });
    expect(placed(found)).toEqual([{ rule: "knip-production", file: "src/shared/lib/x.ts", line: undefined }]);
    expect(found[0]?.message).toBe("unused file src/shared/lib/x.ts. No production code imports it: give it its first production caller or remove the file.");
  }, 60_000);

  const helper = 'export const title = "Acme";\nexport const sample = (): string => "notes";\n';

  it("reports an export that only a test imports, in a file production code imports", async () => {
    const found = await production({ "src/shared/lib/x.ts": helper, "src/app/page.tsx": page("title") });
    expect(placed(found)).toEqual([{ rule: "knip-production", file: "src/shared/lib/x.ts", line: 2 }]);
    expect(found[0]?.message).toBe("unused export sample. No production code imports it: give it its first production caller or remove the export.");
  }, 60_000);

  it("passes once production code imports it", async () => {
    expect(await production({ "src/shared/lib/x.ts": helper, "src/app/page.tsx": page("title, sample") })).toEqual([]);
  }, 60_000);

  const fixtureTest =
    'import { expect, it } from "vitest";\nimport { stand } from "./x.fixture";\n\nit("stands in", () => {\n  expect(stand()).toBe("notes");\n});\n';

  it("judges no fixture, whose exports only tests use, and the step passes", async () => {
    const found = await production({ "src/shared/lib/x.test.ts": fixtureTest, "src/shared/lib/x.fixture.ts": 'export const stand = (): string => "notes";\n' });
    expect(found).toEqual([]);
  }, 60_000);

  it("still reports a production export that only a fixture imports", async () => {
    const fixture = 'import { sample } from "./x";\n\nexport const stand = (): string => sample();\n';
    const found = await production({
      "src/shared/lib/x.test.ts": fixtureTest,
      "src/shared/lib/x.fixture.ts": fixture,
      "src/shared/lib/x.ts": helper,
      "src/app/page.tsx": page("title"),
    });
    expect(placed(found)).toEqual([{ rule: "knip-production", file: "src/shared/lib/x.ts", line: 2 }]);
  }, 60_000);

  it("judges no script in scripts/ that no production entry imports, where the project's knip config is the preset alone", async () => {
    const repo = templateRepo({ "knip.config.ts": PRESET_ONLY, "scripts/x.ts": 'export const label = "notes";\nconsole.log(label);\n' });
    expect(await runTool(repo.root, knip.production(repo.root))).toEqual([]);
  }, 60_000);
});

describe("knip in a consumer's default mode, where the knip config is the preset alone", () => {
  const manifest = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, "../../../package.json"), "utf8")) as { devDependencies: object };
  const withSass = JSON.stringify({ ...manifest, devDependencies: { ...manifest.devDependencies, sass: "1.94.2" } });

  it.each([
    ["without", {}],
    ["with", { "scripts/x.ts": 'console.log("notes");\n' }],
  ])(
    "reports an unused stylesheet a declared compiler reads, %s scripts/",
    async (_, scripts) => {
      const repo = templateRepo({ "knip.config.ts": PRESET_ONLY, "package.json": withSass, "src/app/orphan.scss": "main { color: red; }\n", ...scripts });
      const found = await runTool(repo.root, knip.report(repo.root));
      expect(found.filter(({ file }) => file === "src/app/orphan.scss").map(({ rule }) => rule)).toEqual(["knip-files"]);
    },
    60_000,
  );
});

describe("knip in this repository's default mode", () => {
  it("still sees every extension knip knows by default", async () => {
    const repo = templateRepo({ "src/shared/lib/orphan.mts": "export const orphan = 1;\n" });
    const found = await runTool(repo.root, knip.report(repo.root));
    expect(found.filter(({ file }) => file === "src/shared/lib/orphan.mts").map(({ rule }) => rule)).toEqual(["knip-files"]);
  }, 60_000);
});
