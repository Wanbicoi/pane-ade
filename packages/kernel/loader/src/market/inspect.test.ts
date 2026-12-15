import { describe, expect, test } from "bun:test";
import { diffSummaries, type InspectSummary } from "./inspect.ts";

function summary(overrides: Partial<InspectSummary> = {}): InspectSummary {
  return {
    id: "notes",
    version: "1.0.0",
    slot: null,
    capabilities: [],
    files: [],
    totalBytes: 0,
    detected: [],
    ...overrides,
  };
}

describe("inspection diff", () => {
  test("reports capabilities added and removed", () => {
    const diff = diffSummaries(
      summary({ capabilities: ["fs.read", "net"] }),
      summary({ capabilities: ["fs.read", "pty"] }),
      "before",
      "after",
    );
    expect(diff.capabilitiesAdded).toEqual(["pty"]);
    expect(diff.capabilitiesRemoved).toEqual(["net"]);
    expect([diff.fromCommit, diff.toCommit]).toEqual(["before", "after"]);
  });

  test("compares detections by kind, file and text, not line number", () => {
    const before = summary({
      detected: [{ kind: "network", file: "src/server/index.ts", line: 3, text: "fetch(x)" }],
    });
    const after = summary({
      detected: [
        { kind: "network", file: "src/server/index.ts", line: 9, text: "fetch(x)" },
        { kind: "env", file: "src/server/index.ts", line: 10, text: "process.env" },
      ],
    });
    const diff = diffSummaries(before, after, "a", "b");
    expect(diff.detectedAdded).toEqual([
      { kind: "env", file: "src/server/index.ts", line: 10, text: "process.env" },
    ]);
    expect(diff.detectedRemoved).toEqual([]);
  });

  test("an unchanged inspection has no changes", () => {
    const diff = diffSummaries(summary(), summary(), "same", "same");
    expect(diff).toEqual({
      fromCommit: "same",
      toCommit: "same",
      capabilitiesAdded: [],
      capabilitiesRemoved: [],
      detectedAdded: [],
      detectedRemoved: [],
    });
  });
});
