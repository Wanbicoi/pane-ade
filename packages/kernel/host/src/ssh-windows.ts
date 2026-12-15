import { HOST_CACHE_DIR } from "@pane-ade/core";

/** Where a Windows host keeps its helper, as a path under the user's profile. */
const WINDOWS_CACHE_DIR = HOST_CACHE_DIR.replaceAll("/", "\\");

/** A string as one PowerShell word, with no expansion. */
function psQuote(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

// @unit host.powershell-command Build the ssh command that runs a PowerShell script on a Windows host
// The shell of a Windows host's login is PowerShell or `cmd`, and the two quote
// differently, so a script is never written into the command line: it is sent as `-EncodedCommand`
// (UTF-16 in base64, which has no character either shell reads), which both start the same way.
// `-OutputFormat Text` keeps an error on standard error as plain text, not as CLIXML.
/** @public Exercised by the tests. */
export function powershellCommand(script: string): string {
  const encoded = Buffer.from(
    `$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; ${script}`,
    "utf16le",
  ).toString("base64");
  return `powershell -NoProfile -NonInteractive -OutputFormat Text -EncodedCommand ${encoded}`;
}

/** The script text that names a path on the host: `~` is the user's profile, and the rest is one literal. */
function psPath(path: string): string {
  const home = /^~(?:[\\/]|$)/.exec(path);
  if (!home) return psQuote(path);
  const rest = path.slice(home[0].length);
  return rest === "" ? "$HOME" : `(Join-Path $HOME ${psQuote(rest)})`;
}

/**
 * The command that runs the helper at `path` on a Windows host. A native command's output is not
 * reread by PowerShell (3 MB of random bytes came through unchanged), and its exit code is the script's.
 */
export function windowsLaunch(path: string): string {
  return powershellCommand(`& ${psPath(path)}; exit $LASTEXITCODE`);
}

// @unit host.windows-probe Ask a Windows host what it is and whether it has the helper
// One answer line, `present|missing windows-<arch> <path>`: the platform as the build names it
// (`PROCESSOR_ARCHITECTURE` is AMD64 or ARM64) and the path the helper has under the user's
// profile. A host without the helper also gets its cache folder made, so the upload has a place, and loses the
// `.part` files older than an hour (an upload that was killed cannot remove its own).
/** @public Exercised by the tests. */
export function windowsProbeCommand(buildId: string): string {
  return powershellCommand(
    [
      "$a = switch ($env:PROCESSOR_ARCHITECTURE) { 'AMD64' { 'x64' } 'ARM64' { 'arm64' } default { $env:PROCESSOR_ARCHITECTURE.ToLower() } }",
      `$d = Join-Path $HOME ${psQuote(WINDOWS_CACHE_DIR)}`,
      `$p = Join-Path $d ('pane-ade-host-${buildId}-windows-' + $a + '.exe')`,
      'if (Test-Path -LiteralPath $p) { "present windows-$a $p" } else { New-Item -ItemType Directory -Force -Path $d | Out-Null; "missing windows-$a $p" }',
    ].join("; "),
  );
}

/** @public What `windowsProbeCommand` answered. */
export interface WindowsProbe {
  present: boolean;
  platform: string;
  path: string;
}

/** Reads the answer of `windowsProbeCommand`, or null when the host said something else. */
export function parseWindowsProbe(line: string): WindowsProbe | null {
  const match = /^(present|missing) (windows-\S+) (.+)$/.exec(line.trim());
  if (!match?.[2] || !match[3]) return null;
  return { present: match[1] === "present", platform: match[2], path: match[3] };
}

/** One upload attempt's file next to the helper: the token is the attempt's own, so two connections never share one. */
export function windowsPartPath(path: string, token: string): string {
  return `${path}.${token}.part`;
}

/** The same file as `sftp` names it: relative to its root, which is the user's profile, with `/`. */
export function windowsUploadName(path: string, token: string): string {
  const name = windowsPartPath(path, token).slice(path.lastIndexOf("\\") + 1);
  return `${HOST_CACHE_DIR}/${name}`;
}

/** One `sftp` batch line's word: in double quotes, with `\` and `"` escaped. */
function sftpWord(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/** The `sftp` batch that sends `local` to `remote`. */
export function sftpPutBatch(local: string, remote: string): string {
  return `put ${sftpWord(local)} ${sftpWord(remote)}\n`;
}

/** What the uploaded file must be: the local helper's size and SHA-256 (upper or lower case). */
export interface HelperDigest {
  size: number;
  sha256: string;
}

// @unit host.windows-install Make an uploaded file the helper once it is whole
// The file is checked against the local helper's size and SHA-256 (`Get-FileHash` runs in constrained
// language), and a file that differs is deleted and fails the login with what was wrong. The rename
// replaces nothing it must keep: when it fails and the helper is there (another connection finished
// first, or it is running and locked), that one is accepted. The `.part` never stays.
/** @public Exercised by the tests. */
export function windowsInstallCommand(path: string, part: string, digest: HelperDigest): string {
  const file = psQuote(part);
  const target = psQuote(path);
  return powershellCommand(
    [
      `$got = (Get-Item -LiteralPath ${file}).Length`,
      "$bad = $null",
      `if ($got -ne ${digest.size}) { $bad = "the upload is $got bytes, not ${digest.size}" } elseif ((Get-FileHash -Algorithm SHA256 -LiteralPath ${file}).Hash -ne ${psQuote(digest.sha256)}) { $bad = 'the upload is not the helper (its SHA-256 differs)' }`,
      `if ($bad) { Remove-Item -Force -LiteralPath ${file}; throw $bad }`,
      `try { Move-Item -Force -LiteralPath ${file} -Destination ${target} } catch { $moveError = $_; Remove-Item -Force -LiteralPath ${file} -ErrorAction SilentlyContinue; if (-not (Test-Path -LiteralPath ${target})) { throw $moveError } }`,
    ].join("; "),
  );
}

/** The command that removes what a failed upload left. */
export function windowsDiscardCommand(part: string): string {
  return powershellCommand(
    `Remove-Item -Force -LiteralPath ${psQuote(part)} -ErrorAction SilentlyContinue`,
  );
}

// @unit host.powershell-error Read the reason a PowerShell login failed
// A login whose shell is PowerShell hands the error of a script it started as CLIXML (the
// `<Objs>` XML of PowerShell's serialization), the message first and its position after it.
/** @public Exercised by the tests. */
export function powershellReason(stderr: string): string {
  if (!stderr.includes("<Objs")) return stderr;
  const first = /<S S="Error">([\s\S]*?)<\/S>/.exec(stderr)?.[1] ?? stderr;
  return first
    .replaceAll("_x000D__x000A_", "\n")
    .replaceAll("_x000D_", "")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&");
}
