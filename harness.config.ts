import { defineHarness } from "./tooling/harness/config.ts";

export default defineHarness({
  workspaces: [{ path: ".", shape: "next-modules", tools: "eslint-prettier", next: true }],
  analysis: ["depcruise", "knip", "jscpd"],
  // Commands that run on disposable test machines; a removal there is not this checkout's.
  remoteCommands: ["mm exec", "mm run"],
});
