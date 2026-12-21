import { deny, onlyGitkeepHidden, PLAIN_SHAPE, type PathVerdict, type Shape } from "../shape.ts";
import { SQL_FOLDER_CONTENT } from "./supabase.ts";

const LAYOUT = "(Drizzle layout)";
const ADVICE = `Create migrations with drizzle-kit generate: <digits>_<name>.sql at the top, the snapshots and _journal.json in meta/ ${LAYOUT}.`;
/** What drizzle-kit 0.x writes: an index, timestamp or unix prefix, and a generated or --name name. */
const MIGRATION = /^\d+_[a-z0-9_-]+\.sql$/;
const META_FILE = /^(?:_journal\.json|\d+_snapshot\.json|\.gitkeep)$/;

function checkPath(path: string): PathVerdict {
  const [top = "", file = "", ...deeper] = path.split("/");
  if (top !== "meta") return { ok: true };
  return deeper.length === 0 && META_FILE.test(file) ? { ok: true } : deny("module-shape", ADVICE);
}

/** The migrations folder drizzle-kit generates, beside any app whose src/backend/ holds the schema and the client. */
export const drizzle: Shape = {
  ...PLAIN_SHAPE,
  name: "drizzle",
  topEntries: ["meta", "README.md", ".gitkeep"],
  topEntryPattern: MIGRATION,
  topFolders: ["meta"],
  topAdvice: ADVICE,
  checkHidden: onlyGitkeepHidden(["meta"], () => `Only .gitkeep may be hidden in meta/ ${LAYOUT}.`),
  checkPath,
  folderGuidance: () => `Keep every migration at the top, as drizzle-kit generates them ${LAYOUT}.`,
  unlimitedFolders: ["", "meta"],
  content: SQL_FOLDER_CONTENT,
  codeIndex: () => [],
};
