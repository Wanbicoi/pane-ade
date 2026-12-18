<h1 align="center">pane-ade</h1>
<!-- TODO: logo (app icon from packages/apps/client) -->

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

<!-- TODO: demo video. Render with Hyperframes (docs/plans/readme-demo-video.md), then paste the GitHub asset URL on its own line, or use the GIF below. -->
<p align="center">
  <img src="docs/assets/demo.gif" alt="pane-ade demo" width="800">
</p>

> **Status: beta.** Not on npm yet. See [Quick start](#quick-start).

## Why pane-ade

- **Agents next to your work.** Chat with Claude or Codex (or any [ACP](https://agentclientprotocol.com) agent) beside your terminal, editor and diffs, not in a separate app.
- **Everything is a pane.** Tabs, splits, floating windows, a dock and workspaces, all one layout model.
- **Any machine.** Run a workspace on a remote host over SSH with the same UI.
- **Any screen.** A mobile view shows one pane at a time on a phone.
- **Yours to change.** Panes, themes and config are plain files. Drop in a user pane to add or replace a built-in.

## Screenshots

<!-- TODO: capture with the `ui` skill, light + dark, wide + narrow -->

| Agent chat + review | Splits and floats |
| --- | --- |
| ![agent](docs/assets/agent.png) | ![layout](docs/assets/layout.png) |

| Themes | Mobile view |
| --- | --- |
| ![themes](docs/assets/themes.png) | ![mobile](docs/assets/mobile.png) |

## Built-in panes

| Pane | What it does |
| --- | --- |
| `acp` | Agent chat: sessions, forks, model/effort pickers, history |
| `agents` | State of agents running in your terminals |
| `terminal` | Terminals on local or SSH hosts |
| `editor` | Code editor |
| `explorer` | File tree |
| `git` | Status, diffs, review |
| `web` | Embedded web view |
| `media` | Images and other media |
| `navigator` | Back/forward history across panes |

## Quick start

Target install, once `0.1.0-beta.1` is published:

```sh
npm install -g pane-ade@beta
pane-ade
```

From source (needs git and Bun 1.4.4):

```sh
git clone https://github.com/Wanbicoi/pane-ade.git && cd pane-ade
bun install && bun run build
bun run pane-ade   # prints the URL to open
```

Release binaries for Linux, macOS and Windows come from the GitHub releases page once a tag is pushed. Full steps, the background service and uninstall: [docs/install.md](./docs/install.md).

## Make it yours

Config lives in `~/.config/pane-ade/`; a workspace can add its own `pane-ade.json`. See [`pane-ade.example.json`](./docs/examples/pane-ade.example.json).

```sh
# add a todo pane
cp -r docs/examples/user-panes/todo ~/.config/pane-ade/user-panes/
```

| Example | Shows |
| --- | --- |
| [`todo`](./docs/examples/user-panes/todo) | A new pane type with its own storage |
| [`agent-kanban`](./docs/examples/user-panes/agent-kanban) | A board of your running agents |
| [`jira`](./docs/examples/user-panes/jira) | A Jira Cloud viewer |
| [`file-tree`](./docs/examples/user-panes/file-tree) | A full replacement for the built-in explorer |
| [`minimal`, `tui`](./docs/examples/themes) | Themes |

Guides: [loader](./docs/loader.md), [marketplace](./docs/marketplace.md).

## How it works

A small kernel owns mechanisms and contracts. Every capability is a **pane package** with a `shared`, `server` and `client` port, wired at one composition root.

<!-- TODO: replace with a rendered diagram -->

```text
browser client ──wire protocol──▶ server ──▶ pane packages (shared · server · client)
                                                │
                                                └── SDK contract ──▶ kernel
```

Read [architecture](./docs/architecture.md) and the [glossary](./docs/glossary.md).

## Docs

| Topic | Link |
| --- | --- |
| Install and set up | [docs/install.md](./docs/install.md) |
| Architecture | [docs/architecture.md](./docs/architecture.md) |
| Write a pane | [docs/architecture/sdk-and-panes.md](./docs/architecture/sdk-and-panes.md) |
| Load a user pane | [docs/loader.md](./docs/loader.md) |
| Theme hooks | [docs/css-hooks/README.md](./docs/css-hooks/README.md) |
| Backlog | [docs/TODO.md](./docs/TODO.md) |

## Contributing

See [CONTRIBUTING.md](./CONTRIBUTING.md). Report vulnerabilities per [SECURITY.md](./SECURITY.md).

## License

[Apache-2.0](./LICENSE)
