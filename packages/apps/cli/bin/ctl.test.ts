import { describe, expect, test } from "bun:test";
import { selectField } from "./ctl.ts";

// @unit cli.ctl-field-test --field prints one value of a result
describe("selectField", () => {
  const result = { id: "p_1", panes: [{ id: "a" }, { id: "b" }], none: null };

  test("walks object keys and array positions", () => {
    expect(selectField(result, "id")).toBe("p_1");
    expect(selectField(result, "panes.1.id")).toBe("b");
    expect(selectField(result, "none")).toBeNull();
  });

  test("names the key a path misses, in objects and in arrays", () => {
    expect(() => selectField(result, "missing")).toThrow('the result has no "missing"');
    expect(() => selectField(result, "panes.2")).toThrow('the result has no "2"');
    expect(() => selectField(result, "id.deeper")).toThrow('the result has no "deeper"');
  });
});
