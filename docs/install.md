# Install and set up pane-ade

For a person or an agent installing pane-ade on a machine. The agent skill `pane-ade` (in `.agents/skills/pane-ade/`) covers using it, not installing it.

## Status

pane-ade is not published to npm yet. Two paths work today:

- **From source** (below): needs git and Bun 1.4.4.
- **Release binary**: the GitHub release page attaches `pane-ade-<os>-<arch>` for Linux, macOS and Windows once a release tag is pushed (`.github/workflows/release.yml`). The workflow is not yet verified in GitHub Actions.

The target, once the CLI package can be published, is a global install: `bun add -g pane-ade` or `npm install -g pane-ade`. It is not available yet: `@pane-ade/cli` and the root package are `private`, and the CLI depends on workspace packages.

## Install from source

1. Run `bun --version`. Done when it prints 1.4.4, the `packageManager` in the repo's `package.json`.
2. Run `git clone https://github.com/Wanbicoi/pane-ade.git && cd pane-ade`. Done when `package.json` is there.
3. Run `bun install && bun run build`. Done when both exit 0.
4. Run `bun run pane-ade`. Done when it prints `open <url>` and `curl -s <url>` answers.

## Set up

1. Start with the defaults. The config file `~/.config/pane-ade/config.json` is optional. The commented example is `docs/examples/pane-ade.example.json`.
2. Optional: a workspace may add `pane-ade.json` and `pane-ade.local.json` in its root, merged over the global config.
3. Optional, background service: run `pane-ade daemon enable`. Done when `pane-ade daemon status` reports it running. Linux needs `sudo loginctl enable-linger $USER` once to start before login.
4. Verify: run `pane-ade ctl call doctor.report`. Done when no pane lists a load error.
5. Keep the config folder under git: `pane-ade new <id>` makes it a repository.

## Uninstall

- Stop the service with `pane-ade daemon disable`.
- Remove the binary or the source checkout. Data stays in `~/.local/state/pane-ade/` and the config folder until you delete them.
