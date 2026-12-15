#!/usr/bin/env bun
/*
 * Builds the SSH helper for other targets and checks what came out, so the cross-compile run of
 * 2026-12-14 can be repeated:
 *
 *   bun scripts/test/helper-targets.ts
 *
 * Each of linux-x64, windows-x64 and darwin-x64 is built with `scripts/build/host.ts` (the Bun
 * runtime of each is fetched, so it needs network the first time) and its file must start with the
 * header of its format. The file for this machine's platform is then run: it must say hello with
 * the build id in `dist/host/helper-id`, and its embedded ripgrep must unpack under a scratch home and run. The darwin file is only checked for its header, since no
 * macOS runs here; the Windows file is run only on Windows.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { readLines } from "../../packages/kernel/host/src/lines.ts";
import { runCommand } from "../lib/process.ts";

const ROOT = join(import.meta.dir, "../..");
const OUT = join(ROOT, "dist", "host");

const TARGETS = [
  { platform: "linux-x64", file: "pane-ade-host-linux-x64", magic: "7f454c46" },
  { platform: "windows-x64", file: "pane-ade-host-windows-x64.exe", magic: "4d5a" },
  { platform: "darwin-x64", file: "pane-ade-host-darwin-x64", magic: "cffaedfe" },
] as const;

function runsHere(platform: string): boolean {
  return (
    platform === `${process.platform === "win32" ? "windows" : process.platform}-${process.arch}`
  );
}

await runCommand(["bun", join(ROOT, "scripts/build/host.ts"), ...TARGETS.map((t) => t.platform)]);
const id = (await Bun.file(join(OUT, "helper-id")).text()).trim();

for (const { platform, file, magic } of TARGETS) {
  const path = join(OUT, file);
  const head = Buffer.from(
    await Bun.file(path)
      .slice(0, magic.length / 2)
      .arrayBuffer(),
  ).toString("hex");
  if (head !== magic) throw new Error(`${file} starts with ${head}, not ${magic}`);
  if (!runsHere(platform)) {
    console.log(`ok ${platform}: header ${magic} (not run here)`);
    continue;
  }
  const home = mkdtempSync(join(tmpdir(), "pane-ade-helper-targets-"));
  try {
    const run = Bun.spawn({
      cmd: [path],
      env: { ...process.env, HOME: home, USERPROFILE: home },
      stdin: "pipe",
      stdout: "pipe",
      stderr: "inherit",
    });
    run.stdin.write(`${JSON.stringify({ id: 1, call: { op: "ripgrep" } })}\n`);
    await run.stdin.flush();
    const lines = readLines(run.stdout);
    const hello = z
      .object({ hello: z.object({ id: z.string() }) })
      .parse(JSON.parse((await lines.next()).value ?? ""));
    const reply = z
      .object({ reply: z.object({ ok: z.literal(true), value: z.string() }) })
      .parse(JSON.parse((await lines.next()).value ?? ""));
    run.stdin.end();
    run.kill();
    if (hello.hello.id !== id) throw new Error(`${file} says build ${hello.hello.id}, not ${id}`);
    // The helper's ripgrep is unpacked under the home it was given, and it runs.
    if (!reply.reply.value.startsWith(join(home, ".cache", "pane-ade", "bin", "rg-"))) {
      throw new Error(`${file} unpacked its ripgrep to ${reply.reply.value}`);
    }
    const version = Bun.spawnSync({ cmd: [reply.reply.value, "--version"] });
    if (version.exitCode !== 0) throw new Error(`${file}'s ripgrep does not run`);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
  console.log(
    `ok ${platform}: header ${magic}, hello with build ${id}, its ripgrep unpacked and run`,
  );
}
