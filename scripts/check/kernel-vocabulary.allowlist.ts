export interface KernelVocabularyException {
  file: string;
  value: string;
  reason: string;
  max?: number;
}

export const ALLOWED_ENDPOINTS: readonly KernelVocabularyException[] = [
  {
    file: "packages/apps/client/src/custom-css.ts",
    value: "/api/custom-css",
    reason: "kernel custom CSS stylesheet, served by the HTTP data plane",
  },
  {
    file: "packages/apps/client/src/panes.ts",
    value: "/api/user-panes",
    reason: "kernel pane loader listing: the shell asks which user panes to import",
  },
  {
    file: "packages/kernel/ui/src/panes.ts",
    value: "/api/user-panes/",
    reason: "kernel pane loader: callPane and reportPaneError address any user pane",
    max: 4,
  },
  {
    file: "packages/kernel/ui/src/api.ts",
    value: "/api/file",
    reason:
      "kernel file route: the shared Markdown renderer loads an image beside the markdown file through it",
    max: 2,
  },
  {
    file: "packages/kernel/ui/src/markdown/paths.ts",
    value: "/api/",
    reason:
      "kernel file route: an image source that already is a server URL passes through the shared Markdown renderer",
    max: 2,
  },
  {
    file: "packages/kernel/loader/src/host-modules.ts",
    value: "/api/user-panes/_host/",
    reason: "kernel pane loader: where host-module stubs are served",
  },
  {
    file: "packages/kernel/loader/src/routes.ts",
    value: "/api/user-panes/",
    reason: "kernel pane loader: builds each pane's client bundle URL",
  },
];

export const ALLOWED_LITERALS: readonly KernelVocabularyException[] = [
  {
    file: "packages/apps/server/src/doctor-facts.ts",
    value: "git",
    reason:
      "the executable that stamps the server's own checkout (describe, short sha) for the doctor; not a workspace's repository, so the git pane's service does not apply",
  },
  {
    file: "packages/kernel/core/src/dock.ts",
    value: "panes",
    reason:
      "the `panes` key of a layout.dock side, which a seed validation issue points at, not the panes package",
    max: 2,
  },
  {
    file: "packages/apps/server/src/services/database.ts",
    value: "panes",
    reason:
      "the folder beside the database where built-in pane processes keep their files, not a pane type",
  },
  {
    file: "packages/apps/cli/bin/panes.ts",
    value: "panes",
    reason: "the repository's packages/panes folder, where built-in pane sources live",
  },
  {
    file: "packages/kernel/loader/src/config-folder.ts",
    value: "git",
    reason: "the git executable that makes the config folder a repository, not the git pane",
  },
  {
    file: "packages/kernel/loader/src/market/git.ts",
    value: "git",
    reason: "the git executable that clones marketplace indexes and panes, not the git pane",
    max: 1,
  },
];

export const ALLOWED_CONFIG_ACCESS: readonly KernelVocabularyException[] = [];

/**
 * Pane words (a pane id, a pane type, or the singular of one) that a kernel or app
 * file may name in an identifier, a comment or a template text. `value` is the
 * lower-case word; `max` counts every occurrence in the file.
 */
export const ALLOWED_WORDS: readonly KernelVocabularyException[] = [
  {
    file: "packages/kernel/core/src/local-host.ts",
    value: "terminal",
    reason:
      "Bun's own spawn option and property for a pseudo-terminal (a PTY a host gives a process), not the terminal pane",
    max: 2,
  },
  {
    file: "packages/apps/cli/bin/ctl.ts",
    value: "agent",
    reason: "the external coding agent that edits the config folder, not the agents pane",
    max: 3,
  },
  {
    file: "packages/apps/cli/bin/panes.ts",
    value: "agent",
    reason: "the external coding agent that edits the config folder, not the agents pane",
    max: 3,
  },
  {
    file: "packages/apps/cli/bin/panes.ts",
    value: "agents",
    reason: "agent guide for the external coding agent, not the agents pane",
  },
  {
    file: "packages/apps/cli/bin/panes.ts",
    value: "git",
    reason:
      "the git executable and repositories (config folder, marketplace, worktrees), not the git pane",
    max: 2,
  },
  {
    file: "packages/apps/cli/bin/market.ts",
    value: "agent",
    reason: "the external coding agent that edits the config folder, not the agents pane",
  },
  {
    file: "packages/apps/cli/bin/market.ts",
    value: "git",
    reason:
      "the git executable and repositories (config folder, marketplace, worktrees), not the git pane",
  },
  {
    file: "packages/apps/server/src/pane-report.ts",
    value: "agent",
    reason: "the external coding agent that edits the config folder, not the agents pane",
  },
  {
    file: "packages/kernel/config/src/watch-file.ts",
    value: "editor",
    reason: "the user's own text editor (a generic editor save, type checker), not the editor pane",
  },
  {
    file: "packages/kernel/loader/src/config-folder.ts",
    value: "agent",
    reason: "the external coding agent that edits the config folder, not the agents pane",
    max: 5,
  },
  {
    file: "packages/kernel/loader/src/config-folder.ts",
    value: "agents",
    reason: "agent guide for the external coding agent, not the agents pane",
  },
  {
    file: "packages/kernel/loader/src/config-folder.ts",
    value: "git",
    reason:
      "the git executable and repositories (config folder, marketplace, worktrees), not the git pane",
    max: 7,
  },
  {
    file: "packages/kernel/loader/src/links.ts",
    value: "editor",
    reason: "the user's own text editor (a generic editor save, type checker), not the editor pane",
  },
  {
    file: "packages/kernel/loader/src/market/git.ts",
    value: "git",
    reason:
      "the git executable and repositories (config folder, marketplace, worktrees), not the git pane",
    max: 4,
  },
  {
    file: "packages/kernel/loader/src/market/git.ts",
    value: "terminal",
    reason:
      "the pseudo-terminal process capability and the TERM environment, not the terminal pane",
  },
  {
    file: "packages/kernel/loader/src/market/index.ts",
    value: "git",
    reason:
      "the git executable and repositories (config folder, marketplace, worktrees), not the git pane",
    max: 2,
  },
  {
    file: "packages/kernel/loader/src/scaffold.ts",
    value: "agent",
    reason: "the external coding agent that edits the config folder, not the agents pane",
  },
  {
    file: "packages/kernel/ui/src/panes.ts",
    value: "agent",
    reason: "the external coding agent that edits the config folder, not the agents pane",
    max: 2,
  },
  {
    file: "packages/kernel/workspace/src/migrations/0002_workspace_parent.ts",
    value: "git",
    reason:
      "the git executable and repositories (config folder, marketplace, worktrees), not the git pane",
  },
  {
    file: "packages/sdk/src/server/command.ts",
    value: "git",
    reason:
      "the git executable and repositories (config folder, marketplace, worktrees), not the git pane",
    max: 2,
  },
  {
    file: "packages/sdk/src/server/command.ts",
    value: "terminal",
    reason:
      "the pseudo-terminal process capability and the TERM environment, not the terminal pane",
    max: 2,
  },
];
