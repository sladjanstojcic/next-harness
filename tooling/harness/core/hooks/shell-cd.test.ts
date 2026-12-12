import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { makeRepo } from "../../testing/temp-repo.ts";
import { parseEvent } from "./event.ts";
import { checkGuards } from "./guards.ts";

const denialAt = (root: string, cwd: string, ...lines: string[]) =>
  checkGuards(
    parseEvent("claude", { session_id: "s", cwd, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command: lines.join("\n") } }, root),
    root,
  );
const guardOf = (root: string, ...lines: string[]): string | null => denialAt(root, root, ...lines)?.guard ?? null;
const UNKNOWN = "The harness cannot tell which folder this command is in after that `cd`; remove by absolute path.";
const removals: [string, (target: string) => string][] = [
  ["rm", (target) => `rm -rf ${target}`],
  ["find -delete", (target) => `find ${target} -delete`],
];
const links: string[] = [];
afterEach(() => {
  vi.unstubAllEnvs();
  for (const link of links.splice(0)) fs.rmSync(link, { recursive: true, force: true });
});
/** A path to the checkout that a `cd` reads unquoted: the fixture's own path holds a space. */
const plainPath = (root: string): string => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "notes-"));
  links.push(folder);
  fs.symlinkSync(root, path.join(folder, "repo"));
  return path.join(folder, "repo");
};

describe("removals in the temp folder", () => {
  it.each(removals)("allows a target inside the temp folder: %s", (_, remove) => {
    const { root } = makeRepo();
    for (const target of ["/tmp/work/check.log", path.join(os.tmpdir(), "work", "check.log"), "/private/tmp/work/check.log"]) {
      expect(guardOf(root, remove(target))).toBeNull();
    }
  });

  it.each(removals)("denies the temp folder itself: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, remove("/tmp"))).toBe("rm-outside-repo");
    expect(guardOf(root, remove(os.tmpdir()))).toBe("rm-outside-repo");
  });

  it.each(removals)("denies a temp folder that sits inside another temp folder: %s", (_, remove) => {
    const { root } = makeRepo();
    vi.stubEnv("TMPDIR", "/tmp/notes-scratch");
    expect(guardOf(root, remove("/tmp/notes-scratch"))).toBe("rm-outside-repo");
    expect(guardOf(root, remove("/tmp/notes-scratch/check.log"))).toBeNull();
  });

  it.each(removals)("denies a temp folder inside the checkout and the folder that holds it: %s", (_, remove) => {
    const { root } = makeRepo();
    vi.stubEnv("TMPDIR", path.join(root, "scratch", "tmp"));
    expect(guardOf(root, remove("scratch/tmp"))).toBe("rm-outside-repo");
    expect(guardOf(root, remove("scratch"))).toBe("rm-outside-repo");
    expect(guardOf(root, remove("scratch/tmp/check.log"))).toBeNull();
  });

  it.each(removals)("keeps every character of a literal file name: %s", (_, remove) => {
    const { root } = makeRepo();
    vi.stubEnv("TMPDIR", path.join(root, "holder", "tmp"));
    fs.mkdirSync(path.join(root, "holder", "tmp"), { recursive: true });
    fs.writeFileSync(path.join(root, "holder)"), "");
    expect(guardOf(root, remove('"holder)"'))).toBeNull();
    expect(guardOf(root, remove("'holder`'"))).toBeNull();
    expect(guardOf(root, remove("holder"))).toBe("rm-outside-repo");
  });

  it("keeps a literal file name when the command's own path holds parentheses", () => {
    const { root } = makeRepo();
    fs.writeFileSync(path.join(root, ".git)"), "");
    expect(guardOf(root, '"/opt/tools (local)/rm" -rf ".git)"')).toBeNull();
    expect(guardOf(root, '"/opt/tools (local)/find" ".git)" -delete')).toBeNull();
    expect(guardOf(root, 'rm -rf ".git)"')).toBeNull();
    expect(guardOf(root, "echo $(rm -rf .git)")).toBe("rm-outside-repo");
    expect(guardOf(root, "echo `find .git -delete`")).toBe("rm-outside-repo");
  });

  it.each(removals)("denies a link in the temp folder that points outside it: %s", (_, remove) => {
    const { root } = makeRepo();
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "notes-"));
    links.push(folder);
    fs.symlinkSync(os.homedir(), path.join(folder, "home"));
    expect(guardOf(root, remove(path.join(folder, "home", "x")))).toBe("rm-outside-repo");
  });

  it.each(removals)("allows a sibling of a checkout that sits in the temp folder: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, remove("../notes"))).toBeNull();
    expect(guardOf(root, `cd .. && ${remove("notes")}`)).toBeNull();
  });

  it.each(removals)("denies the checkout and every folder that holds it: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, remove(".."))).toBe("rm-outside-repo");
    expect(guardOf(root, remove(`"${path.dirname(root)}"`))).toBe("rm-outside-repo");
    expect(guardOf(root, `cd .. && ${remove("repo")}`)).toBe("rm-outside-repo");
  });
});

describe("removals after cd", () => {
  it.each(removals)("follows cd into the repository: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(denialAt(root, os.homedir(), remove(".playwright-mcp"))?.guard).toBe("rm-outside-repo");
    const repo = plainPath(root);
    expect(denialAt(root, os.homedir(), `cd ${repo} && ${remove(".playwright-mcp")}`)).toBeNull();
    expect(denialAt(root, os.homedir(), `cd ${repo}; ${remove(".playwright-mcp")}`)).toBeNull();
    expect(denialAt(root, os.homedir(), `cd ${repo}`, "git rm -q test/a.test.ts")).toBeNull();
  });

  it.each(removals)("follows cd out of the repository: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, `cd /tmp/work && cd ../.. && ${remove("other")}`)).toBe("rm-outside-repo");
  });

  it.each(removals)("follows cd into the temp folder: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, `cd /tmp/work && ${remove("out")}`)).toBeNull();
  });

  it.each(removals)("follows cd to the home folder: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, `cd "$HOME" && ${remove("Documents")}`)).toBe("rm-outside-repo");
    expect(guardOf(root, `cd ~ && ${remove("x")}`)).toBe("rm-outside-repo");
    expect(guardOf(root, `cd && ${remove("x")}`)).toBe("rm-outside-repo");
  });

  it.each(removals)("denies a relative target after a cd it cannot read: %s", (_, remove) => {
    const { root } = makeRepo();
    const repo = plainPath(root);
    const unreadable = ['cd "$DIR"', "cd -", "cd $(pwd)", `pushd ${repo}`, "popd", "cd '$HOME'", 'cd "notes;dir"', "cd notes\\ dir", "cd notes*"];
    for (const unread of [...unreadable, 'cd "notes"', "cd 'notes'"]) {
      const denial = denialAt(root, root, `${unread} && ${remove("x")}`);
      expect(denial?.guard).toBe("rm-outside-repo");
      expect(denial?.reason).toBe(UNKNOWN);
      expect(guardOf(root, `${unread} && ${remove(`"${root}/x"`)}`)).toBeNull();
      expect(guardOf(root, unread, `cd ${repo}`, remove("x"))).toBeNull();
    }
  });

  it.each(removals)("does not know the folder after a cd followed by ||, a pipe or &: %s", (_, remove) => {
    const { root } = makeRepo();
    const repo = plainPath(root);
    for (const operator of ["||", "|", "&"]) {
      expect(denialAt(root, os.homedir(), `cd ${repo} ${operator} ${remove("x")}`)?.reason).toBe(UNKNOWN);
      expect(denialAt(root, os.homedir(), `cd ${repo} && git status ${operator} ${remove("x")}`)?.reason).toBe(UNKNOWN);
      expect(guardOf(root, `git status ${operator} ${remove("x")}`)).toBeNull();
    }
  });

  it.each(removals)("judges a removal inside the argument of a cd: %s", (_, remove) => {
    const { root } = makeRepo();
    expect(guardOf(root, `cd $( ${remove("~/x")} )`)).toBe("rm-outside-repo");
    expect(guardOf(root, `cd $(${remove("~/x")})`)).toBe("rm-outside-repo");
    expect(guardOf(root, `cd \`${remove("~/x")}\``)).toBe("rm-outside-repo");
    expect(guardOf(root, `cd $(${remove("..")})`)).toBe("rm-outside-repo");
  });

  it.each(removals)("denies a relative removal in a command whose cd runs a substitution: %s", (_, remove) => {
    const { root } = makeRepo();
    for (const cd of [`cd "$(${remove("x")})"`, `cd "\`${remove("x")}\`"`, `cd $(${remove("x")})`, `cd "a$(${remove("x")})"`]) {
      expect(denialAt(root, root, cd)?.reason).toBe(UNKNOWN);
    }
    expect(guardOf(root, `cd "$(${remove("~/x")})"`)).toBe("rm-outside-repo");
    expect(guardOf(root, `cd "$(git rev-parse --show-toplevel)" && git status`)).toBeNull();
  });

  it.each(removals)("does not know the folder after a cd the shell may skip: %s", (_, remove) => {
    const { root } = makeRepo();
    const repo = plainPath(root);
    for (const skipped of [`git status || cd ${repo}`, `git status && cd ${repo}`, `git status | cd ${repo}`, `cd /tmp && cd ${repo}`]) {
      expect(denialAt(root, os.homedir(), `${skipped}; ${remove("x")}`)?.reason).toBe(UNKNOWN);
      expect(denialAt(root, os.homedir(), skipped, remove("x"))?.reason).toBe(UNKNOWN);
    }
    expect(denialAt(root, os.homedir(), `git status || cd ${repo} && ${remove("x")}`)?.reason).toBe(UNKNOWN);
  });

  it.each(removals)("reads a line that ends with &&, || or | as going on: %s", (_, remove) => {
    const { root } = makeRepo();
    const repo = plainPath(root);
    for (const operator of ["&&", "||", "|"]) {
      expect(denialAt(root, os.homedir(), `git status ${operator}`, `cd ${repo}`, remove("x"))?.reason).toBe(UNKNOWN);
      expect(denialAt(root, os.homedir(), `git status ${operator} `, "", `cd ${repo}`, remove("x"))?.reason).toBe(UNKNOWN);
    }
    expect(denialAt(root, os.homedir(), `cd ${repo} &&`, remove("x"))).toBeNull();
  });

  it.each(removals)("reads a line as going on when a comment follows its operator: %s", (_, remove) => {
    const { root } = makeRepo();
    const repo = plainPath(root);
    expect(denialAt(root, os.homedir(), "false && # skip", `cd ${repo}`, remove("x"))?.reason).toBe(UNKNOWN);
    expect(denialAt(root, root, "git status && # go", `cd ${os.homedir()}`, remove("x"))?.reason).toBe(UNKNOWN);
    expect(denialAt(root, os.homedir(), `cd ${repo} && # go`, remove("x"))).toBeNull();
  });

  it.each(removals)("keeps the documented limit: a cd that fails and recovers before ; is followed: %s", (_, remove) => {
    const { root } = makeRepo();
    const repo = plainPath(root);
    expect(denialAt(root, os.homedir(), `cd ${repo} || echo failed; ${remove("x")}`)).toBeNull();
  });

  it.each(removals)("follows a cd the removal depends on or that starts its command: %s", (_, remove) => {
    const { root } = makeRepo();
    const repo = plainPath(root);
    expect(denialAt(root, os.homedir(), `git status && cd ${repo} && ${remove("x")}`)).toBeNull();
    expect(denialAt(root, os.homedir(), `cd ${repo} || exit 1; ${remove("x")}`)).toBeNull();
    expect(denialAt(root, os.homedir(), `cd ${repo}; git status || ${remove("x")}`)).toBeNull();
  });
});
