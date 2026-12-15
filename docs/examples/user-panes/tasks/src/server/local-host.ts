import { readdir, stat } from "node:fs/promises";
import type { ListHost } from "./list.ts";

/**
 * A host on this machine, with the operations a list command uses. Tests run a source's list
 * command through it; the pane itself gets its hosts from the kernel.
 */
export const localHost: ListHost = {
  fs: {
    stat: (path: string) => stat(path),
    readdir: (path: string) => readdir(path, { withFileTypes: true }),
  },
  exec: {
    async run(program, args, options) {
      const proc = Bun.spawn([program, ...args], {
        cwd: options.cwd,
        stdout: "pipe",
        stderr: "pipe",
      });
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        proc.kill();
      }, options.timeoutMs);
      try {
        const [stdout, stderr] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
        ]);
        const exited = await proc.exited;
        return { exitCode: timedOut ? null : exited, stdout, stderr };
      } finally {
        clearTimeout(timer);
      }
    },
  },
};
