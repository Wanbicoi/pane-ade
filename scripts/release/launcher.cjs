#!/usr/bin/env node
// The `pane-ade` npm package's entry: runs the binary of the platform package that npm installed
// (`@pane-ade/cli-<os>-<arch>`, an optional dependency). Signals and the exit code pass through.
const childProcess = require("node:child_process");

const names = { linux: "linux", darwin: "darwin", win32: "windows" };
const os = names[process.platform];
const packageName = `@pane-ade/cli-${os}-${process.arch}`;
const file = os === "windows" ? "pane-ade.exe" : "pane-ade";

let binary;
try {
  binary = require.resolve(`${packageName}/bin/${file}`);
} catch {
  console.error(
    `pane-ade: no build for ${process.platform}-${process.arch} (${packageName} is not installed)`,
  );
  process.exit(1);
}

const signals = ["SIGINT", "SIGTERM", "SIGHUP"];
const child = childProcess.spawn(binary, process.argv.slice(2), { stdio: "inherit" });
for (const signal of signals) process.on(signal, () => child.kill(signal));
child.on("error", (error) => {
  console.error(error.message);
  process.exit(1);
});
child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
