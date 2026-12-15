# General engineering rules

Language-agnostic standards. They apply to every file in the repository, including
scripts, tests, and configuration code.

## Design

- **GN-01 Single responsibility.** A module, class, or function has one reason to
  change. If describing it requires "and", split it.
- **GN-02 Explicit dependencies.** Depend on abstractions passed in, not on
  globals, singletons, or imports of concrete infrastructure. Hidden dependencies make
  code untestable and make behavior depend on load order.
- **GN-03 Dependency direction points inward.** Domain and policy code must not
  import transport, persistence, UI, or framework code. Adapters depend on the domain;
  the domain never depends on adapters.
- **GN-04 Composition over inheritance.** Inherit only for genuine subtype
  relationships with a stable contract. Share behavior through composition, delegation,
  or plain functions. Inheritance depth beyond one level needs a stated reason.
- **GN-05 Open for extension, closed for modification.** Prefer adding a new
  implementation or strategy over editing a growing `switch` in shared code. A
  `switch` is fine when the set of cases is closed and owned locally.
- **GN-06 Liskov substitution.** A subtype must honor the full contract of its
  supertype: no thrown "not supported" for inherited methods, no strengthening of
  preconditions, no weakening of postconditions.
- **GN-07 Small interfaces.** Many narrow interfaces beat one wide one. Callers
  should not implement or mock methods they never use.
- **GN-08 Encapsulate invariants.** Data that must stay consistent belongs
  behind an object that enforces the invariant on every mutation. Do not expose mutable
  internals and hope callers behave.
- **GN-09 Tell, don't ask.** Send a message that performs the operation instead
  of pulling state out, deciding outside, and pushing state back in.
- **GN-10 Separate commands from queries.** A function either returns a value or
  changes state. Functions that do both hide side effects behind innocent-looking calls.
- **GN-11 Push side effects to the edges.** Keep pure decision logic pure; do
  I/O, clock, randomness, and network at the boundary where it can be observed and
  substituted.

## Naming

- **GN-13 Names reveal intent.** `remainingRetries`, not `n`. `isExpired`, not
  `check`. A reader should not need the body to know what a name means. Prefer the
  precise product term to a generic implementation name.
- **GN-14 Booleans read as assertions.** `isOpen`, `hasAccess`, `canRetry`.
  Avoid negation in names (`isNotReady` forces double negatives at call sites).
- **GN-15 No abbreviations or encodings.** No `usr`, `mgr`, `tmp`, no Hungarian
  notation, no type suffixes (`userObj`, `itemsArray`).
- **GN-16 One term per concept.** Pick a word — `workspace`, `session`, `pane` —
  and use it everywhere. [`docs/glossary.md`](../glossary.md) fixes the project's terms. Synonyms in names create false distinctions.
- **GN-17 Match scope to length.** Loop indices may be short; exported names may
  not.

## Functions and modules

- **GN-19 Keep functions short.** Aim for a screen; treat ~40 lines as a signal
  to split, not a hard limit.
- **GN-20 Few parameters.** More than three positional parameters is a smell:
  use an options object or split the function.
- **GN-21 No out-parameters or parameter mutation.** Return new values. Mutating
  an argument is invisible at the call site.
- **GN-22 Flat control flow.** Prefer early returns and guard clauses. Nesting
  deeper than three levels means the function is doing too much.
- **GN-23 No boolean flag parameters.** `render(data, true)` is unreadable. Use two
  functions or a named option.
- **GN-24 Default to immutability.** Prefer `readonly`, `const`, and new objects
  over in-place updates. Mutate only inside a clearly owned, local scope.

## Reuse and abstraction

- **GN-25 Rule of three.** Duplicate twice before extracting. A wrong abstraction
  is more expensive than a small duplication.
- **GN-26 DRY means knowledge, not text.** Do not merge code that merely looks
  alike but changes for different reasons.
- **GN-27 YAGNI.** Do not build for hypothetical requirements. Add the parameter,
  flag, or layer when a second caller exists.
- **GN-50 Abstractions earn their place.** An abstraction encapsulates a domain
  concept, enforces an invariant, marks an architectural boundary, is a seam tests
  substitute, or manages a real variation, and it costs less than the complexity it
  removes. Prefer direct code to wrappers made to look modular or reusable.
- **GN-51 No pass-through indirection.** Delete a wrapper, delegating layer, or
  duplicate interface that adds no behavior, ownership, or isolation, so a reader can
  follow where decisions, state transitions, and side effects happen.

## Errors

- **GN-30 Never swallow errors.** No empty `catch`, no `catch { return null }`
  unless absence is the documented domain answer.
- **GN-31 Fail fast and loudly.** Validate at the boundary and reject invalid input
  immediately, with a message that names the offending value.
- **GN-32 Errors carry context.** Include what failed and with which inputs, using
  a typed error or an error cause. Never log-and-rethrow without adding information.
- **GN-33 Distinguish expected failure from bugs.** Expected outcomes are return
  values (result unions, `undefined` for "not found"); exceptions are for violated
  invariants and unrecoverable states.
- **GN-34 Do not use exceptions for control flow.** No catching to detect a normal
  branch.
- **GN-35 Clean up with scopes.** Use `try/finally`, `using`, or equivalent for
  every acquired resource, including timers and listeners, in the scope that acquired
  it. Do not rely on the caller to release it.

## Comments and documentation

- **GN-36 Comment the why.** Code says what; comments say why this way, what was
  rejected, and what would break if changed. Explain any design choice that its name or
  structure does not make apparent.
- **GN-37 Delete instead of commenting out.** Dead code in comments rots and misleads.
- **GN-38 Document public contracts.** Every exported API states its contract,
  its failure modes, and any ownership or lifetime expectations.
- **GN-39 Keep docs adjacent and current.** A change that invalidates a comment,
  README, or rule updates it in the same commit.
- **GN-52 Give each behaviour a cdoc unit.** A function, method, command handler,
  route or event handler that a user or caller would name as something the app does gets
  `// @unit <prefix.name> <description> #tag` directly above it; `docs/gen/behavior-tree/` is
  generated from these. Phrase the description as the behaviour ("Save the file"), not the
  code ("Call writeFile"). Pure helpers and UI primitives need none. Prose that explains
  why goes in plain `//` lines under the `@unit` line.
- **GN-53 Link each hop with `@call`.** Place `// @call <unit> <description>`
  directly above the statement that calls another unit, worded as what the user gets from
  that step. Where no statement exists to sit above (a JSX attribute, a manifest object),
  use a `{/* */}` child comment or extract a named handler. Add or change units and calls
  in the same commit as the behaviour (GN-39), then run `bun run fix`.
- **GN-54 Root each pane in one `#pane` unit.** A pane gets one unit tagged
  `#pane` on its manifest view. It calls the pane's user-level behaviours in the order a
  user meets them, client and server together, then a `Commands` unit with one entry per
  command (`<id> — <title>`). The generator writes one file per `#pane` root.

## Tests

- **GN-40 Test behavior, not implementation.** Assert observable outcomes. A test
  that breaks on a harmless refactor is a liability.
- **GN-41 One reason to fail per test.** Name tests by scenario and expectation:
  `rejects a session owned by another user`.
- **GN-42 Arrange–Act–Assert.** Keep the three parts visually separated; keep the
  act section to one call.
- **GN-43 Deterministic tests.** No sleeps, real clocks, live network, or shared
  mutable state. Inject the clock and the transport.
- **GN-44 Cover the branches that matter.** Happy path, boundary, failure, and
  authorization paths. Coverage percentage is not the goal.
- **GN-45 A bug fix starts with a failing test.** Reproduce first, then fix.

## Change hygiene

- **GN-46 Small, focused commits.** One logical change. Do not mix refactors with
  behavior changes; they cannot be reviewed together.
- **GN-48 Leave the build green.** Format, typecheck, lint, and tests pass before a
  change is considered done.
- **GN-49 Reversible by default.** Prefer changes that can be rolled back
  independently. Avoid coupling a risky change to an unrelated one.
