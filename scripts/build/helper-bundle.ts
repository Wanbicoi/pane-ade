/*
 * Bundling the helper without compiling it: for its build id (`host.ts`) and for the tests that read what
 * it contains. A bundle that is not compiled for a platform still needs `pane-ade:ripgrep` answered:
 * the ripgrep of one platform stands in, and the hash it carries is a fixed word, so the bundle is the same
 * whichever file stands in.
 */
import { ripgrepPlugin } from "./binary-plugins.ts";
import { ripgrepFor } from "./ripgrep-package.ts";

/** The platform whose ripgrep stands in for a bundle that is not compiled. */
const STAND_IN_PLATFORM = "linux-x64";

/** The plugin to bundle `host-entry.ts` with, and the ripgrep file it takes in (the one a test expects among the bundle's inputs). */
export async function bundlingPlugin(): Promise<{ plugin: Bun.BunPlugin; ripgrep: string }> {
  const ripgrep = await ripgrepFor(STAND_IN_PLATFORM);
  return { plugin: ripgrepPlugin(ripgrep, "bundled-without-compiling"), ripgrep };
}
