import { describe, expect, test } from "bun:test";
import { Window } from "happy-dom";
import {
  type DaemonSpec,
  endTaskScript,
  logsScript,
  renderPlist,
  renderTask,
  renderUnit,
  windowsUser,
} from "./daemon.ts";

const spec: DaemonSpec = {
  command: ["/usr/bin/pane-ade", "--config", "/home/me/pane-ade.json", "--port", "4790"],
  cwd: "/home/me",
  path: "/usr/bin:/bin",
  logFile: "/home/me/.local/state/pane-ade/daemon.log",
  user: "me",
};

const { DOMParser } = new Window();

function xml(source: string) {
  return new DOMParser().parseFromString(source, "text/xml");
}

describe("daemon systemd unit", () => {
  test("is a user service that runs the program itself and restarts it on failure", () => {
    const unit = renderUnit(spec);
    expect(unit).toContain("Type=simple");
    expect(unit).toContain(
      'ExecStart="/usr/bin/pane-ade" "--config" "/home/me/pane-ade.json" "--port" "4790"',
    );
    expect(unit).toContain('Environment="PATH=/usr/bin:/bin"');
    expect(unit).toContain("WorkingDirectory=/home/me");
    expect(unit).toContain("Restart=on-failure");
    expect(unit).toContain("WantedBy=default.target");
  });

  test("doubles systemd specifiers and escapes quotes in paths", () => {
    const unit = renderUnit({ ...spec, command: ['/opt/a"b$c%d/pane-ade'] });
    expect(unit).toContain('ExecStart="/opt/a\\"b$$c%%d/pane-ade"');
  });
});

describe("daemon launch agent", () => {
  test("keeps the program running from login, restarting it after a failure, and logs to one file", () => {
    const plist = renderPlist(spec);
    const keys = [...xml(plist).querySelectorAll("plist > dict > *")].map(
      (node) => node.textContent,
    );
    expect(keys).toContain("dev.pane-ade");
    expect(plist).toContain("<key>RunAtLoad</key>\n  <true/>");
    expect(plist).toContain("<key>SuccessfulExit</key>\n    <false/>");
    expect(plist).toContain("<string>/usr/bin/pane-ade</string>");
    expect(plist).toContain("<string>/home/me/pane-ade.json</string>");
    expect(plist).toContain(
      "<key>StandardOutPath</key>\n  <string>/home/me/.local/state/pane-ade/daemon.log</string>",
    );
    expect(plist).toContain("<key>PATH</key>\n    <string>/usr/bin:/bin</string>");
  });

  test("escapes markup in paths", () => {
    const plist = renderPlist({ ...spec, command: ["/opt/a&b/<pane-ade>"] });
    expect(plist).toContain("<string>/opt/a&amp;b/&lt;pane-ade&gt;</string>");
    expect(xml(plist).querySelector("parsererror")).toBeNull();
  });
});

describe("daemon scheduled task", () => {
  const windows: DaemonSpec = {
    command: [
      "C:\\Program Files\\pane-ade\\pane-ade.exe",
      "--port",
      "4790",
      "--db",
      "C:\\My Data\\p.db",
    ],
    cwd: "C:\\Users\\me",
    path: "C:\\Windows",
    logFile: "C:\\Users\\me\\.local\\state\\pane-ade\\daemon.log",
    user: "AzureAD\\me",
  };

  test("starts at logon, for the user who enabled it, and restarts the program after a failure", () => {
    const task = xml(renderTask(windows));
    expect(task.querySelector("parsererror")).toBeNull();
    expect(task.querySelector("Triggers > LogonTrigger")).not.toBeNull();
    expect(task.querySelector("LogonTrigger > UserId")?.textContent).toBe("AzureAD\\me");
    expect(task.querySelector("Principal > UserId")?.textContent).toBe("AzureAD\\me");
    expect(task.querySelector("RestartOnFailure > Count")?.textContent).toBe("10");
    expect(task.querySelector("ExecutionTimeLimit")?.textContent).toBe("PT0S");
  });

  test("runs the program through cmd in a headless console, its output in the log file", () => {
    const task = xml(renderTask(windows));
    expect(task.querySelector("Exec > Command")?.textContent).toBe("conhost.exe");
    expect(task.querySelector("Exec > Arguments")?.textContent).toBe(
      '--headless cmd.exe /d /s /c ""C:\\Program Files\\pane-ade\\pane-ade.exe" --port 4790 --db "C:\\My Data\\p.db" >> "C:\\Users\\me\\.local\\state\\pane-ade\\daemon.log" 2>&1"',
    );
    expect(task.querySelector("Exec > WorkingDirectory")?.textContent).toBe("C:\\Users\\me");
  });

  test("doubles the backslash before a closing quote", () => {
    const task = xml(renderTask({ ...windows, command: ["C:\\p.exe", "C:\\My Data\\"] }));
    expect(task.querySelector("Exec > Arguments")?.textContent).toContain(
      '"C:\\p.exe" "C:\\My Data\\\\" >>',
    );
  });

  test("refuses a path that cmd would read differently", () => {
    expect(() => renderTask({ ...windows, command: ["C:\\100%\\p.exe"] })).toThrow("percent");
    expect(() => renderTask({ ...windows, command: ["C:\\p.exe", 'say "hi"'] })).toThrow("quote");
  });

  test("quotes an argument with a character cmd reads as an operator", () => {
    const command = ["C:\\p.exe", "a&b", "(x)", "c^d", "e|f", "<g>"];
    const task = xml(renderTask({ ...windows, command }));
    expect(task.querySelector("Exec > Arguments")?.textContent).toContain(
      '"C:\\p.exe" "a&b" "(x)" "c^d" "e|f" "<g>" >>',
    );
  });

  test("ends the cmd that names the log file, with a quote in the path escaped", () => {
    const script = endTaskScript("C:\\Users\\o'brien\\daemon.log");
    expect(script).toContain("$log = 'C:\\Users\\o''brien\\daemon.log';");
    expect(script).toContain("Name = 'cmd.exe'");
    expect(script).toContain("taskkill /PID $_.ProcessId /T /F");
  });

  test("follows the log file by literal path", () => {
    expect(logsScript("C:\\a b\\daemon.log")).toBe(
      "Get-Content -Tail 100 -Wait -LiteralPath 'C:\\a b\\daemon.log'",
    );
  });

  test("names the user with the domain, or the machine for a local account", () => {
    expect(windowsUser({ USERDOMAIN: "AzureAD", USERNAME: "me", COMPUTERNAME: "PC" })).toBe(
      "AzureAD\\me",
    );
    expect(windowsUser({ USERNAME: "me", COMPUTERNAME: "PC" })).toBe("PC\\me");
  });
});
