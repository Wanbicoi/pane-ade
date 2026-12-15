# Comment rules

Read this before adding, editing or deleting a comment, a JSDoc or a cdoc annotation.
Rule IDs use the prefix `CM`. The older comment rules keep their IDs in other files
(GN-36 to GN-39, GN-52 to GN-54, TS-02, TS-04, PD-09); this file points to them and does
not renumber them.

## Tags

- **CM-01 Start a tagged comment with one of five tags.** Write the tag in capitals,
  then a colon and a space: `// TODO: ...`. A comment that fits none of them is a plain
  explanation and is kept only under CM-03. These five tags describe the comments already
  in the code base; new code may add only `TODO` (CM-13).

  | Tag     | Meaning        | Use for                                                      |
  | ------- | -------------- | ------------------------------------------------------------ |
  | `TODO`  | Task to do     | Missing features, refactors, non-critical optimizations      |
  | `FIXME` | Broken code    | A faulty implementation or known bug that needs correcting   |
  | `XXX`   | Danger, hazard | A temporary hack or fragile code that must go before release |
  | `HACK`  | Workaround     | A quick, suboptimal solution made under constraint           |
  | `NOTE`  | Context        | Why a non-obvious piece of code works the way it does        |

- **CM-02 Give an existing `HACK` and `XXX` an exit.** Say which constraint forces it, why the
  direct fix is not enough, and when it can go (PD-09). A `FIXME` names what is broken.
- **CM-03 Keep an existing `NOTE` a reason, not a description.** `NOTE:` explains why the code
  is this way, what was rejected, or what breaks if it changes (GN-36). A sentence that
  only says what the code does is not a note: delete it (CM-04) or move it to a JSDoc (CM-06).

## New code

- **CM-13 New code adds no `HACK`, `NOTE`, `XXX` or `FIXME`.** A change never introduces one of
  these four tags, in code, tests, scripts or cdoc prose. Only `TODO` may be new, for work
  the change leaves undone. When the code needs a workaround, a hazard warning or a
  reason to be understood, the code is the problem: refactor until the name, the types or
  the structure carry it, even when that is a breaking change (PJ-17). Removing an existing
  `HACK`, `XXX` or `FIXME` by fixing its cause is welcome; deleting one without fixing it
  is not (CM-08 for `TODO`).

## Keep and delete

- **CM-04 Delete a comment that restates the code.** Delete one that repeats a name,
  type or signature, narrates the next line, or describes a change that already happened.
  Keep it only if it adds a reason, a constraint or a contract the code cannot show.
- **CM-05 Never comment code out.** Delete it; version control keeps it (GN-37).
- **CM-06 Document the contract in JSDoc.** An exported API states its contract,
  failure modes, and ownership or lifetime (GN-38). A field or prop gets a JSDoc when it
  says behavior the type does not (a unit, a default, who owns it, what an empty value
  means). A JSDoc that only restates the field name or its type is deleted.
- **CM-07 Keep comments current.** A change that makes a comment false updates or
  deletes it in the same commit (GN-39).

## TODO comments

- **CM-08 Keep every `TODO`.** Each marks code a human has not handled or reviewed.
  Remove one only when the user has approved removing that TODO, and say so in the report
  (AGENTS.md PJ-15). A cleanup pass never deletes or rewords a `TODO` to tidy it.

## cdoc units

- **CM-09 Put the behavior in the `@unit` description.** It is one line, worded as
  what the app does ("Save the file"), and it is the only text the generated behavior tree
  keeps (GN-52). `@call` lines follow GN-53, and a pane root follows GN-54.
- **CM-10 Keep the detail in plain lines under the `@unit`.** The generator does
  not parse them, so they are free prose: edge cases, ordering, what survives what.
  They are the only place that detail is written down, so do not delete them as redundant.
  Tag a line `NOTE:` only when it gives a reason (CM-03), not for every line under a unit.

## Comments tools read

- **CM-11 Leave tool-read comments as they are.** That covers `@ts-expect-error`
  (TS-02), `// rules: ... exception` (TS-04), `biome-ignore`, `@public` and `@internal`,
  `/// <reference`, shebangs, licence headers, generated-file headers and `@generated`
  markers. A tool or a check script reads them.
- **CM-12 Comments inside strings and fixtures are content.** A comment inside a
  template string, a scaffold or a test fixture belongs to that content, not to this file.
