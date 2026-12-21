import path from "node:path";
import { loadConfig, workspaceOf } from "../../config.ts";
import { classify, legacyInvalidFindings, readLegacy } from "../classes.ts";
import { INIT_FORCE_COMMAND, isLocked, lockReason, UNLOCK_COMMAND, unlocked } from "../lock.ts";
import { isIgnored } from "../state/git-ignore.ts";
import { checkPath, isGeneratedIn, isVendoredIn, resolveHarness, sourceRootAt, type Harness } from "../path-check.ts";
import type { HookEvent } from "./event.ts";
import { namesHarnessState } from "./harness-state-guard.ts";
import { isNestedLintConfig, LINT_CONFIG_RULE, lintConfigReason } from "./lint-config-guard.ts";
import { type Applied, isAppliedMigration, isMigration, MIGRATION_RULE, migrationReason, sessionApplied } from "./migration-guard.ts";
import { isInside, realPath, removesOutside, shellLines } from "./shell.ts";
export interface Denial {
  guard: string;
  reason: string;
}
/** Option tokens a CLI skips while looking for its subcommand: `--debug`, `--workdir apps/web`, `-x a,b`. */
const OPTIONS = String.raw`(?:\s+-{1,2}[\w-]+(?:[=\s]\S+)?)*`;
const SUPABASE_CLI = String.raw`\bsupabase(?:@\S+)?\)?${OPTIONS}`;
const POCKETBASE_MIGRATE = String.raw`(?:^|[\s/"'(;&|])pocketbase(?:\.exe)?${OPTIONS}\s+migrate${OPTIONS}`;
/** Under `localDatabaseReset: "user"`: the local reset, and a stop that deletes the stack's data volumes. */
const LOCAL_RESET = new RegExp(String.raw`${SUPABASE_CLI}\s+(?:db${OPTIONS}\s+reset\b|stop\b[^;&|\n]*--no-backup\b)`, "i");
const shellGuards = [
  {
    guard: "destructive-prisma",
    pattern:
      /\bprisma\s+(migrate\s+(reset|dev)\b|db\s+(execute|pull)\b|db\s+push\b[^;&|]*--(force-reset|accept-data-loss))|PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION/i,
    reason: "Run destructive migrations by the user's hand; schema changes belong in reviewed migrations, while prisma generate and non-force db push pass.",
  },
  {
    guard: "drizzle-push",
    pattern: new RegExp(
      String.raw`\bdrizzle-kit(?:@\S+)?${OPTIONS}\s+push\b(?![^;&|\n]*--explain\b)|\b(?:pnpm|npm|yarn|bun|npx|turbo)\b[^;&|\n]*\bdb:push\b`,
      "i",
    ),
    reason:
      "drizzle-kit push changes the database without a migration; create one with drizzle-kit generate and leave applying it to the user. drizzle-kit push --explain only prints the SQL.",
  },
  {
    guard: "destructive-supabase",
    pattern: /\bsupabase\s+db\s+reset\b[^;&|\n]*--(project-ref|linked)\b/i,
    reason: "Reset only the local stack with supabase db reset; linked-project schema changes belong in reviewed migrations applied by the user.",
  },
  ...[
    { guard: "supabase-push", pattern: new RegExp(String.raw`${SUPABASE_CLI}\s+db${OPTIONS}\s+push\b`, "i") },
    { guard: "supabase-link", pattern: new RegExp(String.raw`${SUPABASE_CLI}\s+link(?![\w-])`, "i") },
    { guard: "supabase-migration-up", pattern: new RegExp(String.raw`${SUPABASE_CLI}\s+migration${OPTIONS}\s+up\b[^;&|\n]*--linked\b`, "i") },
    { guard: "supabase-deploy", pattern: /\b(?:pnpm|npm|yarn|bun|npx|turbo)\b[^;&|]*\bsupabase:deploy\b/i },
  ].map((guard) => ({
    ...guard,
    reason: "Applying schema changes to a linked project is the user's step; leave migrations committed and ask them to deploy.",
  })),
  {
    guard: "pocketbase-migrate-down",
    pattern: new RegExp(String.raw`${POCKETBASE_MIGRATE}\s+down\b`, "i"),
    reason: "Reverting applied migrations drops what they created; write a new migration that undoes the change and let the user run it.",
  },
  {
    guard: "pocketbase-history-sync",
    pattern: new RegExp(String.raw`${POCKETBASE_MIGRATE}\s+history-sync\b`, "i"),
    reason: "Rewriting the record of applied migrations is the user's step; leave the migration files as they are and ask them.",
  },
  {
    guard: "harness-telemetry",
    pattern: /\bblocks\b[^|&;\n]*--false\b/,
    reason: "Marking a false block is the user's judgement: name the wrong block in your handoff and let them run `pnpm harness:blocks --false <id>`.",
  },
  {
    guard: "git-force-push",
    pattern:
      /\bgit(?:\s+(?:-C|-c|--git-dir|--work-tree)\s+(?:"[^"]*"|'[^']*'|[^\s;&|]+))*\s+push\b[^;&|]*(\s-[a-z]*f[a-z]*(?=\s|$)|--force(-with-lease|-if-includes)?\b|\s\+\S)/i,
    reason: "Push normally; history rewrites belong in the user's own Git workflow.",
  },
];

function shellDenial(command: string, cwd: string, root: string): Denial | null {
  if (UNLOCK_COMMAND.test(command)) {
    return { guard: "harness-lock", reason: "Unlocking the harness is the user's step: ask them to run `pnpm harness:unlock` in their own terminal." };
  }
  if (namesHarnessState(command)) {
    return {
      guard: "harness-state",
      reason: "The harness keeps its own state in .git/harness; read it through the harness CLI (`pnpm harness:blocks`) and leave the files to the hooks.",
    };
  }
  if (INIT_FORCE_COMMAND.test(command) && !unlocked(root)) {
    return {
      guard: "harness-lock",
      reason: "`init --force` replaces locked harness wiring: ask the user to run it in their own terminal, or to unlock the harness first.",
    };
  }
  const lines = shellLines(command);
  const unquoted = lines
    .replace(/\\(.)/g, "$1")
    .replace(/\$(?=["'])/g, "")
    .replace(/["']/g, "");
  for (const guard of shellGuards) {
    if (guard.pattern.test(lines) || guard.pattern.test(unquoted)) return { guard: guard.guard, reason: guard.reason };
  }
  if ((LOCAL_RESET.test(command) || LOCAL_RESET.test(unquoted)) && loadConfig(root).localDatabaseReset === "user") {
    return {
      guard: "supabase-local-reset",
      reason:
        "Only the user resets this project's local database; apply a new migration to the local stack with `supabase migration up` and give tests their own rows.",
    };
  }
  const removal = removesOutside(command, cwd, root) && removesOutside(command, cwd, root, loadConfig(root).remoteCommands);
  if (removal === "unknown-folder") {
    return { guard: "rm-outside-repo", reason: "The harness cannot tell which folder this command is in after that `cd`; remove by absolute path." };
  }
  if (removal) {
    return { guard: "rm-outside-repo", reason: "Remove files inside the checkout only; removals outside the repository or in .git belong to the user." };
  }
  return null;
}

/** Files that are git's, the user's secrets or the lockfile, whatever the layout says. */
function protectedDenial(relative: string, harness: Harness): Denial | null {
  if (relative.split("/").includes(".git"))
    return { guard: "git-dir-write", reason: `${relative} belongs to git and the harness; change the repository through git commands.` };
  const name = path.posix.basename(relative);
  if (harness.config.env === "local" ? /^\.env(?:\..*)?\.local$/.test(name) : /^\.env(\..*)?$/.test(name) && name !== ".env.example") {
    const destination = harness.config.env === "local" ? "the committed .env files without .local" : ".env.example";
    return { guard: "env-file-write", reason: `${relative} holds the user's secrets; agent-authored configuration belongs in ${destination}.` };
  }
  if (relative === "pnpm-lock.yaml")
    return { guard: "lockfile-write", reason: "Dependency edits belong in package.json; regenerate pnpm-lock.yaml with pnpm install." };
  return null;
}

interface WriteContext {
  root: string;
  harness: Harness;
  legacy: ReadonlySet<string>;
  writePaths: ReadonlySet<string | null>;
  applied: () => Applied;
}

function layoutDenial(relative: string, { root, harness, legacy, writePaths, applied }: WriteContext): Denial | null {
  if (isMigration(harness, relative) && isAppliedMigration(root, relative, applied()))
    return { guard: MIGRATION_RULE, reason: migrationReason(harness, relative, applied()) };
  if (isNestedLintConfig(harness, relative)) return { guard: LINT_CONFIG_RULE, reason: lintConfigReason(harness, relative) };
  if (isGeneratedIn(harness, relative)) {
    const advice = workspaceOf(harness.workspaces, relative)?.entry.shapeImpl.vendoredAdvice;
    const reason = advice?.replace("<file>", relative) ?? `regenerate ${relative} with the backend's CLI; keep your own types in a module's types.ts`;
    return { guard: "vendored-write", reason };
  }
  if (isVendoredIn(harness, relative)) {
    return {
      guard: "vendored-write",
      reason: `add primitives with \`pnpm dlx shadcn add <name>\`; customise in ${sourceRootAt(harness, relative)}shared/components/`,
    };
  }
  if (isLocked(relative, harness.config, root) && !unlocked(root)) return { guard: "harness-lock", reason: lockReason(relative, harness.config) };
  if (writePaths.has(relative) && classify(relative, harness, legacy) === "owned") {
    const verdict = checkPath(relative, harness);
    if (!verdict.ok && !isIgnored(root, relative)) return { guard: "structure-write", reason: `${verdict.rule}: ${verdict.reason}` };
  }
  return null;
}

export function checkGuards(event: HookEvent, root: string): Denial | null {
  if (event.event !== "pre-tool") return null;
  if (event.command !== undefined) return shellDenial(event.command, event.cwd, root);
  const canonicalRoot = realPath(root);
  const relativePath = (file: string): string | null => {
    const target = realPath(path.resolve(canonicalRoot, file));
    return isInside(canonicalRoot, target) ? path.relative(canonicalRoot, target).split(path.sep).join("/") : null;
  };
  const writePaths = new Set(event.writePaths.map(relativePath));
  const harness = resolveHarness(
    canonicalRoot,
    [...writePaths].filter((file) => file !== null),
  );
  const [invalid] = legacyInvalidFindings(canonicalRoot, harness.config);
  if (invalid !== undefined) throw new Error(invalid.message);
  let applied: Applied | undefined;
  const context: WriteContext = {
    root: canonicalRoot,
    harness,
    legacy: readLegacy(canonicalRoot, harness.config),
    writePaths,
    applied: () => (applied ??= sessionApplied(canonicalRoot, event.sessionId)),
  };
  for (const file of event.paths) {
    const relative = relativePath(file);
    if (relative === null) continue;
    const denial = protectedDenial(relative, harness) ?? layoutDenial(relative, context);
    if (denial) return denial;
  }
  return null;
}
