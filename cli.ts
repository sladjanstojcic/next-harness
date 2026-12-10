import fs from "node:fs";

const args = process.argv.slice(2);

/** runCli's own fail-closed handling lives in cli-main.ts, so a failure to load that file is judged here the same way. */
function loadFailure(error: unknown): number {
  const missing = error instanceof Error && "code" in error && error.code === "ERR_MODULE_NOT_FOUND";
  process.stderr.write(
    missing
      ? "The harness cannot load: its file tooling/harness/cli-main.ts is missing, and an install does not bring it back. Restore or create that file (for example `git checkout -- tooling/harness/cli-main.ts`); every tool call is denied until then, so ask the user to do it in their own terminal.\n"
      : `${error instanceof Error ? error.message : String(error)}\n`,
  );
  if (args[0] !== "hook") return 1;
  try {
    const input: unknown = JSON.parse(fs.readFileSync(0, "utf8"));
    return typeof input === "object" && input !== null && "hook_event_name" in input && input.hook_event_name === "PreToolUse" ? 2 : 0;
  } catch {
    // an event that does not parse is allowed, as runCli allows it
    return 0;
  }
}

let main: typeof import("./cli-main.ts") | undefined;
try {
  main = await import("./cli-main.ts");
} catch (error) {
  process.exitCode = loadFailure(error);
}
if (main !== undefined) {
  process.exitCode = await main.runCli(args, process.cwd(), {
    readInput: () => fs.readFileSync(0, "utf8"),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
}
