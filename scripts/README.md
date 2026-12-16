# scripts

Repo tooling. Run through `package.json` scripts (`bun run <name>`) where one exists; the gate steps are commands listed in `verify/verify.ts`, and `bun run verify --only <step>` runs one. One folder per purpose.

| Folder          | Purpose                                                                                                 | Scripts                                                                                                                                                          |
| --------------- | ------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check/`        | Architecture and rule gates that fail the build                                                         | gate steps `layers`, `core-browser`, `services`, `requires`, `kernel-vocabulary`, `react-rules`, `raw-controls`, `casts`, `theme-slots`, `deprecated` (`--full`) |
| `gen/`          | Generators; most also have a `--check` mode the gate runs                                               | `fix` (runs `all.ts`: every generator, then the formatter); `db.ts` is the db schema generator                                                                   |
| `cdoc/`         | `@unit` / `@call` scanner behind the `docs` gate step and the behavior tree                             | gate step `docs`                                                                                                                                                 |
| `dev/`          | Running the app locally                                                                                 | `dev`, `db:migrate`                                                                                                                                              |
| `release/`      | Cut a release: bump the version, write `CHANGELOG.md`, commit and tag                                   | `release`                                                                                                                                                        |
| `verify/`       | The gate itself; runs queue machine-wide (`lib/queue.ts`) and a passed tree is cached (`pass-cache.ts`) | `verify`, `verify:commit`, `verify:full`                                                                                                                         |
| `orchestrator/` | Chat panes of the orchestrator agent                                                                    | `chats.ts slots`, `chats.ts spawn <taskId>`                                                                                                                      |
| `live/`         | Boot real processes and drive them; `shots:themes` drives a browser                                     | `smoke:server`, `bench:terminal`, `shots:themes`                                                                                                                 |
| `lib/`          | Helpers shared by the scripts above (no entry points)                                                   | —                                                                                                                                                                |

`bun run release <patch|minor|major|x.y.z> [--dry-run]` takes the conventional commits since the previous `v*` tag, prepends them to `CHANGELOG.md`, bumps the root `package.json` (the one place the version lives), commits `chore(release): vX` and tags `vX`. It pushes nothing and refuses a dirty tree.

A change a user must act on gets `!` after its type and a `BREAKING CHANGE: <what to do>` footer, for example `BREAKING CHANGE: rename ui.theme to ui.themes in config.json`. The entry lists it under Breaking changes with that step as `Migrate:`. The release workflow publishes the entry as the GitHub release notes (`release/notes.ts`), the binary carries `CHANGELOG.md` for the doctor, and every run of an upgraded version names the version before it in `server.info` (`upgradedFrom`) and the doctor, which lists every release since; each browser shows a toast once per upgrade. The release workflow fails before publishing when `CHANGELOG.md` has no entry for the tag.

`bun run fix` runs every generator and then the formatter (`gen/all.ts`); `prepare` runs it with `--untracked`, so installs only write gitignored output. `tsconfig.json` covers every folder here.

## casts

The `casts` step enforces TS-04 and TS-30 mechanically. A new `as` conversion (except
`as const`), an angle-bracket assertion, or a caught-error annotation other than
`unknown` fails. Test files, `test-support.*`, and `.d.ts` declarations are ignored:
they mock boundaries and assert on shapes, not production code.

There is no baseline: any violation fails the gate.

The only escape is a comment adjacent to the cast (directly above, or trailing on the
same line) that states why and when it can go:

```ts
// rules: TS-04 exception — vendor typings are wrong; remove when @vendor/lib ships
// the fixed .d.ts (tracked in #1234).
const raw = payload as VendorPayload;
```

Use `rules: TS-30 exception` for a caught-error annotation. A comment without both a
reason and a `remove when` exit condition is a malformed exception and does not pass.

## cdoc

`scripts/cdoc` reads one-line annotations from comments. Only the paths listed in `cdoc.json` are scanned; a unit's id must start with its path's `prefix`.

```ts
// @unit core.parse-port Validate a port override #config
// Plain comment lines after the annotation are prose and are not parsed.
export function parsePort(value: unknown): number { ... }

  // @call core.parse-port Validate env port
  const port = parsePort(env.PANE_ADE_PORT);
```

- `@unit <name> <description> [#tag ...]` sits directly above the function, method or statement it names (no blank line between). `<name>` is lower-case, dotted, e.g. `core.parse-port`. Trailing `#tag` words are tags.
- `@call <unit-name> [description]` sits above the call and belongs to the innermost enclosing `@unit`. Without a description the tree uses the target's description.
- `bun scripts/cdoc/cli.ts check|list [--tag t]|coverage [--prefix p|--list]|tree <unit> [--depth n]`. `coverage` lists exported functions and public methods with no `@unit` (a heuristic: it cannot see router procedures, event handlers or manifest entries).
- `bun run fix` writes `docs/gen/behavior-tree/` (one markdown file per root plus a `README.md` index; each line ends with `(./path:line)`) and `docs/gen/behavior-tree.html`. The HTML page has no depth limit, every node collapses, and a unit already shown under a root links back to its first place.
- `check` fails on a bad name, a wrong prefix, a duplicate unit, an unattached `@unit`, a `@call` outside a unit, or a `@call` to an unknown unit.
