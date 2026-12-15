/* The modules the build of the compiled binary makes up (`scripts/build/binary-plugins.ts`). */

declare module "pane-ade:client-files" {
  /** The built client, by URL path. */
  export const CLIENT_FILES: Readonly<Record<string, string>>;
}

declare module "pane-ade:host" {
  import type { embedHost } from "@pane-ade/loader";

  export const HOST: Parameters<typeof embedHost>[0];
}
