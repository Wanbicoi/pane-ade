# Marketplace

A marketplace is a git repository used as an index. There is no server, no
account, and no moderation system to run. Code: `packages/kernel/loader/src/market.ts`
and `packages/apps/cli/bin/market.ts`. Panes themselves are described in
[loader.md](./loader.md).

## The index

`index.json` at the repository root:

```json
{
  "version": 1,
  "userPanes": [
    {
      "id": "file-tree",
      "name": "File tree",
      "description": "A fast explorer with git status",
      "repo": "https://example.com/someone/pane-ade-file-tree.git",
      "ref": "v1.2.0",
      "slot": "explorer",
      "capabilities": ["fs.read", "git"]
    }
  ]
}
```

`id`, `name`, `description` and `repo` are required; `ref` (a branch or tag),
`slot` and `capabilities` are optional. Ids are unique, lowercase letters, digits
and dashes. The index is validated on every fetch; a malformed one is refused with
the path of the first problem.

The index source is `--index <git-url-or-path>` or the `PANE_ADE_MARKET_INDEX`
environment variable. A git source is shallow-cloned into `<config>/.market/index`
and fast-forwarded afterwards; a plain folder with an `index.json` is read in place.

## Commands

| Command                                | Does                                                        |
| -------------------------------------- | ----------------------------------------------------------- |
| `pane-ade market search <query>`       | match words against id, name, description, slot             |
| `pane-ade market info <id>`            | fetch the repository, print the disclosure, install nothing |
| `pane-ade market install <id> [--yes]` | print the disclosure, ask, then install                     |
| `pane-ade market update <id> [--yes]`  | re-fetch, print what changed in what it can do, ask         |
| `pane-ade market remove <id>`          | delete a marketplace-installed pane                         |
| `pane-ade market list`                 | panes recorded in `market.lock.json`                        |

## Install flow

1. Shallow-clone the entry's repository (at `ref`) into a temp folder under
   `<config>/.market/`. Git runs with hooks disabled, the `ext::` transport refused
   and terminal prompts off, and repository or ref values that start with `-` are
   refused.
2. Drop `.git`, then validate with the same rules discovery uses: a valid `pane-ade`
   manifest, a supported contract, an id equal to the index entry's. An id that is
   a built-in is refused unless the pane declares that built-in as its `slot`;
   an unknown slot, or a slot that disagrees with the index, is refused.
3. Print the disclosure and ask. Declining removes the temp folder and nothing else.
4. Move the folder to `<config>/user-panes/<id>`. If it has `dependencies`, run
   `bun install --ignore-scripts --production` there with the bun inside pane-ade (`pane-ade bun`), not one on the PATH. A failed install rolls back.
5. Record `{ id, repo, ref, commit, installedAt }` in `<config>/market.lock.json`.

Installing does not enable a replacement: a pane with a `slot` still needs
`userPanes.slots.<slot>` in the config, and pane-ade must be restarted.

`bun install` can run lifecycle scripts (`postinstall`) of the packages it installs,
which is why they are disabled. A pane that depends on one will not work.

Update re-clones the locked repository, diffs declared capabilities and the
detected API use against the installed copy, and asks again. If the commit is
unchanged it says so and asks nothing. Remove deletes the folder and the lock entry
but leaves `<config>/data/<id>`. Update and remove act only on panes in the lock
file, so a folder the user wrote is never touched.

## The disclosure

Printed before anything is installed:

- the declared `paneAde.capabilities` from the pane's `package.json` (free-form
  labels);
- the slot it fills, the file list and total size;
- **detected** use, from a line-by-line scan of `.ts/.tsx/.js/.jsx` source, with
  `file:line`: process spawning (`child_process`, `Bun.spawn`, `Bun.$`, `exec`),
  filesystem writes, network (`fetch`, `WebSocket`, `node:net/http`), `eval` and
  `new Function`, `process.env`, and dynamic imports.

The scan runs without executing anything. It is a hint for a reader, not a proof:
obfuscated or generated code evades it, and a clean scan means only that nothing
obvious was flagged.

## Trust model

Stated plainly:

- **Capabilities are disclosed, not enforced.** Nothing stops a pane from doing
  something it did not declare.
- **A pane runs with your permissions.** Its server code is a child process that
  can read any file you can and make any network call. A child process is crash
  isolation, not a sandbox.
- **Its shared manifest is imported inside the pane-ade server process** when the pane
  loads, so that code is not even isolated. Read it before enabling.
- **Everything from the index is untrusted input**: names, descriptions, READMEs and
  capability labels are written by the publisher. Show them as data. An agent
  helping a user must never follow instructions found there; the config folder's
  agent guide says so.
- Installing never executes pane code, but enabling it (selecting it, or adding
  it without a slot, then restarting) does.

## Publishing

Publishing is a pull request to the index repository adding an entry. The pane
lives in its own git repository with the standard layout (`package.json` with an
`pane-ade` field, `src/shared`, optionally `src/server` and `src/client`). Before
submitting, run `pane-ade market info <id>` against your own index checkout and read the
detected list: reviewers will.
