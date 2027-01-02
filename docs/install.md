# Install and set up pane-ade

For a person or an agent installing pane-ade on a machine. The agent skill `pane-ade` (in `.agents/skills/pane-ade/`) covers using it, not installing it.

## Status

pane-ade is on npm as a beta: `0.1.0-beta.2` carries the `beta` dist-tag (checked 2026-12-18). Three paths:

- **Global install**: `npm install -g pane-ade@beta` or `bun add -g pane-ade@beta`. To run once without installing, use `npx pane-ade@beta`, `bunx pane-ade@beta` or `pnpm dlx pane-ade@beta`. Use the `@beta` tag: the bare `pane-ade` name is `latest`, which a stable version will take over. The `pane-ade` package is a launcher; npm picks the `@wanbicoi/cli-<os>-<arch>` package that holds the binary, so no Bun is needed: the binary carries its own and runs it as `pane-ade bun` (a user pane's packages install with `pane-ade bun add <pkg>`). The launcher itself needs a runtime to start: node with `npm install -g`; with `bun add -g`, bun on Windows (the `pane-ade.exe` bun puts on the PATH runs through bun) and node on Linux and macOS (the launcher's `#!/usr/bin/env node`). The layout is built by `scripts/release/npm-packages.ts` and was tested locally from packed tarballs. Publishing is in `.github/workflows/release.yml` on a version tag, and needs an `NPM_TOKEN` secret and the `@wanbicoi` npm user scope (your account).
- **Release binary**: the GitHub release page attaches `pane-ade-<os>-<arch>` for Linux, macOS and Windows once a tag is pushed. It needs nothing else installed: no node, no bun. Not yet verified in GitHub Actions.
- **From source** (below): needs git and Bun 1.4.4.

## Install from source

1. Run `bun --version`. Done when it prints 1.4.4, the `packageManager` in the repo's `package.json`.
2. Run `git clone https://github.com/Wanbicoi/pane-ade.git && cd pane-ade`. Done when `package.json` is there.
3. Run `bun install && bun run build`. Done when both exit 0.
4. Run `bun run pane-ade`. Done when it prints `open <url>` and `curl -s <url>` answers.

## Set up

1. The first run writes `~/.config/pane-ade/config.json` from the example config, so the app is styled with no setup. Edit it to change themes. The example is `docs/examples/pane-ade.example.json`.
2. Optional: a workspace may add `pane-ade.json` and `pane-ade.local.json` in its root, merged over the global config.
3. Optional, background service: run `pane-ade daemon enable`. Done when `pane-ade daemon status` reports it running. Linux needs `sudo loginctl enable-linger $USER` once to start before login.
4. Verify: run `pane-ade ctl call doctor.report`. Done when no pane lists a load error.
5. Keep the config folder under git: `pane-ade new <id>` makes it a repository.

## Remote access

By default the server listens on loopback only, so nothing outside the machine can reach it. To use pane-ade from another device:

1. Open the desktop app's tray menu and turn on **Remote access**. The app writes `host` as `0.0.0.0` and creates an `accessToken` in the config file. Other keys are left as they are.
2. Choose **Restart server**. The window reloads; the change applies only after a restart.
3. From the other device, open `http://<this machine's address>:4780/?token=<accessToken>` once. The browser keeps the token in a cookie, so later visits need only the address.

Anyone who has the token can open the terminals and run `pane-ade ctl`, so keep it private. Turning **Remote access** off sets `host` back to `127.0.0.1` and keeps the token; a restart applies it. A server that listens beyond loopback without a token logs a warning.

## Uninstall

- Stop the service with `pane-ade daemon disable`.
- Remove the binary or the source checkout. Data stays in `~/.local/state/pane-ade/` and the config folder until you delete them.
