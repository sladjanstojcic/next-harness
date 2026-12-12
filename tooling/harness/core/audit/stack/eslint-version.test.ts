import { describe, expect, it } from "vitest";
import { makeRepo } from "../../../testing/temp-repo.ts";
import { auditEslintVersion } from "./eslint-version.ts";

const CONFIG =
  'export default { workspaces: [{ path: "apps/web", shape: "next-modules", next: true }, { path: "apps/notes", shape: "next-modules", tools: "oxc" }] };\n';
const eslint = (version: string): string => JSON.stringify({ name: "eslint", version });

function repo(web: string): string {
  return makeRepo({
    "harness.config.ts": CONFIG,
    "pnpm-lock.yaml": "lockfileVersion: '9.0'\n",
    "apps/web/package.json": "{}\n",
    "apps/web/node_modules/eslint/package.json": eslint(web),
    "apps/notes/package.json": "{}\n",
    "apps/notes/node_modules/eslint/package.json": eslint("9.39.5"),
  }).root;
}

describe("the ESLint a workspace runs", () => {
  it("is reported below 10.0.0, with the command that installs the harness's version", () => {
    expect(auditEslintVersion(repo("9.39.5"))).toEqual([
      {
        rule: "eslint-version",
        file: "apps/web/package.json",
        message: "ESLint 9.39.5 is older than 10.0.0, the oldest the harness supports. Install it: (cd apps/web && pnpm add -D eslint@10.16.0)",
      },
    ]);
  });

  it("passes at 10.0.0, and is not looked at in an oxc workspace", () => {
    expect(auditEslintVersion(repo("10.0.0"))).toEqual([]);
  });

  it("passes where no ESLint is installed, which init's step and the lint step cover", () => {
    const root = makeRepo({ "harness.config.ts": CONFIG, "apps/web/package.json": "{}\n", "apps/notes/package.json": "{}\n" }).root;
    expect(auditEslintVersion(root)).toEqual([]);
  });

  it("is not looked at in a config-only package, where init asks for nothing and no tool runs", () => {
    const root = makeRepo({
      "harness.config.ts": 'export default { workspaces: [{ path: "packages/eslint-config", shape: "package" }] };\n',
      "packages/eslint-config/package.json": "{}\n",
      "packages/eslint-config/node_modules/eslint/package.json": eslint("9.39.5"),
    }).root;
    expect(auditEslintVersion(root)).toEqual([]);
  });
});
