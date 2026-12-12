import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { RepoFixture } from "../temp-repo.ts";
import { consumerRepo } from "../template-repo.ts";

/**
 * A notes tool in the node-client-server shape: the command `notes` for the user's computer, the server command
 * `notes-server` and the service `notesd`, which share the note and its wire format in src/shared/; three unit tests, one
 * integration test and one fixture, each beside its source.
 */
const NOTES_TOOL = z.record(z.string(), z.string()).parse(JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "../fixtures/notes-tool.json"), "utf8")));

/**
 * The notes tool at the repository root, after adoption. `linked: false` leaves the template's node_modules out, for a test
 * that installs the package with pnpm, which would prune the linked folder to this package's (empty) dependency list.
 */
export function clientServerProject(linked = true, files: Record<string, string> = NOTES_TOOL): RepoFixture {
  return consumerRepo(files, linked ? "" : false, { agents: true });
}

/** The notes tool's files, for a test that lays them out another way. */
export const clientServerFiles = (): Record<string, string> => ({ ...NOTES_TOOL });
