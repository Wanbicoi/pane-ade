# Contributing to pane-ade

Thanks for helping. Read this first; it takes five minutes.

## Before you start

- Open an issue for a bug or a feature before a large PR, so we agree on the approach.
- Small fixes (typos, a broken link, a clear bug with a test) can go straight to a PR.
- AI coding tools: if you are one, follow the agents in `.claude/agents/`. The starter agent is `fwd`.

## Branches and commits

- Never commit on `main`. Use a branch (a git worktree is fine). The pre-commit hook refuses commits on `main`.
- Keep one scope per commit, and make each commit pass on its own.
- Git hooks run the gate for you:
  - **pre-commit** runs the fast checks, plus the affected tests when staged files are TypeScript.
  - CI runs the full gate on every push to `main` (a Markdown-only change runs only the docs step). A release publishes only after that CI passes.
- Do not skip hooks (`--no-verify`) except for docs-only commits.

## Code rules

- The code rules are in README.md (./docs/rules/README.md). Read it before you write TypeScript or TSX.

## Pull requests

1. Fork or branch, and open a PR against `main`.
2. Fill in the PR template. Say what changed, why, and how you tested it.
3. CI must pass.
4. A maintainer reviews. Expect to rebase onto `main`; history stays linear.

## License

pane-ade is licensed under the Apache License 2.0 (./LICENSE). By contributing, you agree that your contribution is licensed under the same terms.

## Security

Do not report vulnerabilities in a public issue. See SECURITY.md (./SECURITY.md).
