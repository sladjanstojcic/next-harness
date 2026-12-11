import { describe, expect, it } from "vitest";
import { loadConfig } from "../../config.ts";
import { isLocked } from "../../core/lock.ts";
import { ELECTRON_CONFIG } from "../../testing/repos/electron-repo.ts";
import { makeRepo } from "../../testing/temp-repo.ts";

const nested = () =>
  makeRepo({
    "harness.config.ts": 'export default { workspaces: [{ path: "apps/*", shape: "electron-vite" }], root: { entries: ["apps"] } };\n',
    "apps/desk/package.json": "{}\n",
  });

describe("the lock in an electron-vite workspace", () => {
  it.each([
    "electron.vite.config.ts",
    "electron-builder.yml",
    "tsconfig.json",
    "tsconfig.base.json",
    "tsconfig.node.json",
    "tsconfig.web.json",
    "eslint.config.ts",
  ])("covers %s at the root", (file) => {
    const repo = makeRepo({ "harness.config.ts": ELECTRON_CONFIG });
    expect(isLocked(file, loadConfig(repo.root), repo.root)).toBe(true);
  });

  it("leaves source and packaging files open, and the same names in a repository without the shape", () => {
    const repo = makeRepo({ "harness.config.ts": ELECTRON_CONFIG });
    const config = loadConfig(repo.root);
    for (const file of ["src/main/index.ts", "components.json", "build/icon.png", "src/main/tsconfig.json.ts"])
      expect(isLocked(file, config, repo.root), file).toBe(false);
    const plain = makeRepo();
    for (const file of ["electron.vite.config.ts", "tsconfig.node.json"]) expect(isLocked(file, loadConfig(plain.root), plain.root), file).toBe(false);
  });

  it("opens a new workspace's configs until a commit holds a file of it", () => {
    const repo = nested();
    const config = loadConfig(repo.root);
    const configs = (app: string): string[] => [`apps/${app}/electron.vite.config.ts`, `apps/${app}/tsconfig.node.json`];
    for (const file of configs("desk")) expect(isLocked(file, config, repo.root), file).toBe(true);
    for (const file of configs("pos")) expect(isLocked(file, config, repo.root), file).toBe(false);
    repo.write("apps/pos/package.json", "{}\n");
    repo.git("add", "-A");
    repo.git("commit", "-q", "-m", "Add pos");
    for (const file of configs("pos")) expect(isLocked(file, config, repo.root), file).toBe(true);
  });
});
