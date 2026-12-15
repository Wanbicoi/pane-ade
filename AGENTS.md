# pane-ade

## Guardrails

- **PJ-18 Worktree:** every file change (docs, code, config or skills) happens in a worktree, never on `main`.
- **PJ-15 TODO comments:** keep every TODO comment; each marks code a human has not handled or reviewed. Remove one only when the user has approved it, and say so in the report.
- **PJ-20 Clean new code:** a change adds only `TODO` tags; refactor until the code needs no `HACK`, `NOTE`, `XXX` or `FIXME`, breaking changes included (PJ-17). Existing tagged comments stay until their cause is fixed (`docs/rules/comments.md`, CM-13).
- **PJ-17 No users yet:** breaking changes to config shape, manifests and contracts are fine. Update `docs/examples/pane-ade.example.json` instead of keeping compatibility layers or migration messages, and give every new config key a `.meta({ description })`.
- **PJ-16 File references:** write plain text `file-name.ts (path:line)`, where path starts with `./` (repo root) or `/` (absolute), e.g. `providers.ts (./packages/panes/search/src/client/providers.ts:36)`.

## Docs

Read the row whose trigger matches, and open a deeper file only when its own trigger applies.

| Group                  | Read                                             | When                                                                      |
| ---------------------- | ------------------------------------------------ | ------------------------------------------------------------------------- |
| Product & architecture | `docs/glossary.md`                               | a term in the request or the code is unclear                              |
|                        | `docs/placement.md`                              | you decide where code goes (kernel versus pane package)                   |
|                        | `docs/architecture.md`                           | you need the layers; its table sends you to one part                      |
|                        | `docs/architecture/sdk-and-panes.md`             | you write or change a pane package                                        |
|                        | `docs/architecture/services.md`                  | a pane runs a child process, calls a service or changes its contract      |
|                        | `docs/architecture/transport-and-client.md`      | you wire panes into an app, change the wire or touch client state         |
|                        | `docs/architecture/layout.md`                    | you change stacks, the dock, tabs or the bar                              |
|                        | `docs/architecture/extension-and-state.md`       | you add an extension point, decide who owns state or hit a boundary check |
|                        | `docs/loader.md`                                 | you author or load a user pane                                            |
|                        | `docs/marketplace.md`                            | you touch installing or publishing panes                                  |
| Code                   | `docs/rules/README.md`                           | you write or review TypeScript or TSX                                     |
|                        | `docs/errors.md`                                 | you report, toast or log an error                                         |
|                        | `docs/tooling.md`                                | you set up a worktree, run the dev server, `verify` or `fix`              |
|                        | `scripts/README.md` (cdoc), rules GN-52 to GN-54 | you add or change `@unit`/`@call` annotations                             |
| UI & theming           | `docs/css-hooks/README.md`                       | you style a pane through theme hooks or fix a theme colour                |
| Generated              | `docs/gen/behavior-tree/README.md`               | you need current behavior                                                 |
|                        | `docs/gen/config.md`                             | you add or read a config key                                              |
|                        | `docs/gen/css-hooks/`                            | you need the list of theme hooks                                          |
| User help              | `docs/agents/customize-pane-ade/`                | you help a user customize their own pane-ade                              |
|                        | `docs/examples/`                                 | you need a config, theme or user-pane example                             |
| History & backlog      | `docs/plans/`                                    | you need why a past decision was made; plans are not current behavior     |
|                        | `docs/TODO.md`                                   | you pick up unfinished work                                               |
