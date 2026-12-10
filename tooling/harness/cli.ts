import fs from "node:fs";

type Main = Pick<typeof import("./cli-main.ts"), "runCli">;
type Io = Parameters<Main["runCli"]>[2];

/** runCli's own fail-closed handling lives in cli-main.ts, so a failure to load that file is judged here the same way. */
function loadFailure(error: unknown, args: string[], io: Io): number {
  const missing = error instanceof Error && "code" in error && error.code === "ERR_MODULE_NOT_FOUND";
  io.stderr(
    missing
      ? "The harness cannot load: its file tooling/harness/cli-main.ts is missing, and an install does not bring it back. Restore or create that file (for example `git checkout -- tooling/harness/cli-main.ts`); every tool call is denied until then, so ask the user to do it in their own terminal.\n"
      : `${error instanceof Error ? error.message : String(error)}\n`,
  );
  if (args[0] !== "hook") return 1;
  try {
    const input: unknown = JSON.parse(io.readInput());
    return typeof input === "object" && input !== null && "hook_event_name" in input && input.hook_event_name === "PreToolUse" ? 2 : 0;
  } catch {
    // an event that does not parse is allowed, as runCli allows it
    return 0;
  }
}

/** Imports nothing from the harness statically, so a missing harness file can never make the hook fail open. */
export async function start(args: string[], io: Io, load: () => Promise<Main> = () => import("./cli-main.ts")): Promise<number> {
  let main: Main;
  try {
    main = await load();
  } catch (error) {
    return loadFailure(error, args, io);
  }
  return main.runCli(args, process.cwd(), io);
}

if (import.meta.main) {
  process.exitCode = await start(process.argv.slice(2), {
    readInput: () => fs.readFileSync(0, "utf8"),
    stdout: (text) => process.stdout.write(text),
    stderr: (text) => process.stderr.write(text),
  });
}
