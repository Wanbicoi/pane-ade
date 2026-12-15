# Find the cause (a bug only)

1. Trace the failure back through the behavior tree to the first place the behaviour goes wrong. Done when you can name that place.
2. Find why the code allows it: a missing invariant, a wrong owner, a boundary in the wrong place. Done when one cause explains every symptom of the report, with the evidence (a log, a measurement, a line) that confirms it.
