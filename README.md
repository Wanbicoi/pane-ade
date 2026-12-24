<p align="center">
  <img src="docs/assets/logo.svg" alt="pane-ade logo" width="120">
</p>

<h1 align="center">pane-ade</h1>

<p align="center">
  <b>A personal agentic development environment in your browser.</b><br>
  Terminal, editor, git and AI coding agents as panes you arrange, script and extend.
</p>

<p align="center">
  <a href="./LICENSE">Apache-2.0</a> ·
  <a href="./docs/install.md">Install</a> ·
  <a href="./docs/architecture.md">Architecture</a> ·
  <a href="./docs/examples/">Examples</a> ·
  <a href="./CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <img src="docs/assets/demo.gif" alt="pane-ade demo" width="800">
</p>

## Why pane-ade

- **Agents next to your work.** Chat with Claude or Codex (or any [ACP](https://agentclientprotocol.com) agent) beside your terminal, editor and diffs, not in a separate app.
- **Everything is a pane.** Tabs, splits, floating windows, a dock and workspaces, all one layout model.
- **Any machine.** Run a workspace on a remote host over SSH with the same UI.
- **Any screen.** A mobile view shows one pane at a time on a phone.
- **Yours to change.** Panes, themes and config are plain files. Drop in a user pane to add or replace a built-in.

## Screenshots

| Agent chat + review             | Splits and floats                 |
| ------------------------------- | --------------------------------- |
| ![agent](docs/assets/agent.png) | ![layout](docs/assets/layout.png) |

| 14 palettes, 2 styles             | Mobile view                       |
| --------------------------------- | --------------------------------- |
| ![themes](docs/assets/themes.png) | ![mobile](docs/assets/mobile.png) |

## Built-in panes

| Pane        | What it does                                               |
| ----------- | ---------------------------------------------------------- |
| `acp`       | Agent chat: sessions, forks, model/effort pickers, history |
| `agents`    | State of agents running in your terminals                  |
| `terminal`  | Terminals on local or SSH hosts                            |
| `editor`    | Code editor                                                |
| `explorer`  | File tree                                                  |
| `git`       | Status, diffs, review                                      |
| `web`       | Embedded web view                                          |
| `media`     | Images and other media                                     |
| `navigator` | Back/forward history across panes                          |

## Try it in one command

No install. Pick your runner; it prints a URL to open.

```sh
npx pane-ade@beta         # npm
bun x pane-ade@beta       # bun
pnpm dlx pane-ade@beta    # pnpm
yarn dlx pane-ade@beta    # yarn
```

Or let your agent try it in a throwaway setup. Paste this prompt:

```text
Run pane-ade once in a throwaway setup. Pick the first installed runner, in this order: npx (npm), bun x (bun), pnpm dlx, yarn dlx. Check it exists first: `command -v <tool>` on macOS/Linux, `Get-Command <tool>` in PowerShell, or `where.exe <tool>` in cmd.

Create a fresh temp folder and work only inside it:
- macOS/Linux: `mktemp -d`
- Windows PowerShell: `New-Item -ItemType Directory -Path (Join-Path $env:TEMP ("pane-ade-" + [guid]::NewGuid()))`

Inside it, create a `project` folder: `<folder>/project`. It becomes the workspace. Done when `<folder>/project` exists.

From `<folder>/project`, install the pane-ade skill into that project for your own agent (`claude-code`, `codex`, …), with the home folder set to `<folder>` for this one command:
- macOS/Linux: `HOME="<folder>" <runner> skills add Wanbicoi/pane-ade --skill pane-ade -p -y --copy -a <agent>`
- Windows PowerShell: `$env:USERPROFILE="<folder>"; <runner> skills add Wanbicoi/pane-ade --skill pane-ade -p -y --copy -a <agent>`, then restore `$env:USERPROFILE`.

Done when `<folder>/project` holds the skill's `SKILL.md` (for claude-code: `.claude/skills/pane-ade/SKILL.md`).

Go back to `<folder>` and start the app there in the background with the runner, so its first workspace is that folder. Put the home folder and database in that folder (quote them if they contain spaces). Setting the home folder makes the first run write the starter config there. Set it for this one process only. `<port>` starts at 4790, so a pane-ade already running on 4780 is left alone. When the log says `EADDRINUSE`, try the next port. Done when the log says `listening on`:
- macOS/Linux: `HOME="<folder>" <runner> pane-ade@beta --port <port> --db "<folder>/pane-ade.db"`
- Windows PowerShell: `$env:USERPROFILE="<folder>"; <runner> pane-ade@beta --port <port> --db "<folder>\pane-ade.db"`, then restore `$env:USERPROFILE` to its old value.

When it prints its URL, create a workspace on the project folder with `pane-ade ctl` through the same runner, then switch to it:
1. `<runner> pane-ade@beta ctl --url <URL> call --field id workspace.create '{"path":"<folder>/project"}'`. Done when it prints the new workspace id.
2. `<runner> pane-ade@beta ctl --url <URL> call workspace.activate '{"workspaceId":"<id>"}'`. Done when it returns without error.

On Windows:
- Write the path in the JSON with `/` or `\\`.
- In Windows PowerShell 5.1, escape each inner quote as `\"`.

Do not touch the real config (~/.config/pane-ade, %USERPROFILE%\.config\pane-ade) or the real database. Tell me the URL, the folder path, the skill's path and the workspace id. Keep the app running until I say stop, then stop it.
```

## Install

```sh
npm install -g pane-ade@beta   # or: bun add -g pane-ade@beta
pane-ade
```

From source (needs git and Bun 1.4.4):

```sh
git clone https://github.com/Wanbicoi/pane-ade.git && cd pane-ade
bun install && bun run build
bun run pane-ade
```

Release binaries for Linux, macOS and Windows are on the GitHub releases page. Background service, setup and uninstall: [docs/install.md](./docs/install.md).

## Let your agent drive it

pane-ade ships a `pane-ade` agent skill: your coding agent can open panes, read state, scaffold a user pane and troubleshoot the app through `pane-ade ctl`.

```sh
npx skills add Wanbicoi/pane-ade --skill pane-ade
```

Or try it once without installing: this prints a ready-to-paste prompt that loads the skill.

```sh
npx skills use Wanbicoi/pane-ade@pane-ade
```

## Make it yours

![Three user panes: todo, agent kanban, inbox](docs/assets/userpane.png)

A pane is a package you drop into `user-panes/`. `pane-ade new todo` scaffolds one; `--slot explorer` replaces a built-in. The three above are the [`todo`](./docs/examples/user-panes/todo), [`agent-kanban`](./docs/examples/user-panes/agent-kanban) and [`inbox`](./docs/examples/user-panes/inbox) examples.

A theme is one CSS file. 28 ship (14 palettes in two styles, `minimal` and `tui`); switching is one line of config:

```json
{ "name": "rose-pine", "css": "built-in:tui/rose-pine", "scheme": "dark" }
```

Config lives in `~/.config/pane-ade/`; a workspace can add its own `pane-ade.json`. See [`pane-ade.example.json`](./docs/examples/pane-ade.example.json).

```sh
# add a todo pane
cp -r docs/examples/user-panes/todo ~/.config/pane-ade/user-panes/
```

| Example                                                   | Shows                                        |
| --------------------------------------------------------- | -------------------------------------------- |
| [`todo`](./docs/examples/user-panes/todo)                 | A new pane type with its own storage         |
| [`agent-kanban`](./docs/examples/user-panes/agent-kanban) | A board of your running agents               |
| [`jira`](./docs/examples/user-panes/jira)                 | A Jira Cloud viewer                          |
| [`file-tree`](./docs/examples/user-panes/file-tree)       | A full replacement for the built-in explorer |
| [`minimal`, `tui`](./docs/examples/themes)                | Themes                                       |

Guides: [loader](./docs/loader.md), [marketplace](./docs/marketplace.md).

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Report vulnerabilities per [SECURITY.md](./SECURITY.md).

## License

[Apache-2.0](./LICENSE)
