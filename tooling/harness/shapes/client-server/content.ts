import type { ContentProfile } from "../shape.ts";
import { INTEGRATION_TEST } from "../tool-config-names.ts";
import { clientServerSourceRules, CLIENT_SERVER_LAYOUT as LAYOUT } from "./source-rules.ts";

const NOT_NEXT = `is a Next.js directive, and neither program has a client bundle or Server Actions ${LAYOUT}`;

/**
 * The two programs have no Server Actions and no client bundle. Each side reads the environment in its lib/env.ts alone,
 * so the shared code and the rest of a side never read process.env.
 */
export const clientServerContent: ContentProfile = {
  noActions: true,
  actionBuilders: [],
  // Matches nothing, so every "use client" is reported.
  clientFile: /(?!)/,
  aliases: {},
  envScope: /^src\//,
  envAllowed: /^src\/(?:client|server)\/lib\/env\.ts$/,
  domainFile: /^src\/(?:client|server)\/modules\/[^/]+\/domain\/(?:[^/]+\/)?[^/]+\.ts$/,
  integrationTests: INTEGRATION_TEST,
  sourceRoot: "src/",
  sourceRules: clientServerSourceRules,
  messages: {
    serverOnly: `Remove "server-only": it is a Next.js package, and neither program has a client bundle ${LAYOUT}`,
    useServer: `Remove "use server": it ${NOT_NEXT}`,
    useClient: `Remove "use client": it ${NOT_NEXT}`,
    clientImportsServer: `Import the other side's code from src/shared/ only ${LAYOUT}`,
    indexExports: `Export only what other files use ${LAYOUT}`,
    thinPage: `{count} lines (maximum {max}) ${LAYOUT}`,
    domainTest: `Put the domain rule's test beside it at {test} ${LAYOUT}`,
    envAccess: `Read process.env in your side's src/client/lib/env.ts or src/server/lib/env.ts and import the value from there; src/shared/ imports neither side, so its function takes the value as an argument from the side that calls it ${LAYOUT}`,
    errorText: `Answer with a message written for the reader ${LAYOUT}`,
    testDeterminism: `needs a fixed clock or seed; a test that starts a program or opens a socket is <name>.int.test.ts, beside the data/ or app/ file it tests or beside the program's entry ${LAYOUT}`,
  },
};
