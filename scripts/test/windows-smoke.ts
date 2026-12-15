/**
 * Boots the server from source once per shell, drives a terminal through `ctl` and reads its
 * output from the websocket, then searches a folder with ripgrep. Run by the `windows`
 * workflow; also runs on Linux and macOS. Exits non-zero on the first failing step.
 *
 * Per shell: the output of a command arrives, a resize reaches the shell, and non-ASCII text
 * comes back unchanged. Each check waits for a line that only the output can have, as the
 * shell echoes what is typed.
 */
import { checkSearch, checkShell, shells } from "./smoke-lib.ts";

// One after another: every server listens on the same port.
for (const shell of shells) await checkShell(shell);
await checkSearch();
console.log("smoke ok");
