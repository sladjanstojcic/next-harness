import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { consumerRepo } from "../../../testing/template-repo.ts";
import { initHarness } from "../init.ts";
import { toolScripts } from "../tool-configs.ts";

const CONFIG = 'export default {\n  workspaces: [{ path: "tools/kit", shape: "node-client-server", test: "test" }],\n  root: { entries: ["tools"] },\n};\n';
/** A kit as `pnpm init` and a first tsconfig leave it, with one runtime package and a paths alias. */
const FRESH = {
  "package.json": '{\n  "name": "repo",\n  "private": true\n}\n',
  "tools/kit/package.json": JSON.stringify({ name: "kit", private: true, scripts: { test: "node --test test/" }, dependencies: { zod: "4.0.0" } }),
  "tools/kit/tsconfig.json": JSON.stringify({ compilerOptions: { strict: true, paths: { "@/*": ["./src/*"] } }, include: ["src", "test"] }),
  "tools/kit/src/client/tool.ts": 'import { run } from "./app/cli.ts";\n\nrun();\n',
  "tools/kit/src/client/app/cli.ts": "export const run = (): void => undefined;\n",
  "tools/kit/test/cli.test.ts": 'import { run } from "../src/client/app/cli.ts";\n\nrun();\n',
  "harness.config.ts": CONFIG,
};
/** The same kit with both hand steps done: the package only in devDependencies, Node's options set and no paths. */
const DONE = {
  ...FRESH,
  "tools/kit/package.json": JSON.stringify({
    name: "kit",
    private: true,
    scripts: { test: "node --test test/" },
    dependencies: {},
    devDependencies: { zod: "4.0.0" },
  }),
  "tools/kit/tsconfig.json": JSON.stringify({
    compilerOptions: { strict: true, module: "nodenext", noEmit: true, erasableSyntaxOnly: true, verbatimModuleSyntax: true },
    include: ["src", "test"],
  }),
};

const PACKAGES_LINE =
  "Move zod to devDependencies (init does not edit tools/kit/package.json): src/ is delivered without node_modules, so it takes a package's types with import type and nothing else";
const OPTIONS_LINE =
  'Set the compiler options Node runs TypeScript with (init does not edit them in tools/kit/tsconfig.json): "module": "nodenext" (or "node20"), "noEmit": true, "erasableSyntaxOnly": true, "verbatimModuleSyntax": true, no "paths"; imports are relative, with the .ts extension';

const ending = (report: string, line: string): string[] => report.split("\n").filter((each) => each.endsWith(line));

describe("init in a node-client-server folder", () => {
  it("writes the kit's configs, no Vitest config or script and no starter, and prints its two hand steps", () => {
    const repo = consumerRepo(FRESH);
    const { report, ok } = initHarness(repo.root, { force: false, starter: true });
    expect(ok, report).toBe(true);
    expect(repo.read("tools/kit/eslint.config.ts")).toContain('layout: "client-server"');
    expect(repo.read("tools/kit/knip.config.ts")).toContain("harnessKnipClientServer()");
    expect(repo.read("tools/kit/.dependency-cruiser.json")).toContain("dependency-cruiser-client-server.json");
    expect(fs.existsSync(path.join(repo.root, "tools/kit/vitest.config.ts"))).toBe(false);
    const { scripts } = JSON.parse(repo.read("tools/kit/package.json")) as { scripts: Record<string, string> };
    expect(scripts.test).toBe("node --test test/");
    expect(Object.values(scripts).filter((script) => script.includes("vitest"))).toEqual([]);
    expect(scripts.depcruise).toBe("depcruise src test --config .dependency-cruiser.json");
    expect(report).toContain("tools/kit/src: --starter writes nothing here: the node-client-server shape has no starter files");
    expect(fs.existsSync(path.join(repo.root, "tools/kit/src/shared"))).toBe(false);
    expect(ending(report, PACKAGES_LINE)).toHaveLength(1);
    expect(ending(report, OPTIONS_LINE)).toHaveLength(1);
  });

  it("prints neither hand step once both are done", () => {
    const { report, ok } = initHarness(consumerRepo(DONE).root, { force: false, starter: false });
    expect(ok, report).toBe(true);
    expect(report).not.toContain("to devDependencies");
    expect(report).not.toContain("Set the compiler options Node runs");
  });

  it("names in the depcruise script only the folders that exist, and leaves other shapes' script as it was", () => {
    const dir = consumerRepo({
      "kit/src/client/tool.ts": "export {};\n",
      "kit/src/client/app/cli.ts": "export {};\n",
      "kit/test/cli.test.ts": "export {};\n",
    }).root;
    const kit = path.join(dir, "kit");
    const workspace = { path: "kit", tools: "eslint-prettier", next: false } as const;
    expect(toolScripts({ ...workspace, shape: "node-client-server", test: "test" }, kit).depcruise).toBe(
      "depcruise src test --config .dependency-cruiser.json",
    );
    expect(toolScripts({ ...workspace, shape: "node-client-server", test: "test" }, kit)).not.toHaveProperty("test");
    expect(toolScripts({ ...workspace, shape: "node-service" }, kit).depcruise).toBe("depcruise src --config .dependency-cruiser.json");
    fs.rmSync(path.join(kit, "test"), { recursive: true });
    expect(toolScripts({ ...workspace, shape: "node-client-server", test: "test" }, kit).depcruise).toBe("depcruise src --config .dependency-cruiser.json");
  });
});
