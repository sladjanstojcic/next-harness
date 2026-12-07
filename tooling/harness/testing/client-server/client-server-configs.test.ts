import { describe, expect, it } from "vitest";
import { auditTsconfigs } from "../../core/audit/tsconfig/tsconfig-rules.ts";
import { prettierIgnored } from "../../core/init/ignore-files.ts";
import { toolConfigSteps } from "../../core/init/tool-configs.ts";
import { isLocked } from "../../core/lock.ts";
import { makeRepo } from "../temp-repo.ts";

const TOOL = { path: "tools/kit", shape: "node-client-server", tools: "eslint-prettier", next: false, test: "test" } as const;
const CONFIG = 'export default { workspaces: [{ path: "tools/kit", shape: "node-client-server", test: "test" }], root: { entries: ["tools"] } };\n';
const RECOMMENDED = { strict: true, module: "nodenext", noEmit: true, allowImportingTsExtensions: true, verbatimModuleSyntax: true };
const rules = (options: Record<string, unknown>): string[] =>
  auditTsconfigs(makeRepo({ "harness.config.ts": CONFIG, "tools/kit/tsconfig.json": JSON.stringify({ compilerOptions: options, include: ["src"] }) }).root).map(
    ({ rule, file }) => `${rule} ${file}`,
  );

describe("the configs of a node-client-server workspace", () => {
  it("asks for Node's options for running TypeScript in its tsconfig.json", () => {
    expect(rules(RECOMMENDED)).toEqual(["tsconfig-node tools/kit/tsconfig.json"]);
    expect(rules({ ...RECOMMENDED, erasableSyntaxOnly: true })).toEqual([]);
  });

  it("locks every tsconfig*.json", () => {
    const config = { workspaces: [{ path: "tools/kit", shape: "node-client-server" as const, test: "test" }] };
    expect(isLocked("tools/kit/tsconfig.json", config)).toBe(true);
    expect(isLocked("tools/kit/tsconfig.build.json", config)).toBe(true);
    expect(isLocked("tools/kit/bin/tool.ts", config)).toBe(false);
  });

  it("keeps tsc's build info out of git and pnpm's lockfile out of the format check", () => {
    const repo = makeRepo({ "tools/kit/package.json": "{}\n" });
    expect(toolConfigSteps(repo.root, TOOL, false, false).find(({ target }) => target === "tools/kit/.gitignore")?.detail).toBe("*.tsbuildinfo");
    expect(prettierIgnored(TOOL)).toEqual(["pnpm-lock.yaml"]);
  });
});
