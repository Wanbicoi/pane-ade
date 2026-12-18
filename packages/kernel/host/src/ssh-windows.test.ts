import { describe, expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isWindowsPath, type SshHostConfig } from "@pane-ade/core";
import { connectSsh, type HelperBuild } from "./ssh.ts";
import {
  parseWindowsProbe,
  powershellCommand,
  powershellReason,
  sftpPutBatch,
  windowsDiscardCommand,
  windowsInstallCommand,
  windowsLaunch,
  windowsPartPath,
  windowsUploadName,
} from "./ssh-windows.ts";

/** The script a `powershellCommand` carries, read back from its `-EncodedCommand`. */
function scriptOf(command: string): string {
  const encoded = command.split(" -EncodedCommand ")[1] ?? "";
  return Buffer.from(encoded, "base64").toString("utf16le");
}

const config: SshHostConfig = {
  type: "ssh",
  destination: "paneade@127.0.0.1",
  port: 2222,
  sshArgs: [],
};
const BUILD = "0123456789abcdef";
const PATH = "C:\\Users\\me\\.cache\\pane-ade\\h.exe";
const ok: { code: number | null; stdout: string; stderr: string } = {
  code: 0,
  stdout: "",
  stderr: "",
};
const sha = (text: string) => new Bun.CryptoHasher("sha256").update(text).digest("hex");

interface Call {
  program: string | undefined;
  last: string;
  batch: string | undefined;
  timeoutMs: number | undefined;
}

/** A runner that answers by script, and records every login. */
function recorder(answer: (call: Call, script: string) => typeof ok | undefined) {
  const calls: Call[] = [];
  const run = async (argv: readonly string[], stdin?: Blob, timeoutMs?: number) => {
    const call = {
      program: argv[0],
      last: argv.at(-1) ?? "",
      batch: stdin === undefined ? undefined : await stdin.text(),
      timeoutMs,
    };
    calls.push(call);
    return answer(call, scriptOf(call.last)) ?? ok;
  };
  return { calls, run };
}

// A program that exits at once: `/bin/true` on POSIX, and this program on Windows.
const TRUE = process.platform === "win32" ? process.execPath : "/bin/true";
const NEVER_HELLO = { ssh: TRUE, helloTimeoutMs: 200 };

describe("a Windows host's paths and commands", () => {
  test("a drive or a UNC prefix names a Windows path, a POSIX path does not", () => {
    expect(isWindowsPath("C:\\Users\\me\\helper.exe")).toBe(true);
    expect(isWindowsPath("d:/tools/helper.exe")).toBe(true);
    expect(isWindowsPath("\\\\srv\\share\\helper.exe")).toBe(true);
    expect(isWindowsPath("/usr/local/bin/helper")).toBe(false);
    expect(isWindowsPath("~/bin/helper")).toBe(false);
  });

  test("a script travels as one base64 word, so neither PowerShell nor cmd reads its quotes", () => {
    const command = powershellCommand(`Write-Output 'it''s "x" $HOME & | > %PATH%'`);
    expect(command).toMatch(
      /^powershell -NoProfile -NonInteractive -OutputFormat Text -EncodedCommand [A-Za-z0-9+/=]+$/,
    );
    expect(scriptOf(command)).toContain(`Write-Output 'it''s "x" $HOME & | > %PATH%'`);
    expect(scriptOf(command)).toStartWith("$ErrorActionPreference = 'Stop'");
  });

  test("the launch runs the helper's path as one literal and ends with the helper's exit code", () => {
    expect(scriptOf(windowsLaunch("C:\\Users\\Jo O'Neil\\h.exe"))).toEndWith(
      "& 'C:\\Users\\Jo O''Neil\\h.exe'; exit $LASTEXITCODE",
    );
  });

  test("a leading ~ is the user's profile on the host", () => {
    expect(scriptOf(windowsLaunch("~\\bin\\h.exe"))).toContain("& (Join-Path $HOME 'bin\\h.exe')");
    expect(scriptOf(windowsLaunch("~/bin/h.exe"))).toContain("& (Join-Path $HOME 'bin/h.exe')");
  });

  test("reads the probe's answer with a path that has spaces, and refuses anything else", () => {
    expect(parseWindowsProbe("present windows-x64 C:\\Users\\Jo Doe\\.cache\\h.exe")).toEqual({
      present: true,
      platform: "windows-x64",
      path: "C:\\Users\\Jo Doe\\.cache\\h.exe",
    });
    expect(parseWindowsProbe("missing windows-arm64 C:\\h.exe")?.present).toBe(false);
    expect(parseWindowsProbe("present linux-x64 /home/me/h")).toBeNull();
    expect(parseWindowsProbe("")).toBeNull();
  });

  test("each attempt has its own .part, named for sftp relative to the profile with /", () => {
    expect(windowsPartPath(PATH, "ab12cd34")).toBe(`${PATH}.ab12cd34.part`);
    expect(windowsUploadName(PATH, "ab12cd34")).toBe(".cache/pane-ade/h.exe.ab12cd34.part");
    expect(windowsUploadName(PATH, "00000000")).not.toBe(windowsUploadName(PATH, "ab12cd34"));
  });

  test("the sftp batch quotes a path with spaces and quotes", () => {
    expect(sftpPutBatch('/tmp/a b/"x"', ".cache/pane-ade/h.part")).toBe(
      'put "/tmp/a b/\\"x\\"" ".cache/pane-ade/h.part"\n',
    );
  });

  test("a PowerShell login's CLIXML error is read as its message", () => {
    const clixml =
      '#< CLIXML\n<Objs Version="1.1.0.1"><S S="Error">the upload is 5 bytes, not 99_x000D__x000A_</S><S S="Error">At line:1 char:3_x000D__x000A_</S></Objs>';
    expect(powershellReason(clixml).trim()).toBe("the upload is 5 bytes, not 99");
    expect(powershellReason("plain\nerror")).toBe("plain\nerror");
  });

  test("the install is one if/elseif statement and checks size and SHA-256 before the rename, and keeps no .part", () => {
    const part = `${PATH}.t.part`;
    const script = scriptOf(windowsInstallCommand(PATH, part, { size: 1234, sha256: "ABCD" }));
    expect(script).toContain(`(Get-Item -LiteralPath '${part}').Length`);
    expect(script).toContain("-ne 1234");
    expect(script).not.toContain("; elseif");
    expect(script).toContain("Get-FileHash -Algorithm SHA256");
    expect(script).toContain("-ne 'ABCD'");
    expect(script.indexOf("Get-FileHash")).toBeLessThan(script.indexOf("Move-Item"));
    // A mismatch removes the file and fails; a failed rename removes it and fails only when no helper is there.
    expect(script).toContain(`if ($bad) { Remove-Item -Force -LiteralPath '${part}'; throw $bad }`);
    expect(script).toContain(`if (-not (Test-Path -LiteralPath '${PATH}')) { throw $moveError }`);
    expect(scriptOf(windowsDiscardCommand(part))).toContain(
      `Remove-Item -Force -LiteralPath '${part}'`,
    );
  });
});

describe("connecting to a Windows host", () => {
  const dir = import.meta.path;
  const build: HelperBuild = { id: BUILD, artifactFor: () => dir };
  const missing = (call: Call, script: string) =>
    script.includes("PROCESSOR_ARCHITECTURE")
      ? { code: 0, stdout: `missing windows-x64 ${PATH}\n`, stderr: "" }
      : undefined;

  test("sends the helper through sftp, checks it, installs it, then runs it through PowerShell", async () => {
    const { calls, run } = recorder(missing);
    await expect(
      connectSsh("win", config, { ...NEVER_HELLO, build, kinds: new Map() }, run),
    ).rejects.toThrow("could not reach host win");

    expect(calls.map((call) => call.program)).toEqual([TRUE, "sftp", TRUE]);
    const sftp = calls[1];
    expect(sftp?.last).toBe("paneade@127.0.0.1");
    expect(sftp?.batch).toMatch(
      /^put ".*ssh-windows.test.ts" "\.cache\/pane-ade\/h\.exe\.[0-9a-f]{8}\.part"\n$/,
    );
    const token = /h\.exe\.([0-9a-f]{8})\.part/.exec(sftp?.batch ?? "")?.[1] ?? "";
    const install = scriptOf(calls[2]?.last ?? "");
    const text = await Bun.file(dir).text();
    expect(install).toContain(`'${PATH}.${token}.part'`);
    expect(install).toContain(`-ne ${Buffer.byteLength(text)}`);
    expect(install).toContain(`-ne '${sha(text)}'`);
  });

  test("two connections upload to two different files", async () => {
    const first = recorder(missing);
    const second = recorder(missing);
    for (const { run } of [first, second]) {
      await connectSsh("win", config, { ...NEVER_HELLO, build, kinds: new Map() }, run).catch(
        () => undefined,
      );
    }
    expect(first.calls[1]?.batch).not.toBe(second.calls[1]?.batch);
  });

  test("an upload cut short is caught by the check, the file is discarded and the login fails with why", async () => {
    const { calls, run } = recorder((call, script) =>
      script.includes("Get-FileHash")
        ? { code: 1, stdout: "", stderr: "the upload is 5 bytes, not 99\n" }
        : missing(call, script),
    );
    await expect(
      connectSsh("win", config, { ...NEVER_HELLO, build, kinds: new Map() }, run),
    ).rejects.toThrow("could not install the helper on host win: the upload is 5 bytes, not 99");
    // The last login removes the file the failed install may have left.
    expect(scriptOf(calls.at(-1)?.last ?? "")).toStartWith("$ErrorActionPreference");
    expect(scriptOf(calls.at(-1)?.last ?? "")).toContain("Remove-Item -Force");
    expect(scriptOf(calls.at(-1)?.last ?? "")).not.toContain("Move-Item");
  });

  test("a failed upload names the host and sftp's reason, and leaves nothing behind", async () => {
    const { calls, run } = recorder((call, script) =>
      call.program === "sftp"
        ? { code: 1, stdout: "", stderr: "Connection closed\nsubsystem request failed\n" }
        : missing(call, script),
    );
    await expect(
      connectSsh("win", config, { ...NEVER_HELLO, build, kinds: new Map() }, run),
    ).rejects.toThrow("could not send the helper to host win: subsystem request failed");
    expect(scriptOf(calls.at(-1)?.last ?? "")).toContain("Remove-Item -Force");
  });

  test("a helper already there is not sent again, and no sftp runs", async () => {
    const { calls, run } = recorder(() => ({
      code: 0,
      stdout: "present windows-x64 C:\\h.exe\n",
      stderr: "",
    }));
    await expect(
      connectSsh(
        "win",
        config,
        { ...NEVER_HELLO, build: { id: BUILD, artifactFor: () => null }, kinds: new Map() },
        run,
      ),
    ).rejects.toThrow("could not reach host win");
    expect(calls.map((call) => call.program)).toEqual([TRUE]);
  });

  test("every login that only asks is bounded in time", async () => {
    const { calls, run } = recorder(missing);
    await connectSsh("win", config, { ...NEVER_HELLO, build, kinds: new Map() }, run).catch(
      () => undefined,
    );
    expect(calls[0]?.timeoutMs).toBeGreaterThan(0);
    expect(calls[1]?.timeoutMs).toBeGreaterThan(calls[0]?.timeoutMs ?? 0);
    expect(calls[2]?.timeoutMs).toBeGreaterThan(0);
  });

  test("a probe that times out fails the connection and is not taken for a POSIX host", async () => {
    const { calls, run } = recorder(() => ({
      code: null,
      stdout: "",
      stderr: "timed out after 60 s",
    }));
    await expect(
      connectSsh("win", config, { ...NEVER_HELLO, build, kinds: new Map() }, run),
    ).rejects.toThrow("could not reach host win: timed out after 60 s");
    expect(calls).toHaveLength(1);
  });

  test("a POSIX host's failed PowerShell is not blamed in the error; a PowerShell that answered oddly is", async () => {
    const posixFails = recorder((call) =>
      call.last.startsWith("powershell")
        ? { code: 127, stdout: "", stderr: "sh: powershell: not found\n" }
        : { code: 2, stdout: "", stderr: "sh: boom\n" },
    );
    const failure = await connectSsh(
      "odd",
      config,
      { ...NEVER_HELLO, build, kinds: new Map() },
      posixFails.run,
    ).catch((error: Error) => error.message);
    expect(failure).toBe("could not reach host odd: sh: boom");

    const odd = recorder((call) =>
      call.last.startsWith("powershell")
        ? { code: 0, stdout: "banner text\n", stderr: "" }
        : { code: 2, stdout: "", stderr: "sh: boom\n" },
    );
    const said = await connectSsh(
      "odd",
      config,
      { ...NEVER_HELLO, build, kinds: new Map() },
      odd.run,
    ).catch((error: Error) => error.message);
    expect(said).toBe("could not reach host odd: sh: boom; as a Windows host it said: banner text");
  });

  test("a host known to be POSIX is not asked as a Windows host again", async () => {
    const kinds = new Map<string, "windows" | "posix">();
    const { calls, run } = recorder((call) =>
      call.last.startsWith("powershell")
        ? { code: 127, stdout: "", stderr: "not found\n" }
        : { code: 0, stdout: "present linux-x64\n", stderr: "" },
    );
    for (let i = 0; i < 2; i++) {
      await connectSsh("p", config, { ...NEVER_HELLO, build, kinds }, run).catch(() => undefined);
    }
    expect(calls.filter((call) => call.last.startsWith("powershell"))).toHaveLength(1);
  });

  test.skipIf(process.platform === "win32")(
    "a helperPath with a drive, or a ~ on a Windows host, runs through PowerShell and sends nothing",
    async () => {
      const dir = await mkdtemp(join(tmpdir(), "pane-ade-ssh-win-"));
      try {
        const ssh = join(dir, "ssh");
        await writeFile(
          ssh,
          `#!/bin/sh\nfor last; do :; done\nprintf '%s' "$last" > "${dir}/command"\n`,
        );
        await chmod(ssh, 0o755);
        const none: HelperBuild = { id: BUILD, artifactFor: () => null };
        const launched = async (helperPath: string, windowsHost: boolean) => {
          const { run } = recorder((call) =>
            call.last.startsWith("powershell") && windowsHost
              ? { code: 0, stdout: `present windows-x64 C:\\h.exe\n`, stderr: "" }
              : { code: 127, stdout: "", stderr: "not found\n" },
          );
          await expect(
            connectSsh(
              "win",
              { ...config, helperPath },
              { ssh, build: none, helloTimeoutMs: 200, kinds: new Map() },
              run,
            ),
          ).rejects.toThrow();
          return await Bun.file(join(dir, "command")).text();
        };
        expect(scriptOf(await launched("C:\\tools\\h.exe", false))).toContain(
          "& 'C:\\tools\\h.exe'",
        );
        expect(scriptOf(await launched("~/bin/h.exe", true))).toContain(
          "(Join-Path $HOME 'bin/h.exe')",
        );
        expect(await launched("~/bin/h.exe", false)).toBe(
          `sh -c 'exec "$HOME"/'\\''bin/h.exe'\\'''`,
        );
        expect(await launched("/opt/h", true)).toBe(`sh -c 'exec '\\''/opt/h'\\'''`);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    },
  );
});
