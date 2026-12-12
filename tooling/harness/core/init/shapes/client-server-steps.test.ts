import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { consumerRepo } from "../../../testing/template-repo.ts";
import { initHarness } from "../init.ts";
import { toolScripts } from "../tool-configs.ts";

const CONFIG = 'export default {\n  workspaces: [{ path: "tools/kit", shape: "node-client-server", test: "test" }],\n  root: { entries: ["tools"] },\n};\n';
/** A kit as `pnpm init` and a first tsconfig leave it, with one runtime package, a paths alias and an older config's test key. */
const FRESH = {
  "package.json": '{\n  "name": "repo",\n  "private": true\n}\n',
  "tools/kit/package.json": JSON.stringify({ name: "kit", private: true, dependencies: { zod: "4.0.0" } }),
  "tools/kit/tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, paths: { "@/*": ["./src/*"] } }, include: ["src"] }),
  "tools/kit/src/client/tool.ts": 'import { run } from "./app/cli.ts";\n\nrun();\n',
  "tools/kit/src/client/app/cli.ts": "export const run = (): void => undefined;\n",
  "tools/kit/src/client/app/cli.test.ts":
    'import { expect, it } from "vitest";\nimport { run } from "./cli.ts";\n\nit("runs", () => {\n  expect(run()).toBe(undefined);\n});\n',
  "harness.config.ts": CONFIG,
};
/** The same kit with Node's options set and no paths. */
const DONE = {
  ...FRESH,
  "tools/kit/tsconfig.json": JSON.stringify({
    compilerOptions: { strict: true, module: "nodenext", noEmit: true, erasableSyntaxOnly: true, verbatimModuleSyntax: true },
    include: ["src"],
  }),
};

const OPTIONS_LINE =
  'Set the compiler options Node runs TypeScript with (init does not edit them in tools/kit/tsconfig.json): "module": "nodenext" (or "node20"), "noEmit": true, "erasableSyntaxOnly": true, "verbatimModuleSyntax": true, no "paths"; imports are relative, with the .ts extension';

const ending = (report: string, line: string): string[] => report.split("\n").filter((each) => each.endsWith(line));

describe("init in a node-client-server folder", () => {
  it("writes the kit's configs, a Vitest config without the integration tests and its script, no starter, and prints its one hand step", () => {
    const repo = consumerRepo(FRESH);
    const { report, ok } = initHarness(repo.root, { force: false, starter: true });
    expect(ok, report).toBe(true);
    expect(repo.read("tools/kit/eslint.config.ts")).toContain('layout: "client-server"');
    expect(repo.read("tools/kit/knip.config.ts")).toContain("harnessKnipClientServer()");
    expect(repo.read("tools/kit/.dependency-cruiser.json")).toContain("dependency-cruiser-client-server.json");
    expect(repo.read("tools/kit/vitest.config.ts")).toContain("export default harnessVitest({ integration: false });");
    const { scripts } = JSON.parse(repo.read("tools/kit/package.json")) as { scripts: Record<string, string> };
    expect(scripts.test).toBe("vitest run");
    expect(scripts.depcruise).toBe("depcruise src --config .dependency-cruiser.json");
    expect(report).toContain("tools/kit/src: --starter writes nothing here: the node-client-server shape has no starter files");
    expect(fs.existsSync(path.join(repo.root, "tools/kit/src/shared"))).toBe(false);
    expect(report).not.toContain("devDependencies");
    expect(report).not.toContain("own tests");
    expect(ending(report, OPTIONS_LINE)).toHaveLength(1);
  });

  it("prints no hand step once Node's options are set", () => {
    const { report, ok } = initHarness(consumerRepo(DONE).root, { force: false, starter: false });
    expect(ok, report).toBe(true);
    expect(report).not.toContain("Set the compiler options Node runs");
  });

  it("gives the kit Vitest's test script, and a depcruise script of src/ alone", () => {
    const kit = path.join(consumerRepo({ "kit/src/client/tool.ts": "export {};\n", "kit/test/cli.test.ts": "export {};\n" }).root, "kit");
    const scripts = toolScripts({ path: "kit", tools: "eslint-prettier", next: false, shape: "node-client-server" }, kit);
    expect([scripts.test, scripts.depcruise]).toEqual(["vitest run", "depcruise src --config .dependency-cruiser.json"]);
  });
});
