import { describe, expect, it } from "vitest";
import type { Finding } from "../../core/audit/finding.ts";
import { auditTsconfigs } from "../../core/audit/tsconfig/tsconfig-rules.ts";
import { prettierIgnored } from "../../core/init/ignore-files.ts";
import { toolConfigSteps } from "../../core/init/tool-configs.ts";
import { isLocked } from "../../core/lock.ts";
import { makeRepo } from "../temp-repo.ts";

const TOOL = { path: "tools/kit", shape: "node-client-server", tools: "eslint-prettier", next: false, test: "test" } as const;
const CONFIG = 'export default { workspaces: [{ path: "tools/kit", shape: "node-client-server", test: "test" }], root: { entries: ["tools"] } };\n';
const RECOMMENDED = { strict: true, module: "nodenext", noEmit: true, allowImportingTsExtensions: true, verbatimModuleSyntax: true };
const audit = (options: Record<string, unknown>): Finding[] =>
  auditTsconfigs(makeRepo({ "harness.config.ts": CONFIG, "tools/kit/tsconfig.json": JSON.stringify({ compilerOptions: options, include: ["src"] }) }).root);
const rules = (options: Record<string, unknown>): string[] => audit(options).map(({ rule, file }) => `${rule} ${file}`);
const PATHS =
  "compilerOptions.paths is not as Node runs TypeScript in the options in force for this tsconfig.json: set no paths; imports are relative, with the .ts extension, since Node does not apply tsconfig paths (client-server layout)";

describe("the configs of a node-client-server workspace", () => {
  it("asks for Node's options for running TypeScript in its tsconfig.json", () => {
    expect(rules(RECOMMENDED)).toEqual(["tsconfig-node tools/kit/tsconfig.json"]);
    expect(rules({ ...RECOMMENDED, erasableSyntaxOnly: true })).toEqual([]);
  });

  it("sends paths to relative imports, not to the #/ alias the shape reports, and names its own layout", () => {
    const findings = audit({ strict: true, paths: { "#/*": ["./src/*"] } });
    expect(findings.filter(({ message }) => message.startsWith("compilerOptions.paths ")).map(({ message }) => message)).toEqual([PATHS]);
    expect(findings.length).toBeGreaterThan(1);
    expect(findings.filter(({ message }) => !message.endsWith(" (client-server layout)"))).toEqual([]);
  });

  it("reports a tsconfig that turns strict off", () => {
    expect(rules({ ...RECOMMENDED, erasableSyntaxOnly: true, strict: false })).toEqual(["tsconfig-strict tools/kit/tsconfig.json"]);
  });

  it("locks every tsconfig*.json", () => {
    const config = { workspaces: [{ path: "tools/kit", shape: "node-client-server" as const, test: "test" }] };
    expect(isLocked("tools/kit/tsconfig.json", config)).toBe(true);
    expect(isLocked("tools/kit/tsconfig.build.json", config)).toBe(true);
    expect(isLocked("tools/kit/src/client/tool.ts", config)).toBe(false);
  });

  it("keeps tsc's build info out of git and pnpm's lockfile out of the format check", () => {
    const repo = makeRepo({ "tools/kit/package.json": "{}\n" });
    expect(toolConfigSteps(repo.root, TOOL, false, false).find(({ target }) => target === "tools/kit/.gitignore")?.detail).toBe(
      "*.tsbuildinfo, reports/mutation/, .stryker-tmp/",
    );
    expect(prettierIgnored(TOOL)).toEqual(["pnpm-lock.yaml"]);
  });
});
