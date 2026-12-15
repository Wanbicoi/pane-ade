import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, hostname, userInfo } from "node:os";
import { dirname, join, resolve } from "node:path";
import { APP_NAME, PaneAdeError } from "@pane-ade/core";
import { expandTilde } from "@pane-ade/core/config";
import { selfCommand } from "@pane-ade/loader/self-command";

const LABEL = `dev.${APP_NAME}`;
const STATE_DIR = expandTilde(`~/.local/state/${APP_NAME}`);

interface DaemonOptions {
  config?: string;
  port?: string;
  host?: string;
  db?: string;
}

/** What the background service runs, and where. */
export interface DaemonSpec {
  /** The program and its arguments. */
  command: readonly string[];
  cwd: string;
  /** The `PATH` of the shell that enabled it, so the service finds the same tools. */
  path: string;
  /** Where the service's output goes, on a system with no journal. */
  logFile: string;
  /** The account the service runs as, `DOMAIN\\name` on Windows: a task of a user who is not an administrator is refused without it. */
  user: string;
}

// systemd expands `$` and `%` in unit values, so both are doubled to stay literal.
const quote = (value: string) =>
  `"${value.replace(/[\\"]/g, (char) => `\\${char}`).replace(/[$%]/g, (char) => char + char)}"`;

const XML_ENTITIES: Readonly<Record<string, string>> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};
const escapeXml = (value: string) =>
  value.replace(/[&<>"']/g, (char) => XML_ENTITIES[char] ?? char);

/** A Windows command-line argument, as `cmd` passes it on: quoted when it holds a space or a character `cmd` reads as an operator, with the backslashes before the closing quote doubled. A quote is refused earlier (`taskCommandLine`). */
const windowsArgument = (value: string) =>
  /[\s&|<>^()]/.test(value) ? `"${value.replace(/(\\+)$/, "$1$1")}"` : value;

/** A PowerShell single-quoted string. */
const psQuote = (value: string) => `'${value.replaceAll("'", "''")}'`;

/** @public Builds the systemd user unit that runs the program and restarts it on failure, without root. */
export function renderUnit(spec: DaemonSpec): string {
  return [
    "[Unit]",
    "Description=pane-ade background server",
    "After=network-online.target",
    "",
    "[Service]",
    "Type=simple",
    `Environment=${quote(`PATH=${spec.path}`)}`,
    `WorkingDirectory=${spec.cwd}`,
    `ExecStart=${spec.command.map(quote).join(" ")}`,
    "Restart=on-failure",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");
}

/** @public Builds the macOS launchd job that runs the program from login and restarts it after a failure. */
export function renderPlist(spec: DaemonSpec): string {
  const strings = spec.command.map((part) => `    <string>${escapeXml(part)}</string>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
${strings.join("\n")}
  </array>
  <key>WorkingDirectory</key>
  <string>${escapeXml(spec.cwd)}</string>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key>
    <string>${escapeXml(spec.path)}</string>
  </dict>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <dict>
    <key>SuccessfulExit</key>
    <false/>
  </dict>
  <key>StandardOutPath</key>
  <string>${escapeXml(spec.logFile)}</string>
  <key>StandardErrorPath</key>
  <string>${escapeXml(spec.logFile)}</string>
</dict>
</plist>
`;
}

/**
 * The command line a Windows task runs: the program through `cmd`, which writes its output to the
 * log file, inside a headless `conhost` so no console window opens at logon. `cmd` expands `%` and
 * reads `"` its own way, so a path or argument with either is refused; `& | < > ^ ( )` are quoted.
 */
function taskCommandLine(spec: DaemonSpec): string {
  const parts = [...spec.command, spec.logFile];
  if (parts.some((part) => /["%]/.test(part))) {
    throw new PaneAdeError(
      `a Windows task cannot run a path with a quote or a percent sign: ${parts.join(" ")}`,
    );
  }
  const [program = "", ...args] = spec.command;
  const line = [`"${program}"`, ...args.map(windowsArgument)].join(" ");
  return `--headless cmd.exe /d /s /c "${line} >> "${spec.logFile}" 2>&1"`;
}

/** @public Builds the Windows scheduled task that runs the program at logon, without a console window, and restarts it after a failure. */
export function renderTask(spec: DaemonSpec): string {
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>pane-ade background server</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>${escapeXml(spec.user)}</UserId>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${escapeXml(spec.user)}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <RestartOnFailure>
      <Interval>PT1M</Interval>
      <Count>10</Count>
    </RestartOnFailure>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>conhost.exe</Command>
      <Arguments>${escapeXml(taskCommandLine(spec))}</Arguments>
      <WorkingDirectory>${escapeXml(spec.cwd)}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`;
}

/** Runs a service manager's tool; `show` hands it the terminal, `tolerate` accepts a failure. */
function tool(
  command: string,
  args: readonly string[],
  how: { show?: "inherit"; tolerate?: true } = {},
): void {
  const result = spawnSync(command, [...args], {
    encoding: "utf8",
    ...(how.show ? { stdio: how.show } : {}),
  });
  if (result.error) throw new PaneAdeError(`${command}: ${result.error.message}`);
  if (result.status !== 0 && !how.tolerate && result.signal === null) {
    const detail = how.show ? `status ${result.status}` : (result.stderr || result.stdout).trim();
    throw new PaneAdeError(`${command} ${args.join(" ")} failed: ${detail}`);
  }
}

/** How one operating system keeps pane-ade running in the background. */
interface Service {
  /** The file that defines the service. */
  readonly file: string;
  render(spec: DaemonSpec): string | Uint8Array;
  /** Start it now and at every login. */
  start(): void;
  /** Stop it and take it out of login. */
  stop(): void;
  status(): void;
  restart(): void;
  logs(): void;
}

function linuxService(): Service {
  const unit = `${APP_NAME}.service`;
  const systemctl = (args: readonly string[], how?: Parameters<typeof tool>[2]) =>
    tool("systemctl", ["--user", ...args], how);
  return {
    file: join(process.env.XDG_CONFIG_HOME ?? expandTilde("~/.config"), "systemd", "user", unit),
    render: renderUnit,
    start() {
      systemctl(["daemon-reload"]);
      systemctl(["enable", "--now", unit]);
    },
    stop() {
      systemctl(["disable", "--now", unit]);
    },
    status: () => systemctl(["status", "--no-pager", unit], { show: "inherit", tolerate: true }),
    restart: () => systemctl(["restart", unit]),
    logs: () => tool("journalctl", ["--user", "-u", unit, "-n", "100", "-f"], { show: "inherit" }),
  };
}

function macService(): Service {
  const domain = `gui/${process.getuid?.() ?? 0}`;
  const target = `${domain}/${LABEL}`;
  const file = join(homedir(), "Library", "LaunchAgents", `${LABEL}.plist`);
  return {
    file,
    render: renderPlist,
    start() {
      tool("launchctl", ["bootout", target], { tolerate: true });
      tool("launchctl", ["bootstrap", domain, file]);
    },
    stop: () => tool("launchctl", ["bootout", target]),
    status: () => tool("launchctl", ["print", target], { show: "inherit", tolerate: true }),
    restart: () => tool("launchctl", ["kickstart", "-k", target]),
    logs: () => tool("tail", ["-n", "100", "-f", logFile()], { show: "inherit" }),
  };
}

/** @public The PowerShell that ends every `cmd` whose command line names `log`, with what it started. */
export function endTaskScript(log: string): string {
  return (
    `$log = ${psQuote(log)}; ` +
    "Get-CimInstance Win32_Process -Filter \"Name = 'cmd.exe'\" | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($log) } | " +
    "ForEach-Object { taskkill /PID $_.ProcessId /T /F | Out-Null }"
  );
}

/** @public The PowerShell that follows the last lines of `log`. */
export function logsScript(log: string): string {
  return `Get-Content -Tail 100 -Wait -LiteralPath ${psQuote(log)}`;
}

/**
 * Ends what a task started. `schtasks /End` stops only the headless `conhost`; the `cmd` under it,
 * and the program, run on outside the task's job. The `cmd` is the one whose command line names the
 * log file, so it is ended with everything it started.
 */
function endTask(): void {
  tool("schtasks", ["/End", "/TN", APP_NAME], { tolerate: true });
  tool("powershell", ["-NoProfile", "-NonInteractive", "-Command", endTaskScript(logFile())], {
    tolerate: true,
  });
}

function windowsService(): Service {
  const file = join(STATE_DIR, "daemon", `${APP_NAME}-task.xml`);
  return {
    file,
    // `schtasks /XML` reads UTF-16 with a byte order mark.
    render: (spec) =>
      Buffer.concat([Buffer.from("\uFEFF", "utf16le"), Buffer.from(renderTask(spec), "utf16le")]),
    start() {
      endTask();
      tool("schtasks", ["/Create", "/TN", APP_NAME, "/XML", file, "/F"]);
      tool("schtasks", ["/Run", "/TN", APP_NAME]);
    },
    stop() {
      endTask();
      tool("schtasks", ["/Delete", "/TN", APP_NAME, "/F"]);
    },
    status: () =>
      tool("schtasks", ["/Query", "/TN", APP_NAME, "/V", "/FO", "LIST"], {
        show: "inherit",
        tolerate: true,
      }),
    restart() {
      endTask();
      tool("schtasks", ["/Run", "/TN", APP_NAME]);
    },
    logs: () =>
      tool("powershell", ["-NoProfile", "-Command", logsScript(logFile())], { show: "inherit" }),
  };
}

/** @public `DOMAIN\name` of the logged-on user; the machine name stands in for a missing domain, as for a local account. */
export function windowsUser(env: Readonly<Record<string, string | undefined>>): string {
  const name = env.USERNAME || userInfo().username;
  return `${env.USERDOMAIN || env.COMPUTERNAME || hostname()}\\${name}`;
}

const logFile = () => join(STATE_DIR, "daemon.log");

function serviceFor(platform: NodeJS.Platform): Service {
  switch (platform) {
    case "linux":
      return linuxService();
    case "darwin":
      return macService();
    case "win32":
      return windowsService();
    default:
      throw new PaneAdeError(`daemon mode is not supported on ${platform}`);
  }
}

function spec(options: DaemonOptions): DaemonSpec {
  const args: string[] = [];
  if (options.config !== undefined) args.push("--config", resolve(options.config));
  if (options.port !== undefined) args.push("--port", options.port);
  if (options.host !== undefined) args.push("--host", options.host);
  if (options.db !== undefined) args.push("--db", resolve(options.db));
  return {
    command: [...selfCommand(), ...args],
    cwd: homedir(),
    path: process.env.PATH ?? "",
    logFile: logFile(),
    user: windowsUser(process.env),
  };
}

// @unit cli.daemon-enable Run pane-ade in the background and start it at login
function enableDaemon(options: DaemonOptions): void {
  const service = serviceFor(process.platform);
  mkdirSync(dirname(service.file), { recursive: true });
  mkdirSync(STATE_DIR, { recursive: true });
  // `logs` follows the file, so it exists before the service writes to it.
  appendFileSync(logFile(), "");
  writeFileSync(service.file, service.render(spec(options)));
  service.start();
  console.log(`pane-ade daemon enabled (${service.file})`);
  if (process.platform === "linux") {
    console.log(
      "It starts at login. To start it before login, run once: sudo loginctl enable-linger $USER",
    );
  }
}

// @unit cli.daemon-disable Stop the background server and remove its service
function disableDaemon(): void {
  const service = serviceFor(process.platform);
  if (!existsSync(service.file)) {
    console.log("pane-ade daemon is not enabled");
    return;
  }
  service.stop();
  rmSync(service.file, { force: true });
  console.log("pane-ade daemon disabled");
}

// @unit cli.daemon-status Show whether the background server is running
function daemonStatus(): void {
  serviceFor(process.platform).status();
}

// @unit cli.daemon-restart Restart the background server
function restartDaemon(): void {
  serviceFor(process.platform).restart();
  console.log("pane-ade daemon restarted");
}

// @unit cli.daemon-logs Follow the background server's log
function daemonLogs(): void {
  serviceFor(process.platform).logs();
}

// @unit cli.daemon Run the server in the background as the system's own service
/** @public Runs one `pane-ade daemon` action: a systemd user service on Linux, a launchd job on macOS, a scheduled task on Windows. Throws PaneAdeError on an unknown action or when the system's tool fails. */
export function runDaemon(action: string | undefined, options: DaemonOptions): void {
  switch (action) {
    case "enable":
      enableDaemon(options);
      return;
    case "disable":
      disableDaemon();
      return;
    case "status":
      daemonStatus();
      return;
    case "logs":
      daemonLogs();
      return;
    case "restart":
      restartDaemon();
      return;
    default:
      throw new PaneAdeError("usage: pane-ade daemon enable|disable|status|logs|restart");
  }
}
