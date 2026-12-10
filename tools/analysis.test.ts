import { describe, expect, it } from "vitest";
import type { WorkspaceEntry } from "../config.ts";
import { runTool } from "../core/gates/run-tool.ts";
import { toolScripts } from "../core/init/tool-configs.ts";
import { makeRepo } from "../testing/temp-repo.ts";
import { templateRepo } from "../testing/template-repo.ts";
import { jscpd, JSCPD_CACHE, knip } from "./analysis.ts";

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

describe("the advice of a jscpd finding", () => {
  const advice = (shape: WorkspaceEntry["shape"]): string | undefined => {
    const clone = (name: string) => ({ name, start: 1, end: 9 });
    const report = { duplicates: [{ firstFile: clone("/repo/src/server/a.ts"), secondFile: clone("/repo/src/server/b.ts") }] };
    const { root } = makeRepo({ "report/jscpd-report.json": JSON.stringify(report) });
    return jscpd.report("/repo", `${root}/report`, workspace(shape)).findings("", 0)[0]?.message;
  };

  it("in a node-client-server workspace, the side or src/shared/", () => {
    expect(advice("node-client-server")).toBe(
      "Duplicates src/server/b.ts:1; share the implementation within the side, or in src/shared/ when both sides use it (client-server layout)",
    );
  });

  it("elsewhere, the module or the shared lib folder", () => {
    expect(advice("node-service")).toBe("Duplicates src/server/b.ts:1; share the implementation within the module or in src/shared/lib/.");
  });
});

describe("knip in production mode", () => {
  const helper = 'export const title = "Acme";\nexport const sample = (): string => "notes";\n';
  const test = 'import { expect, it } from "vitest";\nimport { sample } from "./x";\n\nit("samples", () => {\n  expect(sample()).toBe("notes");\n});\n';
  const page = (names: string) =>
    `import { ${names} } from "../shared/lib/x";\n\nexport default function Page() {\n  return <main>{[${names}].join()}</main>;\n}\n`;
  const findings = async (names: string) => {
    const repo = templateRepo({ "src/shared/lib/x.ts": helper, "src/shared/lib/x.test.ts": test, "src/app/page.tsx": page(names) });
    return runTool(repo.root, knip.production(repo.root));
  };

  it("reports an export that only a test imports", async () => {
    const found = await findings("title");
    expect(found.map(({ rule, file, line }) => ({ rule, file, line }))).toEqual([{ rule: "knip-production", file: "src/shared/lib/x.ts", line: 2 }]);
    expect(found[0]?.message).toBe("unused export sample. Only tests import it, if anything does: give it its first production caller or remove the export.");
  }, 60_000);

  it("passes once production code imports it", async () => {
    expect(await findings("title, sample")).toEqual([]);
  }, 60_000);
});
