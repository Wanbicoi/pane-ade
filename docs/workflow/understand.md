# Understand

Do the points in order; each ends on its own criterion.

- Read `docs/glossary.md`, `docs/placement.md` and `docs/architecture.md`. Done when you can use their terms for the request.
- For pane UI, also read `docs/rules/react.md` (RC-43, RC-44) and the exports of `packages/kernel/ui/src/ui/`. Done when you can name the primitive each control reuses.
- Read `docs/gen/behavior-tree/README.md` and the tree file of every pane or root the request touches. Done when you can name the pane roots the request extends or changes.
- Locate units with `bun scripts/cdoc/cli.ts list` and `tree <unit>`. Done when you can name the units the request extends or changes and the glossary terms it introduces.
- Find the _seam_: the product intent behind the request (who is stuck, on what) and the kernel or SDK mechanism that serves it today. Done when you can state the intent and the seam, with the call sites that show it.
- Grep for _siblings_: logic that two or more features carry for the same job marks a missing or misplaced seam. Done when every sibling is listed or none is found.

When every point is done, open [reproduce](./reproduce.md) for a bug, else [consult](./consult.md).
