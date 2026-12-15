# Agent document rules

Standards for any document an agent consumes: a skill, `AGENTS.md`, a doc reached by a
pointer. The packaging differs; the writing does not. The same levers make each one
predictable: the agent takes the same _process_ every run rather than producing the same
output. Skill frontmatter, invocation choice and router skills live in the
`writing-for-agents` skill.

## Context pointers

A **context pointer** is a reference held in the agent's context that names out-of-context
material and encodes the condition for reaching it. A skill description is one; a line in
`AGENTS.md` naming a doc is the same object.

- **AG-01 The pointer's wording decides reach.** A must-have target behind a weakly
  worded pointer is a variance bug: sharpen the wording first, and inline the material
  only if sharpening fails.
- **AG-02 State what the material is and list the branches that trigger it.** A
  branch is a distinct case the document handles.
- **AG-03 Front-load the leading word.** The pointer is where it does its
  triggering work.
- **AG-04 One trigger per branch.** Synonyms that rename one branch are one
  branch written twice; collapse them.
- **AG-05 Cut identity the body already carries.** Every word of an always-loaded
  pointer costs on every turn, so it earns harder pruning than the body.

## The two loads

- **AG-06 Count the cost of every document and pointer you add.** _Context load_ is
  always-loaded material spending tokens and attention whether or not it fires (an
  `AGENTS.md` line, a skill description). _Cognitive load_ is the human's cost of knowing
  which documents exist and when to reach for each. Spend cognitive load where human
  judgement matters and remove it where it does not. Material with no pointer at all rides
  entirely on cognitive load.

## Information hierarchy

A document is built from **steps** (the ordered actions) and **reference** (definitions,
rules, facts consulted on demand). The ladder, by how immediately the agent needs the
material:

1. **In-file step**: what the agent does, in order.
2. **In-file reference**: consulted on demand; often a flat peer-set, which is fine.
3. **Disclosed reference**: a separate file reached by a context pointer, loaded only when
   the pointer fires.

- **AG-07 Place each piece on the ladder deliberately.** Push too little down and
  the top bloats; push too much and you hide material the agent needs.
- **AG-08 Disclose by branch.** Inline what every branch needs; push behind a
  pointer what only some branches reach. In-file reference that should be disclosed buries
  the steps and makes attending to them a coin-flip.
- **AG-09 Co-locate a concept.** Keep its definition, rules and caveats under one
  heading so reading one part brings its neighbours. Scattering fragments one meaning
  across many places.
- **AG-10 Cure sprawl with the ladder.** A document too long thins attention even
  when every line is live and unique. Disclose reference behind pointers, and split by
  branch or sequence so each path carries only what it needs.

## Steps and completion criteria

- **AG-11 End every step on a completion criterion.** The condition that tells the
  agent the work is done.
- **AG-12 Make the criterion clear.** The agent can tell done from not-done. A vague
  bound ("understanding reached") invites premature completion, with attention slipping to
  _being done_. Sharpen the bound first; only if it is irreducibly fuzzy _and_ you observe
  the rush, hide the later steps by splitting the sequence. Hiding only works across a
  real context boundary (a hand-off or a subagent dispatch); an inline call leaves the
  later steps in context.
- **AG-13 Make the criterion demanding.** "Every modified model accounted for"
  forces legwork where "produce a change list" does not. Demand is not step-bound: "every
  rule applied" binds flat reference as "every step done" binds a sequence.
- **AG-14 Prefer criteria that are checkable and exhaustive.**
- **AG-26 Write one numbered point per step.** A step is one action with its
  completion criterion; two actions in one bullet blur which criterion ends it, so split
  them into two points.
- **AG-27 Number an order; bullet the rest.** A numbered list says "do these in this
  order", so number only steps, a sequence, or a ranking. Write notes, rules, facts and
  conditional branches as bullets. A file that holds both keeps steps under one heading
  and notes under another. Headings carry a name, not a number.

## When to split

- **AG-15 Split only when the cut earns it.** A split spends one of the two loads.
- **AG-16 Split by sequence** where the post-completion steps tempt the agent to
  rush the step in front of it. Merging sequences exposes each step's later steps to what
  follows, inviting premature completion.

## Leading words

A **leading word** is a compact concept already in the model's pretraining that the agent
thinks with while running the document (_lesson_, _fog of war_, _tracer bullets_).

- **AG-17 Repeat a leading word as a token, never as a sentence.** It accumulates
  a distributed definition and anchors a region of behaviour in the fewest tokens.
- **AG-18 Reach for an existing word first.** A coined word recruits no priors;
  define it clearly if you must coin one.
- **AG-19 Use the same word in prompts, docs and codebase.** In a pointer it
  anchors invocation: the shared language links to the material.
- **AG-20 Retire restatements with a leading word.** A triad spelled out at three
  sites, or a pointer spending a sentence on one idea, collapses to one token: "fast,
  deterministic, low-overhead" becomes _tight_; "a loop you believe in" becomes _red_
  (the loop goes _red_ on the bug, or it doesn't).
- **AG-21 Prompt the positive.** Steering by prohibition makes the forbidden
  behaviour more available. State the target behaviour ("write one-line comments"). A
  prohibition earns its place only as a hard guardrail you cannot phrase positively, and
  then pairs with the positive target.

## Pruning

- **AG-22 Keep each meaning in a single source of truth.** Duplication costs
  maintenance and tokens, and inflates a meaning's prominence past its rank. (A leading
  word repeats a token on purpose, never the meaning.)
- **AG-23 Treat the environment as a source of truth.** `package.json` scripts,
  config files, directory layout and `--help` output are one; a document that restates
  them is a cache, earning its load only when the lookup is expensive. Cache what the
  agent cannot find by looking: the unwritten convention, the reason behind a choice, the
  gotcha no config confesses.
- **AG-24 Check every line for relevance.** A line loses relevance by never bearing
  on the task (exposition, or a branch that should be disclosed) or by going stale.
  Without a pruning discipline the default fate is sediment: stale layers that settle
  because adding feels safe and removing feels risky.
- **AG-25 Delete no-ops.** An instruction the model already obeys by default pays
  load to say nothing. The test is whether it changes behaviour versus the default, and it
  is model-relative: settle a disagreement by running the document, not by debate. Delete
  the whole sentence rather than trimming words. A leading word too weak to beat the
  default (_be thorough_) is a no-op; the fix is a stronger word (_relentless_), not a
  different technique.
