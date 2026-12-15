# Engineering rules

The rules in this folder are the baseline standard for all code in this repository.
They are **stack-level standards**, not descriptions of the current codebase: they say
how code should be written, not how it happens to be written today.

| File                          | Scope                                                   |
| ----------------------------- | ------------------------------------------------------- |
| [product](./product.md)       | Intent → pane → domain → architecture → code; causes    |
| [general](./general.md)       | Language-agnostic principles: SOLID, OOP, errors, tests |
| [typescript](./typescript.md) | Type system, modules, async, and type-level design      |
| [react](./react.md)           | Components, hooks, state, effects, and accessibility    |
| [agents](./agents.md)         | Writing skills, `AGENTS.md`, and docs agents consume    |
| [comments](./comments.md)     | Comment tags, what to delete, JSDoc, TODOs and cdoc     |

## How to read the rules

Each rule has an ID matching `\w\w-\d\d` — a two-letter prefix and a zero-padded
two-digit number: `GN-16` (general), `PD-03` (product), `TS-07` (TypeScript), `RC-14` (React), `AG-07` (agent documents), `PJ-18` (a guardrail in `AGENTS.md`), `CM-04` (comments). Use these
IDs in reviews, issues, and pull-request comments. IDs are stable; do not renumber
them when adding rules — append the next number to the end of the relevant section.
Gaps are fine; reused numbers are not.

Every rule is required: a change that violates one is not mergeable. Deviate only with the
exception comment a rule names (such as `// rules: TS-04 exception — <why>`).

## Precedence

1. Existing, deliberate conventions in the touched area (package layout, local style).
2. The more specific rule: `react` wins over `typescript`, which wins over
   `general`. `product` wins over `general` on scope and placement.
3. Tooling (Biome, `tsc`, tests) is authoritative where it disagrees with prose.

If a rule blocks a genuinely better solution, fix the rule in the same change and
explain why in the pull request. Rules that nobody follows are worse than no rules.

## Enforcement

- Formatting and linting are automated. Do not hand-negotiate what a formatter can
  settle.
- Anything automatable should be moved into a lint rule or a check script rather than
  left to review. A rule that Biome, `tsc`, knip, or a `check:*` script already fails the
  build on is not listed here: the tool is its source of truth.
- Review focuses on what tooling cannot see: naming, boundaries, state ownership,
  error semantics, and tests that actually assert behavior.
- The `react-rules` verify step enforces one exported component per file and a named
  `Props` interface. `scripts/check/react-rules.baseline.json` lists existing violations;
  the list may shrink but not grow.

## Exceptions

An exception is acceptable when it is local, documented, and has an exit condition:

```ts
// rules: TS-04 exception — vendor typings are wrong; remove when @vendor/lib ships
// the fixed .d.ts (tracked in #1234).
const raw = payload as VendorPayload;
```

Blanket exceptions, `eslint-disable`-style comments at file level, and "temporary"
workarounds without an owner or a link are not exceptions.
