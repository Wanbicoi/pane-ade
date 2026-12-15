# Product-first rules

Work flows down one chain, and each link takes its shape from the one above:

**intent → pane design → domain model → architecture → implementation**

Apply these rules to every change that adds or reshapes behavior. A bug fix inside an
existing design starts at the link the bug lives in.

## The chain

- **PD-01 Name the intent first.** State the user problem in one sentence before
  designing: who is stuck, what they want to do, what _done_ looks like to them. A change
  whose intent you cannot state is not ready to design.
- **PD-02 Panes follow intent.** Design the pane as the smallest user-visible
  behavior that fulfils the intent. Each pane element (pane, command, setting) traces
  to a sentence of the intent; an element with no trace is cut.
- **PD-03 Domain follows panes.** Model the nouns, states, and transitions the
  panes need, in the language the user uses. Types in `packages/kernel/core/src` are
  named after product concepts; transport and storage shapes stay out of them.
- **PD-04 Architecture follows the domain.** Pick boundaries (kernel, pane,
  service, process) by where the domain's invariants and ownership lie. Read
  [`docs/placement.md`](../placement.md) to place the code.
- **PD-05 Implementation follows architecture.** Code fills the boundaries the
  architecture drew. When code needs a boundary the architecture lacks, revise the
  architecture first, then write the code.

## Direction of change

- **PD-06 Change flows downward.** A new requirement edits the highest link it
  touches, then each link below it. Patching only the implementation leaves the
  links above it _drifted_.
- **PD-07 Surface upstream pressure.** When implementation resists, treat that as
  a signal about the domain or the pane design. Report it in the pull request and fix
  the upstream link; workarounds that bend a lower link to hide an upper flaw are
  _technical debt_ on the upper link.
- **PD-08 Record the intent where reviewers read.** The pull request description
  opens with the intent sentence and the pane behavior it produced, then gives the
  cause (for a bug) or the reasoning (for a pane), the chosen solution, and the impact
  on existing behavior, so review checks each link against the one above.

## Causes and scope

- **PD-09 Fix the cause at the link it lives in.** Before fixing a bug, state its
  cause in one sentence and name the chain link responsible (intent, pane, domain,
  architecture, implementation). Trace it through the contracts and invariants around it,
  fix it at that link, and confirm the fix duplicates no logic and conflicts with no
  contract elsewhere. A special case, defensive patch, or arbitrary delay that hides the
  cause is a _workaround_; it does not close the bug. A workaround that must stay says in
  a comment which constraint forces it, why the direct fix is insufficient, and when it
  can go.
- **PD-10 Extend before adding.** Read the existing capabilities and boundaries
  first. When the intent fits an existing pane, extend or reshape it before adding
  another pane, service, or abstraction.
- **PD-11 Stay proportional.** Make the smallest coherent change at the
  responsible link. A bug fix grows into a redesign only when the cause lives in the
  design.
