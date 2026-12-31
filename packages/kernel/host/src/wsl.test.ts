import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { WslHostConfig } from "@pane-ade/core";
import { prepareWslHelper, type WslRun, wslArgv } from "./wsl.ts";

const distro: WslHostConfig = { type: "wsl", distro: "NixOS" };
const work: WslHostConfig = { type: "wsl", distro: "NixOS", user: "work" };

/** A fake `wsl.exe`: answers the probe and the size check, and records every run. */
function fakeWsl(options: { os?: string; machine?: string; remoteSize?: number }) {
  const calls: { argv: readonly string[]; stdin: boolean }[] = [];
  const run = async (argv: readonly string[], stdin?: Blob): Promise<WslRun> => {
    calls.push({ argv, stdin: stdin !== undefined });
    const script = argv[argv.length - 1] ?? "";
    if (script.startsWith("uname -s")) {
      return {
        code: 0,
        stdout: `${options.os ?? "Linux"}
${options.machine ?? "x86_64"}
`,
        stderr: "",
      };
    }
    if (script.startsWith("stat -c")) {
      return { code: 0, stdout: `${options.remoteSize ?? 0}\n`, stderr: "" };
    }
    return { code: 0, stdout: "", stderr: "" };
  };
  return { run, calls };
}

describe("the wsl host transport", () => {
  test("wsl.exe runs the command in the distro, as the configured user", () => {
    expect(wslArgv(distro, ["sh", "-c", "true"], "wsl.exe")).toEqual([
      "wsl.exe",
      "-d",
      "NixOS",
      "--",
      "sh",
      "-c",
      "true",
    ]);
    expect(wslArgv(work, ["true"], "wsl.exe")).toEqual([
      "wsl.exe",
      "-d",
      "NixOS",
      "-u",
      "work",
      "--",
      "true",
    ]);
  });

  test("the helper is copied into the distro and run from its home", async () => {
    const dir = await mkdtemp(join(tmpdir(), "wsl-host-"));
    try {
      const artifact = join(dir, "pane-ade-host-linux-x64");
      await writeFile(artifact, "helper-bytes");
      const { run, calls } = fakeWsl({ remoteSize: 0 });
      const prepared = await prepareWslHelper("nixos", work, {
        build: { id: "abcdef12", artifactFor: () => artifact },
        run,
      });
      expect(prepared.helperId).toBe("abcdef12");
      expect(prepared.command.slice(0, 6)).toEqual(["wsl.exe", "-d", "NixOS", "-u", "work", "--"]);
      expect(prepared.command.at(-1)).toBe('exec "$HOME/.cache/pane-ade/pane-ade-host-linux-x64"');
      // probe, size check, then one copy with the helper as standard input
      expect(calls.map((call) => call.stdin)).toEqual([false, false, true]);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("a copy that is already the right size is not sent again", async () => {
    const dir = await mkdtemp(join(tmpdir(), "wsl-host-"));
    try {
      const artifact = join(dir, "pane-ade-host-linux-x64");
      await writeFile(artifact, "helper-bytes");
      const { run, calls } = fakeWsl({ remoteSize: "helper-bytes".length });
      await prepareWslHelper("nixos", distro, {
        build: { id: "abcdef12", artifactFor: () => artifact },
        run,
      });
      expect(calls.some((call) => call.stdin)).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("a distro that is not Linux is refused", async () => {
    const { run } = fakeWsl({ os: "Darwin" });
    await expect(
      prepareWslHelper("nixos", distro, {
        build: { id: "abcdef12", artifactFor: () => null },
        run,
      }),
    ).rejects.toThrow("is Darwin, not a Linux distro");
  });

  test("an architecture with no helper build is refused", async () => {
    const { run } = fakeWsl({ machine: "riscv64" });
    await expect(
      prepareWslHelper("nixos", distro, {
        build: { id: "abcdef12", artifactFor: () => null },
        run,
      }),
    ).rejects.toThrow("linux-riscv64");
  });
});
