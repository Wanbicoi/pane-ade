/* The module `binary-plugins.ts` makes up while a binary is built. */

declare module "pane-ade:ripgrep" {
  /** The ripgrep of the target platform, as a file the binary embeds. */
  const file: string;
  export default file;
}

declare module "pane-ade:ripgrep-sha256" {
  /** The SHA-256 of that ripgrep, in hex. */
  const hash: string;
  export default hash;
}
