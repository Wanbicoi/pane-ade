# TypeScript rules

Applies to every `.ts` and `.tsx` file. Rules here specialize the general rules in
[general](./general.md); see that file for precedence.

## Compiler configuration

- **TS-01 `strict` everywhere.** `strict: true`, plus `noUncheckedIndexedAccess`,
  `noImplicitOverride`, `noFallthroughCasesInSwitch`, and `exactOptionalPropertyTypes`
  where the project can sustain them. Do not weaken compiler settings to fit code; fix
  the code.
- **TS-02 No suppressions without a reason.** `@ts-expect-error` requires an
  adjacent comment explaining why and when it can be removed.

## Types

- **TS-04 No type assertions for control flow.** `as` is an escape hatch, not a
  conversion. Replace it with a type guard, a parser, or a corrected type definition.
  the `casts` gate step fails on a new `as` (except `as const`); the only escape is an adjacent
  `// rules: TS-04 exception — <why>; remove when <condition>` comment (see
  [scripts/README.md](../../scripts/README.md)).
- **TS-05 Use `satisfies` over annotation.** `satisfies` checks the value
  without widening it, so literal and tuple information survives.
- **TS-06 Model state as discriminated unions.** A union whose members share a
  literal tag makes impossible states unrepresentable:
  `type State = { status: "idle" } | { status: "loading" } | { status: "error"; error: Error }`.
- **TS-07 Prefer unions of literals to `enum`.** String-literal unions are
  erasable, serialize cleanly, and need no import. Use a frozen `as const` object when
  you need runtime values, and derive the union from it.
- **TS-08 Use `interface` for object contracts, `type` for everything else.**
  Interfaces are extendable and produce clearer errors; unions, intersections, mapped,
  and conditional types must be `type`. Pick one and be consistent per file.
- **TS-09 No bare `object`.** It describes almost nothing. Use
  `Record<string, unknown>` or a real shape.
- **TS-10 Brand domain primitives.** When `UserId` and `WorkspaceId` are both
  strings, mix-ups compile. Brand them (`string & { readonly __brand: "UserId" }`) and
  convert only at the boundary.
- **TS-11 Exhaustive switches.** End every switch over a union with a `never`
  check so adding a variant fails compilation instead of silently falling through.
- **TS-12 Avoid optional properties that mean two things.** `field?: string`
  cannot distinguish "absent" from "explicitly empty". Model the distinction, or use
  `undefined` deliberately and document it.
- **TS-13 Keep generic parameters constrained and few.** Constrain with
  `extends`; more than two type parameters usually means the API is too clever. Do not
  add generics that a concrete type would serve.
- **TS-14 Prefer precise utility types to hand-written duplicates.** `Pick`,
  `Omit`, `Record`, `ReturnType`, and `Parameters` keep definitions in sync. Do not
  `Pick` half a type into a type that no longer means anything.
- **TS-15 No unused type-level machinery.** Conditional/mapped types earn their
  place only if they make a call site safer or shorter. If a reader needs a scratchpad,
  simplify.
- **TS-16 Use `readonly` on inputs.** Prefer `readonly T[]` and `Readonly<T>`
  (GN-24); return mutable values only when the caller is meant to mutate.
- **TS-39 One schema defines both the type and the parser (DRY).** Untrusted
  input (config, wire payloads, RPC params, pane config) is parsed with the repo's schema
  library (zod), and the type comes from `z.infer`. Do not hand-write a parser next to a
  separately declared interface: the two drift apart, and every validation rule (unknown
  keys, defaults, error wording) gets repeated per parser. A hand-rolled parser needs a
  one-line comment saying what a schema cannot express (a migration, a cross-field
  check). Keep one error style per boundary: throw `PaneAdeError` or return `undefined`, not
  a mix. See GN-26 for what counts as duplicated knowledge.

## Values and control flow

- **TS-17 Avoid `null`; use `undefined` for absence.** `null` arrives from
  external APIs and databases — normalize it at the boundary and use one absence value
  internally.
- **TS-18 Do not use truthiness for meaningful values.** Check `=== undefined`,
  `!== ""`, `> 0`. `if (count)` hides zero and `if (value)` hides `""`.
- **TS-19 Narrow with predicates.** Write `isFoo(x): x is Foo` guards once and
  reuse them. Avoid repeated inline shape checks against the same payload.
- **TS-21 Result shape.** Where GN-33 calls for a result, return
  `{ ok: true; value: T } | { ok: false; error: E }`.
- **TS-22 Never ignore a promise.** Every promise is awaited, returned, or
  explicitly voided with `.catch(...)`. Unhandled rejections are runtime crashes.

## Modules and structure

- **TS-23 Named exports only.** No default exports. They rename freely at the
  import site, break refactors, and make search unreliable.
- **TS-24 No barrel files that re-export entire trees.** They create import
  cycles, wreck tree-shaking, and hide real dependencies. Export from the module that
  owns the symbol.
- **TS-25 No import cycles.** Break the cycle by moving the shared type or by
  inverting the dependency, never by deferring with a dynamic import.
- **TS-28 Type-only dependencies stay type-only.** Domain types must not pull
  runtime framework code into the module graph.

## Functions and classes

- **TS-29 Annotate public return types.** Exported functions declare their
  return type; local helpers rely on inference. This keeps API shape changes visible in
  the diff.
- **TS-30 Use `unknown` for caught errors.** `catch (error)` is `unknown`;
  narrow it (`error instanceof Error`) before touching `.message`. the `casts` gate step fails
  on a `.catch((error: Error) => ...)` or `catch (error: any)` annotation; use
  `// rules: TS-30 exception — <why>; remove when <condition>` if it cannot be avoided.
- **TS-31 Prefer functions to classes without state.** A class that only holds
  methods is a namespace with extra ceremony.
- **TS-32 `override` and visibility are explicit.** Mark overrides with
  `override`; do not widen visibility in a subclass. Keep fields `#private` or
  `private readonly` unless subclasses legitimately need them.
- **TS-33 Constructors only assign and validate.** Starting timers, opening
  connections, or calling hooks in a constructor makes construction untestable and
  surprising. Expose an explicit `start()` or use a factory.
- **TS-34 No side effects at module top level.** Module evaluation order is a
  hidden dependency. Do work inside an entry point or an explicit initializer.

## Async and concurrency

- **TS-35 `await` in loops needs a reason.** Sequential awaits serialize work;
  use `Promise.all` for independent operations, and comment when ordering matters.
- **TS-36 Propagate cancellation.** Long-running async work accepts an
  `AbortSignal` and checks or forwards it. A cancelled request must not write results.
- **TS-37 Never race uncontrolled writes.** If two async paths can write the
  same state, serialize them or make the last-writer rule explicit.
