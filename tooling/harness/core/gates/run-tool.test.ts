import { afterEach, describe, expect, it, vi } from "vitest";
import { makeRepo } from "../../testing/temp-repo.ts";
import { playwright } from "../../tools/analysis.ts";
import { vitest } from "../../tools/vitest.ts";
import { CHECK_PRIORITY, runTool } from "./run-tool.ts";

afterEach(() => vi.unstubAllEnvs());

describe("tool runner", () => {
  it("turns a non-zero exit without parsed findings into a failure", async () => {
    const repo = makeRepo();
    const findings = await runTool(repo.root, { name: "probe", command: [process.execPath, "-e", "process.exit(3)"], findings: () => [] });
    expect(findings).toEqual([{ rule: "probe-failed", file: "", message: "" }]);
  });

  it("runs a check at the lowered priority, so the editor and the dev server stay responsive", async () => {
    const repo = makeRepo();
    const findings = await runTool(repo.root, {
      name: "priority",
      command: [process.execPath, "-e", "process.stdout.write(String(require('node:os').getPriority()))"],
      findings: (stdout) => [{ rule: "priority", file: "", message: stdout }],
    });
    // At least, not equal: a runner already started nicer than CHECK_PRIORITY cannot raise its child back without root.
    expect(Number(findings[0]?.message)).toBeGreaterThanOrEqual(CHECK_PRIORITY);
  });

  it("returns no findings for exit zero", async () => {
    const repo = makeRepo();
    expect(await runTool(repo.root, { name: "probe", command: [process.execPath, "-e", "process.exit(0)"], findings: () => [] })).toEqual([]);
  });

  it("passes stdout and the exit code to the parser without replacing parsed findings", async () => {
    const repo = makeRepo();
    const findings = await runTool(repo.root, {
      name: "probe",
      command: [process.execPath, "-e", "process.stdout.write('problem'); process.exit(3)"],
      findings: (stdout, code) => [{ rule: `parsed-${code}`, file: "a.ts", message: stdout }],
    });
    expect(findings).toEqual([{ rule: "parsed-3", file: "a.ts", message: "problem" }]);
  });

  it("leads with the tool's own error when it died before printing a report the parser can read", async () => {
    const repo = makeRepo();
    const script =
      "process.stderr.write('\\nOops! Something went wrong! :(\\n\\nESLint: 10.9.1\\n\\nError: cannot load the config\\n    at x'); process.exit(2)";
    const parse = (stdout: string) => JSON.parse(stdout) as [];
    const [died] = await runTool(repo.root, { name: "eslint", command: [process.execPath, "-e", script], findings: parse });
    expect(died?.message.split("\n").slice(0, 2)).toEqual(["Error: cannot load the config", "Cannot parse eslint output: Unexpected end of JSON input"]);
    const [garbled] = await runTool(repo.root, { name: "eslint", command: [process.execPath, "-e", "process.stdout.write('{')"], findings: parse });
    expect(garbled?.message.split("\n")[0]).toMatch(/^Cannot parse eslint output: /);
  });

  it("caps fallback diagnostics at the first 40 lines including stderr", async () => {
    const repo = makeRepo();
    const findings = await runTool(repo.root, {
      name: "probe",
      command: [process.execPath, "-e", "process.stderr.write(Array.from({length: 45}, (_, i) => 'line ' + i).join('\\n')); process.exit(1)"],
      findings: () => [],
    });
    expect(findings[0]?.message.split("\n")).toHaveLength(40);
    expect(findings[0]?.message).toMatch(/^line 0\n/);
    expect(findings[0]?.message).toMatch(/\nline 39$/);
  });

  it.each([
    ["Vitest", vitest.all],
    ["Playwright", playwright],
  ] as const)("reports a failing %s run by its last lines, where the failed tests are named", async (runner, step) => {
    const repo = makeRepo();
    const print = "process.stdout.write(Array.from({length: 45}, (_, i) => 'line ' + i).join('\\n') + '\\n FAIL  src/x.test.ts > adds\\n'); process.exit(1)";
    const [finding] = await runTool(repo.root, { ...step(repo.root), command: [process.execPath, "-e", print] });
    const lines = finding?.message.split("\n") ?? [];
    expect(finding?.rule).toBe(`${runner.toLowerCase()}-failed`);
    expect(lines[0]).toBe(`${runner} failed. Its last lines:`);
    expect(lines).toHaveLength(41);
    expect(lines.at(-1)).toBe(" FAIL  src/x.test.ts > adds");
    expect(lines).not.toContain("line 0");
    const hang = "process.stdout.write('running\\n'); setInterval(() => {}, 1000)";
    const [slow] = await runTool(repo.root, { ...step(repo.root), command: [process.execPath, "-e", hang], timeoutMs: 300 });
    expect(slow?.message).toBe("Tool timed out after 300 ms. Its last lines:\nrunning");
  });

  it("reports a failing Playwright run from its report on stdout, not from the web server's log on stderr", async () => {
    const repo = makeRepo();
    const print =
      "process.stdout.write('  1 failed\\n    e2e/x.test.ts:3:1 › signs out\\n'); process.stderr.write('[WebServer] Error: HTTP 401\\n'); process.exit(1)";
    const [finding] = await runTool(repo.root, { ...playwright(repo.root), command: [process.execPath, "-e", print] });
    expect(finding?.message).toBe("Playwright failed. Its last lines:\n  1 failed\n    e2e/x.test.ts:3:1 › signs out");
    const crash = "process.stderr.write('Error: Cannot find module\\n'); process.exit(1)";
    const [silent] = await runTool(repo.root, { ...playwright(repo.root), command: [process.execPath, "-e", crash] });
    expect(silent?.message).toBe("Playwright failed. Its last lines:\nError: Cannot find module");
  });

  it("drops a finding on a git-ignored file, keeps a tracked one an ignore pattern matches, and passes when only ignored ones failed", async () => {
    const repo = makeRepo({ ".gitignore": "out/\n", "kept/.gitignore": "*.gen.js\n", "out/tracked.js": "" });
    repo.git("add", "-f", "out/tracked.js");
    const files = ["out/build.js", "kept/a.gen.js", "out/tracked.js", "src/a.ts", ""];
    const step = {
      name: "probe",
      command: [process.execPath, "-e", "process.exit(1)"],
      findings: () => files.map((file) => ({ rule: "probe", file, message: "x" })),
    };
    expect((await runTool(repo.root, step)).map(({ file }) => file)).toEqual(["out/tracked.js", "src/a.ts", ""]);
    const ignoredOnly = { ...step, findings: () => [{ rule: "probe", file: "out/build.js", message: "x" }] };
    expect(await runTool(repo.root, ignoredOnly)).toEqual([]);
    expect(await runTool(repo.root, { ...ignoredOnly, keepIgnored: true })).toEqual([{ rule: "probe", file: "out/build.js", message: "x" }]);
  });

  it("passes only the allowlisted environment with CI forced to 1", async () => {
    const repo = makeRepo();
    vi.stubEnv("HARNESS_TEST_SECRET", "fixture-only");
    vi.stubEnv("NODE_OPTIONS", "--trace-warnings");
    vi.stubEnv("CI", "0");
    vi.stubEnv("PATH", "/fixture/bin");
    vi.stubEnv("SMOKE_PORT", "43120");
    const findings = await runTool(repo.root, {
      name: "env",
      command: ["/usr/bin/env"],
      findings: (stdout) => [{ rule: "env", file: "", message: stdout }],
    });
    const environment = Object.fromEntries(
      (findings[0]?.message ?? "")
        .trim()
        .split("\n")
        .map((line) => {
          const equals = line.indexOf("=");
          return [line.slice(0, equals), line.slice(equals + 1)];
        }),
    );
    expect(environment).toMatchObject({ CI: "1", PATH: "/fixture/bin", SMOKE_PORT: "43120" });
    expect(environment).not.toHaveProperty("HARNESS_TEST_SECRET");
    expect(environment).not.toHaveProperty("NODE_OPTIONS");
    expect(Object.keys(environment).every((key) => ["PATH", "HOME", "TMPDIR", "LANG", "LC_ALL", "TZ", "USER", "CI", "SMOKE_PORT"].includes(key))).toBe(true);
  });

  it("sets a step's own env over the allowlist, as the browser test database does", async () => {
    const repo = makeRepo();
    vi.stubEnv("SUPABASE_URL", "http://127.0.0.1:54321");
    const findings = await runTool(repo.root, {
      name: "env",
      command: ["/usr/bin/env"],
      env: { SUPABASE_URL: "http://127.0.0.1:40001" },
      findings: (stdout) => [{ rule: "env", file: "", message: stdout }],
    });
    const lines = (findings[0]?.message ?? "").trim().split("\n");
    expect(lines.filter((line) => line.startsWith("SUPABASE_URL="))).toEqual(["SUPABASE_URL=http://127.0.0.1:40001"]);
  });

  it("passes declared and public environment keys without loading example values", async () => {
    const repo = makeRepo({ ".env.example": 'APP_TOKEN=example\nexport APP_MODE="default"\nUNSET_VALUE=example\nCI=0\n' });
    vi.stubEnv("APP_TOKEN", "fixture-token");
    vi.stubEnv("APP_MODE", "fixture-mode");
    vi.stubEnv("UNDECLARED_TOKEN", "fixture-hidden");
    vi.stubEnv("NEXT_PUBLIC_FIXTURE", "public-fixture");
    vi.stubEnv("CI", "0");
    const findings = await runTool(repo.root, {
      name: "env",
      command: [
        process.execPath,
        "-e",
        "process.stdout.write(JSON.stringify({ token: process.env.APP_TOKEN, mode: process.env.APP_MODE, hidden: process.env.UNDECLARED_TOKEN, public: process.env.NEXT_PUBLIC_FIXTURE, unset: process.env.UNSET_VALUE, ci: process.env.CI }))",
      ],
      findings: (stdout) => [{ rule: "env", file: "", message: stdout }],
    });
    expect(JSON.parse(findings[0]!.message)).toEqual({ token: "fixture-token", mode: "fixture-mode", public: "public-fixture", ci: "1" });
  });

  it("reports missing executables and parser errors instead of passing", async () => {
    const repo = makeRepo();
    const missing = await runTool(repo.root, { name: "missing", command: ["/nonexistent/harness-probe"], findings: () => [] });
    expect(missing[0]).toMatchObject({ rule: "missing-failed", file: "" });
    expect(missing[0]?.message).toContain("ENOENT");
    const malformed = await runTool(repo.root, {
      name: "parse",
      command: [process.execPath, "-e", "process.stdout.write('invalid-json')"],
      findings: (stdout) => {
        JSON.parse(stdout);
        return [];
      },
    });
    expect(malformed[0]).toMatchObject({ rule: "parse-failed", file: "" });
  });

  it("kills the whole process group on timeout, including a child holding stdout open", async () => {
    const repo = makeRepo();
    const findings = await runTool(repo.root, {
      name: "deadline",
      command: [process.execPath, "-e", "require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {stdio: 'inherit'});"],
      timeoutMs: 200,
      findings: () => [],
    });
    expect(findings[0]).toMatchObject({ rule: "deadline-failed", file: "" });
    expect(findings[0]?.message).toContain("timed out");
  }, 5_000);

  it("interrupts a timed-out tool first, so it stops a server it started in a process group of its own", async () => {
    const repo = makeRepo();
    const server = "const s = require('node:child_process').spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], {detached: true, stdio: 'ignore'});";
    const stop =
      "process.on('SIGINT', () => { process.kill(-s.pid, 'SIGKILL'); process.exit(130); }); process.stdout.write(s.pid + '\\n'); setInterval(() => {}, 1000);";
    const [finding] = await runTool(repo.root, { name: "e2e", command: [process.execPath, "-e", server + stop], timeoutMs: 300, findings: () => [] });
    const pid = Number(finding?.message.split("\n")[1]);
    const alive = (): boolean => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    for (let tries = 0; alive() && tries < 20; tries += 1) await new Promise((resolve) => setTimeout(resolve, 50));
    const survived = alive();
    if (survived) process.kill(pid, "SIGKILL");
    expect(pid).toBeGreaterThan(0);
    expect(survived).toBe(false);
  }, 5_000);
});
