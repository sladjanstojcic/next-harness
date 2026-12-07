/** The import boundaries of a node-client-server workspace, as no-restricted-imports options on relative imports; no ESLint import. */
import { block, type BoundaryBlock, type Pattern } from "./electron.ts";

const LAYOUT = "(client-server layout)";

/**
 * A relative import from a file `up` folders below src/ that reaches src/<folder>/, directly (`../server/`) or through
 * the top (`../../src/server/`). A file sits at most two folders below src/, so each depth gets its own block.
 */
const intoSrc = (up: number, folder: string): string => `^(?:\\.\\./){${up}}(?:\\.\\./src/)?${folder}(?:/|$)`;

function patterns(up: number, side: "client" | "server" | "shared"): Pattern[] {
  const noEntry: Pattern = {
    regex: `^(?:\\.\\./){${up + 1}}(?:bin|test)(?:/|$)`,
    message: `Code in src/ is delivered without bin/ and test/: an entry in bin/ imports src/, never the other way, and code tests share belongs in test/support/ ${LAYOUT}`,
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
    regex: `${intoSrc(up, "(?:client|server)")}|^node:(?!crypto$)`,
    message: `Code in src/shared/ is plain TypeScript both sides use: it imports only src/shared/ and node:crypto; code that needs a side or another Node built-in belongs in that side's folder ${LAYOUT}`,
  };
  return [noSides, noEntry];
}

/** Bare built-in names (`fs`) and packages are left to the source rule runtime-package, which reports every package. */
export function clientServerBoundaryBlocks(): BoundaryBlock[] {
  return [
    block(["src/client/*.ts"], patterns(1, "client")),
    block(["src/client/*/*.ts"], patterns(2, "client")),
    block(["src/server/*.ts"], patterns(1, "server")),
    block(["src/server/*/*.ts"], patterns(2, "server")),
    block(["src/shared/*.ts"], patterns(1, "shared")),
  ];
}
