# React rules

Applies to `.tsx` files and any code that renders UI. These rules specialize
[general](./general.md) and [typescript](./typescript.md); see the README
for precedence.

## Components

- **RC-01 Function components only.** No class components, no `React.Component`
  inheritance, no legacy lifecycle methods. Hooks cover every use case.
- **RC-03 Keep components presentational.** A component renders props and emits
  events. Data loading, derivation, and orchestration live in a hook or a service, so
  the component can be tested with plain props.
- **RC-06 Prefer `children` and composition to configuration props.** Boolean
  props like `showHeader`, `withFooter`, and `renderActions` accumulate into an
  unmaintainable matrix. Compose instead.
- **RC-07 Avoid prop drilling beyond two levels.** Hoist to a context, pass a
  component, or restructure. Deep drilling means the state lives too high.
- **RC-08 Keep render bodies cheap and readable.** Derive values inline, extract
  complex JSX into named pieces, and avoid long nested ternaries in markup. Use early
  returns for loading/error/empty states.

## Hooks

- **RC-11 Custom hooks start with `use` and return a typed result.** A custom
  hook packages behavior, not rendering. Keep its return shape stable so callers can
  destructure predictably.
- **RC-12 Memoize only with evidence.** `useMemo`, `useCallback`, and
  `React.memo` cost code and can cost correctness. Add them for a measured render
  problem or a required referential identity (effect dependencies, memoized children),
  and say which. Never memoize to hide a broken dependency: an effect that re-runs
  constantly has the wrong dependency set.

## State

- **RC-14 Store the minimum state.** Keep only what cannot be computed. Derived
  values are computed during render, not mirrored into state. Never copy props into state:
  it goes stale on the next prop change, so use the prop directly or key the component
  to reset it.
- **RC-16 Colocate state as low as possible.** Lift only when a sibling or
  parent truly needs it. Global state is a last resort for cross-cutting concerns.
- **RC-17 One owner per piece of state.** Two writable copies of the same fact
  will diverge. Pick the owner and pass down read-only values.
- **RC-18 Group related state updates.** Multiple `useState` calls that always
  change together belong in one `useReducer`, so a transition cannot be half-applied.
- **RC-19 Treat state as immutable.** Never mutate an object or array in place
  before calling the setter; the render will not see it and memoized children will not
  update.
- **RC-20 Use functional updates when the next value depends on the previous
  one.** `setCount((c) => c + 1)` avoids stale closures.

## Effects

- **RC-21 Effects synchronize with external systems only.** Fetching, subscriptions,
  DOM measurement, and imperative APIs qualify. Deriving state, transforming props, or
  chaining event handlers does not — do that during render or in the handler. If it
  happens because the user did something, do it in the handler; an effect that watches a
  "trigger" flag is a common source of double-fires.
- **RC-22 Every effect cleans up.** Remove listeners, cancel timers, and reset
  external state. Return the cleanup from the same effect.
- **RC-23 Handle async effects correctly.** Do not make the effect callback
  `async`. Define an inner async function, guard against unmounted/stale writes, and
  abort in cleanup.
- **RC-25 Prefer a data layer over ad-hoc fetching.** Use the project's query
  client or loader so caching, retries, and cancellation are consistent. If none exists,
  keep fetch logic in one hook, not spread across components.

## Rendering

- **RC-27 Controlled vs uncontrolled is a deliberate choice.** Never switch a
  field from uncontrolled to controlled after mount. If you need both, make the
  uncontrolled variant explicit and document the initial value.
- **RC-29 Semantic HTML first.** Use `button`, `a`, `label`, `nav`, `main`, and
  headings before reaching for `div` plus a click handler. Semantics give keyboard
  behavior and screen-reader context for free.
- **RC-43 Controls come from `@pane-ade/ui`.** Render a button, text field, toggle
  or checkbox with `Button`, `Input`, `Toggle` or `Checkbox`, never a raw `<button>`,
  `<input>` or `type="checkbox"`. A raw control is allowed only with a pane-specific
  `data-pane-ade-slot` (a tab, a list row) and its own rule in every example theme.
  A control with no slot is invisible to the themes; the `raw-controls` gate step fails on it.
- **RC-44 A new slot is styled and rendered.** Every new `data-pane-ade-slot` gets
  a rule in each example theme under `docs/gen/themes` and a `CssHooksScenario`
  in its pane's `src/client/css-hooks.tsx`. State a theme must show (pressed, checked,
  disabled) is a data or ARIA attribute the theme selects on, never a variant swap.
- **RC-30 Interactive elements are reachable.** Everything clickable works with a
  keyboard, has a visible focus state, and exposes an accessible name. Icons without text
  need `aria-label`.
- **RC-31 Forms have real labels.** Associate every input with a label; use
  `aria-describedby` for hints and errors. Placeholders are not labels.
- **RC-32 Handle loading, empty, and error states explicitly.** A component that
  only renders the happy path will ship a blank screen. Model these as a discriminated
  union rather than a pile of booleans.
- **RC-33 Wrap risky subtrees in an error boundary.** A render error should degrade
  one region, not the whole application. Boundaries need a reset path.
- **RC-34 Code-split at route and heavy-pane boundaries.** Use lazy loading
  for large, non-critical subtrees; do not split components the first paint needs.

## Types and props

- **RC-35 Never use `React.FC`.** It adds implicit `children`, obscures generics,
  and is legacy. Type the props parameter directly.
- **RC-37 Event handler names describe intent.** `onRetry`, `onSelectPane`, not
  `handleClick2`. Name the prop from the parent's perspective and the handler from the
  child's (`onSubmit` prop, `handleSubmit` local).
- **RC-38 Keep context values stable and narrow.** Memoize the provider value,
  split unrelated contexts, and do not put an entire store in one context.

## Testing

- **RC-39 Test through the user interface.** Render with RTL, query by role, label,
  or visible text, and interact with `userEvent`. Do not assert on internal state, hook
  calls, or class names.
- **RC-40 Async assertions wait for the UI.** Use `findBy*` or `waitFor` instead of
  arbitrary timeouts.
- **RC-41 Test behavior at the highest sensible level.** A pane test that
  exercises a real user path is worth more than a test of its markup.
- **RC-42 No snapshot tests for behavior.** Snapshots that nobody reads only churn.
  Reserve them for genuinely stable serialized output.
