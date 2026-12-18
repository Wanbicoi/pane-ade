import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadPaneAdeConfig, writeStarterConfig } from "@pane-ade/composition/server";
import { PaneAdeError, VERSION } from "@pane-ade/core";
import { readRawConfig } from "@pane-ade/core/config";
import { linkHostPackages } from "@pane-ade/loader";
import { bunCli } from "@pane-ade/loader/self-command";
import { loadPanes, run } from "@pane-ade/server";
import { Command, Option } from "commander";
import { cssHooksPage } from "./css-hooks.ts";
import { CTL_GUIDE, type CtlOptions, ctlCall, ctlProcedures } from "./ctl.ts";
import {
  type DaemonOptions,
  daemonLogs,
  daemonStatus,
  disableDaemon,
  enableDaemon,
  restartDaemon,
} from "./daemon.ts";
import { iconList } from "./icons.ts";
import {
  type MarketOptions,
  marketInfo,
  marketInstall,
  marketList,
  marketRemove,
  marketSearch,
  marketUpdate,
} from "./market.ts";
import { checkContract, listPanePackages, newPanePackage } from "./panes.ts";
import { writeSource } from "./source.ts";
import { exportThemes } from "./themes.ts";

/** The repository root when pane-ade runs from source (`packages/apps/cli/bin` is four below it). */
const REPO = resolve(import.meta.dir, "..", "..", "..", "..");

interface ServerOptions {
  port?: string;
  host?: string;
  db?: string;
  config?: string;
  safe?: boolean;
}

const CONFIG_HELP = `
Config resolution: --config → PANE_ADE_CONFIG → ~/.config/pane-ade/config.json → defaults.
The active workspace's pane-ade.json and pane-ade.local.json are merged over it.
Everything (settings, workspaces, panes, layout, agents) lives in the single SQLite database.`;

const configOption = () =>
  new Option("-c, --config <path>", "config file (default ~/.config/pane-ade/config.json)");
const indexOption = () =>
  new Option("--index <git-url-or-path>", "marketplace index (or PANE_ADE_MARKET_INDEX)");
const yesOption = () => new Option("-y, --yes", "skip the confirmation prompt");

/** How the server runs: the root command starts it with these, and `daemon enable` passes them on. */
function withServerOptions(command: Command): Command {
  return command
    .option("-p, --port <number>", "port to listen on (default 4780)")
    .option("-H, --host <address>", "bind address (default 127.0.0.1)")
    .option("-d, --db <path>", "SQLite database path (default ~/.local/state/pane-ade/pane-ade.db)")
    .addOption(configOption());
}

/** The server a command talks to: `--url`, or `--host`/`--port` (and their environment variables). */
function withTarget(command: Command): Command {
  return command
    .option("--url <http://host:port>", "server to call")
    .option("-H, --host <address>", "server host (PANE_ADE_HOST, default 127.0.0.1)")
    .option("-p, --port <number>", "server port (PANE_ADE_PORT, default 4780)");
}

// @unit cli.eval-run Run a script in an open browser tab and print its value
// The script is the arguments joined, or stdin when the first is `-`. It is sent as
// the `eval.client` procedure, so it needs the server's `dev.eval` switch on.
async function runEval(args: readonly string[], options: CtlOptions): Promise<void> {
  const code = args[0] === "-" ? readFileSync(0, "utf8") : args.join(" ");
  if (code.trim() === "") throw new PaneAdeError('the script is empty (use "-" for stdin)');
  // @call cli.ctl-call Call one procedure
  await ctlCall("eval.client", JSON.stringify({ code }), options);
}

// @unit cli.bun Run the bun CLI this program carries
// A user pane's npm packages install with it, so a user needs no separate bun on the PATH.
function runBun(args: readonly string[]): void {
  // TODO: BUN_BE_BUN reaches every process bun starts, so a package script run by
  // `pane-ade bun run` that calls the compiled `pane-ade` gets bun instead of pane-ade.
  const bun = bunCli();
  const result = Bun.spawnSync([bun.command, ...args], {
    env: { ...process.env, ...bun.env },
    stdin: "inherit",
    stdout: "inherit",
    stderr: "inherit",
  });
  process.exit(result.exitCode ?? 1);
}

// @unit cli.start Start the server
// Resolves configuration, creates services, starts the HTTP/WS
// server, and prints the local URL.
async function startServer(flags: ServerOptions): Promise<void> {
  // NOTE: User panes add pane types, commands, and config sections, so they load
  // before the config is validated.
  // NOTE: A first run with no config file gets the starter (the example config), styled with the
  // bundled themes; an explicit --config is never written.
  if (flags.config === undefined) {
    const written = writeStarterConfig();
    if (written) console.log(`wrote a starter config to ${written}`);
  }
  // NOTE: The config folder's copy of the host packages (the SDK a user pane imports) comes from this
  // binary. Writing it at every start replaces a copy an older build left behind.
  linkHostPackages(readRawConfig({ path: flags.config }).dir);
  const panes = await loadPanes({ path: flags.config, safeMode: flags.safe });

  // @call core.load-config Resolve configuration
  const config = loadPaneAdeConfig(
    {
      path: flags.config,
      overrides: { port: flags.port, host: flags.host, database: flags.db },
    },
    panes.composition,
  );

  // @call server.run Start the server
  const server = await run(config, { cwd: process.cwd(), panes });

  console.log(`open  ${server.url}\ndb    ${config.database}`);

  let closing = false;

  // @unit cli.shutdown Shut down the server
  async function shutdown() {
    if (closing) return;
    closing = true;
    await server.stop();
    process.exit(0);
  }

  // @call cli.shutdown Graceful shutdown
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
}

// @unit cli.program The commands, their arguments and options, in one definition
// The help, the usage errors and the parsing all come from it, so they cannot disagree.
function program(): Command {
  const cli = withServerOptions(new Command("pane-ade"))
    .description("personal agentic development environment")
    .version(VERSION, "-v, --version", "print the version")
    .helpOption("-h, --help", "show help")
    .enablePositionalOptions()
    .showHelpAfterError("(add --help for usage)")
    .option("--safe", "start without user panes (recovery mode)")
    .addHelpText("after", CONFIG_HELP)
    .allowExcessArguments(true)
    .action(async (options: ServerOptions, command: Command) => {
      const unknown = command.args[0];
      if (unknown !== undefined)
        throw new PaneAdeError(`unknown command "${unknown}" (add --help for usage)`);
      // @call cli.start Start the server
      await startServer(options);
    });

  cli
    .command("user-panes")
    .description("list built-in and user panes")
    .addOption(configOption())
    .action((options: { config?: string }) => listPanePackages(options));

  cli
    .command("new <id>")
    .description("scaffold a user pane")
    .option("--slot <built-in>", "replace this built-in pane")
    .addOption(configOption())
    .action((id: string, options: { config?: string; slot?: string }) =>
      newPanePackage(id, options),
    );

  cli
    .command("check-contract <pane-id>")
    .description("run the built-in contract's conformance suite against a user pane")
    .addOption(configOption())
    .action((id: string, options: { config?: string }) => checkContract(id, options));

  cli
    .command("bun")
    .description("run the bun CLI inside pane-ade, e.g. `pane-ade bun install` in a pane's folder")
    .argument("[args...]", "arguments for bun")
    .helpOption(false)
    .allowUnknownOption()
    .passThroughOptions()
    // @call cli.bun Run bun for the user, e.g. to install a pane's packages
    .action((args: string[]) => runBun(args));

  const ref = cli
    .command("ref")
    .description("reference material for this version: theme hooks, icons, source, themes");
  ref
    .command("css-hooks [page]")
    .description("print the theme hooks (slots, states, variables); no page prints the index")
    // @call cli.css-hooks Print a css-hooks page of this build
    .action((page?: string) => void process.stdout.write(cssHooksPage(page)));
  ref
    .command("icons")
    .description("list the icon names the built-in themes define, one per line")
    // @call cli.icons-list Print the icon names a pane may use without defining them
    .action(() => void console.log(iconList()));
  ref
    .command("source <dir>")
    .description("write this build's source (packages/, docs/) into a new or empty folder")
    .action(async (dir: string) => {
      // @call cli.source-write Write this build's source into an empty folder
      const count = await writeSource(dir, REPO);
      console.log(`wrote ${count} file(s) to ${resolve(dir)}`);
    });
  ref
    .command("themes <dir>")
    .description("write the built-in themes into a folder as css files (existing files are kept)")
    .action((dir: string) => {
      // @call cli.themes-export Copy the built-in themes into a folder as css files
      const { written, kept } = exportThemes(dir);
      console.log(`wrote ${written.length} theme(s) to ${resolve(dir)}`);
      if (kept.length > 0) console.log(`kept ${kept.length} existing file(s)`);
    });

  const ctl = cli
    .command("ctl")
    .description("call any procedure of a running server (prints JSON)")
    .addHelpText("after", CTL_GUIDE);
  // The target is accepted before the verb (`ctl --port 4791 call …`) and after it.
  withTarget(ctl);
  withTarget(ctl.command("procedures [prefix]"))
    .description("list procedures: path, kind, description, input JSON Schema")
    // @call cli.ctl-procedures List procedures with their input schemas
    .action((prefix: string | undefined, _options: CtlOptions, command: Command) =>
      ctlProcedures(prefix, command.optsWithGlobals<CtlOptions>()),
    );
  withTarget(ctl.command("call <path> [json]"))
    .description("call one procedure with a JSON input")
    .option("--field <path>", "print only the value at a dot path of the result, e.g. result.0.id")
    // @call cli.ctl-call Call one procedure
    .action((path: string, json: string | undefined, _options: CtlOptions, command: Command) =>
      ctlCall(path, json, command.optsWithGlobals<CtlOptions>()),
    );

  withTarget(cli.command("eval <code...>"))
    .description(
      'run a script in an open browser tab, with the UI SDK in scope ("-" reads stdin; needs dev.eval)',
    )
    // @call cli.eval-run Run a script in an open browser tab and print its value
    .action((code: string[], options: CtlOptions) => runEval(code, options));

  const market = cli
    .command("market")
    .description("search, install and update panes from a git marketplace index");
  market
    .command("search [query]")
    .description("search the marketplace index")
    .addOption(indexOption())
    .addOption(configOption())
    .action((query: string | undefined, options: MarketOptions) => marketSearch(query, options));
  market
    .command("info <id>")
    .description("show what a listed pane declares and what its source does")
    .addOption(indexOption())
    .addOption(configOption())
    .action((id: string, options: MarketOptions) => marketInfo(id, options));
  market
    .command("install <id>")
    .description("install a listed pane after showing what it declares and what its source does")
    .addOption(indexOption())
    .addOption(yesOption())
    .addOption(configOption())
    .action((id: string, options: MarketOptions) => marketInstall(id, options));
  market
    .command("update <id>")
    .description("update, showing what changed in what it can do")
    .addOption(yesOption())
    .addOption(configOption())
    .action((id: string, options: MarketOptions) => marketUpdate(id, options));
  market
    .command("remove <id>")
    .description("remove a marketplace-installed pane")
    .addOption(configOption())
    .action((id: string, options: MarketOptions) => marketRemove(id, options));
  market
    .command("list")
    .description("list panes installed from the marketplace")
    .addOption(configOption())
    .action((options: MarketOptions) => marketList(options));

  const daemon = cli
    .command("daemon")
    .description(
      "run the server in the background (systemd user service, launchd job or scheduled task)",
    );
  withServerOptions(daemon.command("enable"))
    .description("start the server in the background now and at login")
    // @call cli.daemon-enable Run pane-ade in the background and start it at login
    .action((options: DaemonOptions) => enableDaemon(options));
  daemon
    .command("disable")
    .description("stop the background server and remove its service")
    .action(() => disableDaemon());
  daemon
    .command("status")
    .description("show whether the background server is running")
    .action(() => daemonStatus());
  daemon
    .command("logs")
    .description("follow the background server's log")
    .action(() => daemonLogs());
  daemon
    .command("restart")
    .description("restart the background server")
    .action(() => restartDaemon());

  return cli;
}

// @unit cli.main Run the pane-ade CLI
async function main(): Promise<void> {
  // @call cli.program The commands, their arguments and options, in one definition
  await program().parseAsync(process.argv);
}

void main().catch((error: unknown) => {
  if (error instanceof PaneAdeError) {
    console.error(`pane-ade: ${error.message}`);
    process.exit(1);
  }
  throw error;
});
