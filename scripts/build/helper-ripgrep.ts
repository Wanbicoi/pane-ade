/*
 * The ripgrep the SSH helper carries (`host.ts` embeds the one of the host's platform): search on
 * the host runs it, so a host needs no `rg` installed.
 */
import embedded from "pane-ade:ripgrep";
import sha256 from "pane-ade:ripgrep-sha256";
import { unpackRipgrep } from "./unpack-ripgrep.ts";

/** Unpacks the embedded ripgrep (once, see `unpackRipgrep`) and returns its path on this machine. */
export async function unpackEmbeddedRipgrep(): Promise<string> {
  return unpackRipgrep(embedded, sha256);
}
