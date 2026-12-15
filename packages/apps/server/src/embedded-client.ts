import type { EmbeddedFiles } from "./static.ts";

/** The built client a compiled program carries; the program's entry point sets it, and it stays unset when run from source. */
export const embeddedClient: { files?: EmbeddedFiles } = {};
