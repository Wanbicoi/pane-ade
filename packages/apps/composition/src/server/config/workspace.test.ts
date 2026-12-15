import { describe, expect, test } from "bun:test";
import { readDefaultHost, readRecentLimit, workspaceConfigSection } from "./workspace.ts";

describe("workspace config section", () => {
  test("remembers 20 removed workspaces when config says nothing", () => {
    expect(readRecentLimit(undefined)).toBe(20);
    expect(readRecentLimit({})).toBe(20);
    expect(readRecentLimit({ workspace: {} })).toBe(20);
  });

  test("reads recentLimit, including 0 to remember none", () => {
    expect(readRecentLimit({ workspace: { recentLimit: 5 } })).toBe(5);
    expect(readRecentLimit({ workspace: { recentLimit: 0 } })).toBe(0);
  });

  test("a new workspace runs on the local host unless config names another", () => {
    expect(readDefaultHost(undefined)).toBe("local");
    expect(readDefaultHost({ workspace: {} })).toBe("local");
    expect(readDefaultHost({ workspace: { defaultHost: "troy" } })).toBe("troy");
  });

  test("rejects an empty or non-string default host", () => {
    expect(workspaceConfigSection.parse({ defaultHost: "" })).toBeNull();
    expect(workspaceConfigSection.parse({ defaultHost: 7 })).toBeNull();
    expect(workspaceConfigSection.describe?.({ defaultHost: "" })).toContain(
      "workspace.defaultHost",
    );
  });

  test("rejects a bad recentLimit with a described path", () => {
    expect(workspaceConfigSection.describe?.({ recentLimit: -1 })).toContain(
      "workspace.recentLimit",
    );
    expect(workspaceConfigSection.describe?.({ recentLimit: 1.5 })).toContain("whole number");
    expect(workspaceConfigSection.describe?.({ recentLimit: "20" })).toContain("number");
    expect(workspaceConfigSection.describe?.({ limit: 3 })).toContain('unknown key "limit"');
  });
});
