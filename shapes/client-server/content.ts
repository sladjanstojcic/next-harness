import type { ContentProfile } from "../shape.ts";
import { CLIENT_SERVER_LAYOUT as LAYOUT } from "./source-rules.ts";

const NOT_NEXT = `is a Next.js directive, and neither program has a client bundle or Server Actions ${LAYOUT}`;

/** The two programs have no Server Actions and no client bundle; the shape's own rules come later. */
export const clientServerContent: ContentProfile = {
  noActions: true,
  actionBuilders: [],
  // Matches nothing, so every "use client" is reported.
  clientFile: /(?!)/,
  aliases: {},
  messages: {
    serverOnly: `Remove "server-only": it is a Next.js package, and neither program has a client bundle ${LAYOUT}`,
    useServer: `Remove "use server": it ${NOT_NEXT}`,
    useClient: `Remove "use client": it ${NOT_NEXT}`,
    clientImportsServer: `Import the other side's code from src/shared/ only ${LAYOUT}`,
    indexExports: `Export only what other files use ${LAYOUT}`,
    thinPage: `{count} lines (maximum {max}) ${LAYOUT}`,
    domainTest: `Put the test in test/ as {test} ${LAYOUT}`,
    envAccess: `Read process.env in the entry in bin/ and pass the values down as arguments ${LAYOUT}`,
    errorText: `Answer with a message written for the reader ${LAYOUT}`,
  },
};
