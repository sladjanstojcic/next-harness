import { describe, expect, it } from "vitest";
import { makeRepo } from "../../testing/temp-repo.ts";
import { parseEvent } from "./event.ts";
import { checkGuards } from "./guards.ts";

const guardOf = (command: string): string | null => {
  const { root } = makeRepo();
  const event = parseEvent("claude", { session_id: "s", cwd: root, hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } }, root);
  return checkGuards(event, root)?.guard ?? null;
};

describe("drizzle push guard (commands are inspected, never executed)", () => {
  it.each([
    "drizzle-kit push",
    "npx drizzle-kit push",
    "pnpm exec drizzle-kit push --force",
    "pnpm dlx drizzle-kit@latest push",
    "drizzle-kit --config drizzle.config.ts push",
    "drizzle-kit push --config=apps/api/drizzle.config.ts",
    "cd apps/api && drizzle-kit push",
    "drizzle-kit push --explain; drizzle-kit push",
    "drizzle-kit 'push'",
    "bash -c 'drizzle-kit push'",
    "pnpm db:push",
    "pnpm run db:push",
    "pnpm --filter api db:push",
    "npm run db:push",
  ])("denies %s", (command) => {
    expect(guardOf(command)).toBe("drizzle-push");
  });

  it.each([
    "drizzle-kit push --explain",
    "pnpm exec drizzle-kit push --explain --verbose",
    "drizzle-kit generate",
    "drizzle-kit generate --name add_notes",
    "drizzle-kit migrate",
    "pnpm db:generate",
    "pnpm db:migrate",
    "drizzle-kit check",
    "grep -rn push drizzle.config.ts",
  ])("allows %s", (command) => {
    expect(guardOf(command)).toBeNull();
  });
});
