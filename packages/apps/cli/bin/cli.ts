import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { loadPaneAdeConfig, writeStarterConfig } from "@pane-ade/composition/server";
import { errorMessage, PaneAdeError, VERSION } from "@pane-ade/core";
import { readRawConfig } from "@pane-ade/core/config";
import { linkHostPackages } from "@pane-ade/loader";
import { loadPanes, run } from "@pane-ade/server";
import { cssHooksPage } from "./css-hooks.ts";
import { CTL_HELP, runCtl } from "./ctl.ts";
import { runDaemon } from "./daemon.ts";
import { runMarket } from "./market.ts";
import { checkContract, ejectPane, listPanePackages, newPanePackage } from "./panes.ts";
import { exportThemes } from "./themes.ts";

const HELP = `pane-ade — personal agentic development environment

Usage:
  pane-ade [options]                      start the server
  pane-ade user-panes                     list built-in and user panes
  pane-ade new <id> [--slot <built-in>]   scaffold a user pane (--slot replaces a built-in)
  pane-ade eject <built-in>               copy a built-in's source into the config folder as a reference
  pane-ade themes export <dir>            copy the built-in themes into <dir> as css files (existing files are kept)
  pane-ade css-hooks [page]               print this version's theme hooks (slots, states, variables); no page prints the index
  pane-ade check-contract <pane-id>    run the built-in contract's conformance suite against a user pane
  pane-ade ctl procedures|call ...        call any procedure of a running server (pane-ade ctl help)
  pane-ade eval <code|->                  run a script in an open browser tab, with the UI SDK in scope (needs dev.eval)
  pane-ade market search <query>          search the marketplace index
  pane-ade market info <id>               show what a listed pane declares and what its source does
  pane-ade market install <id> [--yes]    install after showing that disclosure (--yes skips the prompt)
  pane-ade market update <id> [--yes]     update, showing what changed in what it can do
  pane-ade market remove <id>             remove a marketplace-installed pane
  pane-ade market list                    list panes installed from the marketplace
  pane-ade daemon enable|disable|status|logs|restart
                                          run the server in the background (systemd user service, launchd job or scheduled task)
                                     market commands need --index <git-url-or-path> or PANE_ADE_MARKET_INDEX

Options:
  -p, --port <number>    port to listen on (default 4780)
  -H, --host <address>   bind address (default 127.0.0.1)
  -d, --db <path>        SQLite database path (default ~/.local/state/pane-ade/pane-ade.db)
  -c, --config <path>    path to pane-ade.json
      --safe             start without user panes (recovery mode)
  -v, --version          print version
  -h, --help             show this help

Config resolution: --config → PANE_ADE_CONFIG → ~/.config/pane-ade/config.json → defaults.
The active workspace's pane-ade.json and pane-ade.local.json are merged over it.
Everything (settings, workspaces, panes, layout, agents) lives in the single SQLite database.`;

interface CliFlags {
  positionals: string[];
  slot?: string;
  index?: string;
  url?: string;
  yes?: boolean;
  port?: string;
  host?: string;
  db?: string;
  config?: string;
  safe?: boolean;
  version?: boolean;
  help?: boolean;
}

// @unit cli.parse-args Parse CLI flags
function parseCli(): CliFlags {
  try {
    const { values, positionals } = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: true,
      options: {
        slot: { type: "string" },
        index: { type: "string" },
        url: { type: "string" },
        yes: { type: "boolean", short: "y" },
        port: { type: "string", short: "p" },
        host: { type: "string", short: "H" },
        db: { type: "string", short: "d" },
        config: { type: "string", short: "c" },
        safe: { type: "boolean" },
        version: { type: "boolean", short: "v" },
        help: { type: "boolean", short: "h" },
      },
    });
    return {
      slot: values.slot,
      index: values.index,
      url: values.url,
      yes: values.yes,
      port: values.port,
      host: values.host,
      db: values.db,
      config: values.config,
      safe: values.safe,
      version: values.version,
      help: values.help,
      positionals,
    };
  } catch (error) {
    console.error(`${errorMessage(error)}\n`);
    console.log(HELP);
    process.exit(1);
  }
}

// @unit cli.eval-run Run a script in an open browser tab and print its value
// The script is the arguments joined, or stdin when the first is `-`. It is sent as
// the `eval.client` procedure, so it needs the server's `dev.eval` switch on.
async function runEval(args: readonly string[], flags: CliFlags): Promise<void> {
  const code = args[0] === "-" ? readFileSync(0, "utf8") : args.join(" ");
  if (code.trim() === "") {
    throw new PaneAdeError('usage: pane-ade eval <code|-> (use "-" for stdin)');
  }
  // @call cli.ctl-call Call the procedure with its JSON input
  await runCtl(["call", "eval.client", JSON.stringify({ code })], flags);
}

// @unit cli.subcommand Run a pane-management subcommand
async function runSubcommand(
  command: string,
  argument: string | undefined,
  flags: CliFlags,
): Promise<void> {
  const common = { config: flags.config };
  switch (command) {
    case "ctl":
      if (flags.help) {
        console.log(CTL_HELP);
        return;
      }
      // @call cli.ctl Run a control subcommand against the running server
      await runCtl(flags.positionals.slice(1), flags);
      return;
    case "eval":
      // @call cli.eval-run Run a script in an open browser tab and print its value
      await runEval(flags.positionals.slice(1), flags);
      return;
    case "market":
      await runMarket(flags.positionals[1], flags.positionals[2], {
        ...common,
        index: flags.index,
        yes: flags.yes === true,
      });
      return;
    case "daemon":
      // @call cli.daemon Run the server in the background as the system's own service
      runDaemon(argument, {
        config: flags.config,
        port: flags.port,
        host: flags.host,
        db: flags.db,
      });
      return;
    case "user-panes":
      listPanePackages(common);
      return;
    case "new":
      if (!argument) throw new PaneAdeError("usage: pane-ade new <id> [--slot <built-in>]");
      newPanePackage(argument, { ...common, slot: flags.slot });
      return;
    case "check-contract":
      if (!argument) throw new PaneAdeError("usage: pane-ade check-contract <pane-id>");
      await checkContract(argument, common);
      return;
    case "eject":
      if (!argument) throw new PaneAdeError("usage: pane-ade eject <built-in>");
      ejectPane(argument, common);
      return;
    case "css-hooks":
      process.stdout.write(cssHooksPage(argument));
      return;
    case "themes": {
      const destination = flags.positionals[2];
      if (argument !== "export" || !destination)
        throw new PaneAdeError("usage: pane-ade themes export <dir>");
      const { written, kept } = exportThemes(destination);
      console.log(`wrote ${written.length} theme(s) to ${resolve(destination)}`);
      if (kept.length > 0) console.log(`kept ${kept.length} existing file(s)`);
      return;
    }
    default:
      throw new PaneAdeError(`unknown command "${command}"\n\n${HELP}`);
  }
}

// @unit cli.main Start the pane-ade CLI
// Resolves configuration, creates services, starts the HTTP/WS
// server, and prints the local URL.
async function main(): Promise<void> {
  // @call cli.parse-args Parse CLI flags
  const flags = parseCli();
  if (flags.help && flags.positionals[0] !== "ctl") {
    console.log(HELP);
    process.exit(0);
  }
  if (flags.version) {
    console.log(VERSION);
    process.exit(0);
  }

  const [command, argument] = flags.positionals;
  if (command !== undefined) {
    await runSubcommand(command, argument, flags);
    return;
  }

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

void main().catch((error: unknown) => {
  if (error instanceof PaneAdeError) {
    console.error(`pane-ade: ${error.message}`);
    process.exit(1);
  }
  throw error;
});
