/** The import boundaries of a node-client-server workspace, as no-restricted-imports options on relative imports; no ESLint import. */
import { block, type BoundaryBlock, type Pattern } from "./electron.ts";

const LAYOUT = "(client-server layout)";

/**
 * A relative import from a file `up` folders below src/ that reaches src/<folder>/, directly (`../server/`) or through
 * the top (`../../src/server/`). A file sits at most five folders below src/, in a module's area folder, so each depth
 * gets its own block.
 */
const intoSrc = (up: number, folder: string): string => `^(?:\\.\\./){${up}}(?:\\.\\./src/)?${folder}(?:/|$)`;
/** A file at the top of the importing file's side, which is a program's entry. */
const ownEntry = (up: number): string => (up === 1 ? "^\\./[^/]+\\.ts$" : `^(?:\\.\\./){${up - 1}}[^/]+\\.ts$`);

function patterns(up: number, side: "client" | "server" | "shared"): Pattern[] {
  const noEntry: Pattern = {
    regex: side === "shared" ? `^(?:\\.\\./){${up + 1}}test(?:/|$)` : `^(?:\\.\\./){${up + 1}}test(?:/|$)|${ownEntry(up)}`,
    message: `Code in src/ imports no entry and no test code: an entry at the top of src/client/ or src/server/ starts its program and imports the rest, test/ is not delivered, and code tests share belongs in test/support/ ${LAYOUT}`,
  };
  const noServer: Pattern = {
    regex: intoSrc(up, "server"),
    message: `The command's code in src/client/ runs on the user's computer, which gets no file of the service; code both sides use belongs in src/shared/ ${LAYOUT}`,
  };
  const noClient: Pattern = {
    regex: intoSrc(up, "client"),
    message: `The service in src/server/ does not import the command's code in src/client/; code both sides use belongs in src/shared/ ${LAYOUT}`,
  };
  if (side === "client") return [noServer, noEntry];
  if (side === "server") return [noClient, noEntry];
  const noSides: Pattern = {
    regex: `${intoSrc(up, "(?:client|server)")}|^node:(?!(?:crypto|util|buffer|path|url)(?:/|$))`,
    message: `Code in src/shared/ is the contract both sides use: it imports neither side, and of Node's built-ins only node:crypto, node:util, node:buffer, node:path and node:url, which do no I/O; code that needs a side or I/O belongs in that side's folder ${LAYOUT}`,
  };
  return [noSides, noEntry];
}

/** Bare built-in names (`fs`) and packages are left to the source rule runtime-package, which reports every package. */
export function clientServerBoundaryBlocks(): BoundaryBlock[] {
  const depths = [1, 2, 3, 4, 5];
  const files = (folder: string, up: number): string[] => [`src/${folder}/${"*/".repeat(up - 1)}*.ts`];
  return [
    ...(["client", "server"] as const).flatMap((side) => depths.map((up) => block(files(side, up), patterns(up, side)))),
    ...[1, 2].map((up) => block(files("shared", up), patterns(up, "shared"))),
  ];
}
