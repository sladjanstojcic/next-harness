import { describe, expect, it } from "vitest";
import { makeRepo } from "../../testing/temp-repo.ts";
import { audit, auditChanged } from "./audit.ts";
import { findDuplicateExports } from "./duplicate-exports.ts";

function largeFunction(name: string, parameter: string): string {
  return `export function ${name}(${parameter}: number): number {
    const doubled = ${parameter} * 2;
    const increased = doubled + 1;
    if (increased > 10) return increased - 3;
    return increased + doubled + ${parameter} + 1;
  }`;
}

const original = "src/modules/a/components/calculate-a.ts";
const copy = "src/modules/b/components/calculate-b.ts";
/** Each module's index.ts keeps it from being a one-file module, which a full audit would report too. */
const entries = { "src/modules/a/index.ts": "export {};\n", "src/modules/b/index.ts": "export {};\n" };

describe("findDuplicateExports", () => {
  it("finds renamed 45-node functions and identifies the original", () => {
    const repo = makeRepo({ ...entries, [original]: largeFunction("calculate", "value"), [copy]: largeFunction("compute", "input") }, { agents: true });
    const findings = findDuplicateExports(repo.root, [original, copy]);
    expect(findings).toContainEqual({ rule: "duplicate-export", file: copy, line: 1, message: expect.stringContaining(`${original}#calculate`) as unknown });
    expect(findings).toHaveLength(2);
    expect(findings[0]?.message).toContain("src/shared/");
    expect(audit(repo.root)).toEqual(findings);
  });

  it.each([original, copy])("finds a selected copy against the full inventory: %s", (selected) => {
    const repo = makeRepo({ ...entries, [original]: largeFunction("calculate", "value"), [copy]: largeFunction("compute", "input") });
    expect(findDuplicateExports(repo.root, [selected])).toEqual([expect.objectContaining({ rule: "duplicate-export", file: selected })]);
    expect(auditChanged(repo.root, [selected])).toEqual([]);
  });

  it("names the shape's own place for shared code: a service has no shared/components/", () => {
    const config = 'export default { workspaces: [{ path: "apps/api", shape: "node-service" }], root: { entries: ["apps"] } };\n';
    const [first, second] = ["apps/api/src/modules/a/domain/calculate-a.ts", "apps/api/src/modules/b/domain/calculate-b.ts"];
    const repo = makeRepo({ "harness.config.ts": config, [first]: largeFunction("calculate", "value"), [second]: largeFunction("compute", "input") });
    const [finding] = findDuplicateExports(repo.root, [second]);
    expect(finding?.message.endsWith("put cross-module logic in src/shared/lib/.")).toBe(true);
  });

  it("compares exports inside one workspace only: two apps are two programs", () => {
    const config = 'export default { workspaces: [{ path: "apps/*", shape: "next-modules" }], root: { entries: ["apps"] } };\n';
    const [web, docs, again] = ["apps/web/src/shared/lib/a.ts", "apps/docs/src/shared/lib/a.ts", "apps/web/src/shared/lib/b.ts"];
    const apart = makeRepo({ "harness.config.ts": config, [web]: largeFunction("calculate", "value"), [docs]: largeFunction("calculate", "value") });
    expect(findDuplicateExports(apart.root, [web, docs])).toEqual([]);
    const together = makeRepo({ "harness.config.ts": config, [web]: largeFunction("calculate", "value"), [again]: largeFunction("compute", "input") });
    expect(findDuplicateExports(together.root, [web, again]).map(({ file }) => file)).toEqual([web, again]);
  });

  it("does not flag 10-node idioms", () => {
    const repo = makeRepo({ [original]: "export function a(x: number): number { return x; }", [copy]: "export function b(y: number): number { return y; }" });
    expect(findDuplicateExports(repo.root, [original, copy])).toEqual([]);
  });

  it("preserves literal values in the shape", () => {
    const repo = makeRepo({
      [original]: largeFunction("a", "value"),
      [copy]: largeFunction("b", "input").replace("10", "11"),
    });
    expect(findDuplicateExports(repo.root, [original, copy])).toEqual([]);
  });

  it("covers exported arrow functions with renamed locals", () => {
    const first = largeFunction("a", "value").replace("function a(value: number): number", "const a = (value: number): number =>");
    const second = first.replace("const a =", "const b =").replaceAll("doubled", "twice");
    const repo = makeRepo({ [original]: first, [copy]: second });
    expect(findDuplicateExports(repo.root, [original, copy])).toHaveLength(2);
  });

  it("preserves external names in large functions", () => {
    const repo = makeRepo({
      [original]: largeFunction("a", "value").replace("doubled + 1", "externalA(value)"),
      [copy]: largeFunction("b", "input").replace("doubled + 1", "externalB(input)"),
    });
    expect(findDuplicateExports(repo.root, [original, copy])).toEqual([]);
  });

  it("skips tests, fixtures and vendored code", () => {
    const excluded = ["src/shared/ui/button.tsx", "src/shared/lib/utils.ts", "tooling/harness/copy.test.ts", "src/modules/a/components/test-data.ts"];
    const repo = makeRepo(Object.fromEntries([original, ...excluded].map((file) => [file, largeFunction("calculate", "value")])));
    expect(findDuplicateExports(repo.root, [original, ...excluded])).toEqual([]);
  });

  it("does not compare unexported implementations", () => {
    const repo = makeRepo({ [original]: largeFunction("a", "value"), [copy]: largeFunction("b", "input").replace("export ", "") });
    expect(findDuplicateExports(repo.root, [original, copy])).toEqual([]);
  });
});
