/*
 * Stands in for `@vscode/ripgrep` inside the binary (`binary-plugins.ts`), which looks for its
 * platform package on disk. The binary embeds one ripgrep and unpacks it on first use.
 */
import embedded from "pane-ade:ripgrep";
import sha256 from "pane-ade:ripgrep-sha256";
import { unpackRipgrep } from "./unpack-ripgrep.ts";

/** @public Read by the search code, which imports it as `@vscode/ripgrep` does. */
export const rgPath = unpackRipgrep(embedded, sha256);
