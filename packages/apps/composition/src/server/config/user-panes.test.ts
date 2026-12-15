import { describe, expect, test } from "bun:test";
import {
  DEFAULT_USER_PANES_CONFIG,
  parseUserPanesConfig,
  userPanesConfigSection,
} from "./user-panes.ts";

describe("userPanes config section", () => {
  test("accepts slots and disabled", () => {
    expect(parseUserPanesConfig({ slots: { explorer: "mine" }, disabled: ["x"] })).toEqual({
      slots: { explorer: "mine" },
      disabled: ["x"],
    });
  });

  test("an empty object yields the defaults", () => {
    expect(parseUserPanesConfig({})).toEqual(DEFAULT_USER_PANES_CONFIG);
  });

  test("rejects unknown keys and wrong shapes with a message", () => {
    expect(parseUserPanesConfig({ slot: {} })).toBeNull();
    expect(userPanesConfigSection.describe?.({ slot: {} })).toContain('unknown key "slot"');
    expect(userPanesConfigSection.describe?.({ slots: { explorer: 3 } })).toContain(
      "userPanes.slots.explorer",
    );
    expect(userPanesConfigSection.describe?.({ disabled: "x" })).toContain("userPanes.disabled");
    expect(userPanesConfigSection.describe?.("x")).toContain("object");
  });
});
