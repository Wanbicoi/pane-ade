import { describe, expect, test } from "bun:test";
import { ctlBaseUrl, selectField } from "./ctl.ts";

// @unit cli.ctl-base-url-test ctl reaches the server at PANE_ADE_URL, else the bind host and port
describe("ctlBaseUrl", () => {
  test("PANE_ADE_URL is the address when no flag names a target", () => {
    expect(
      ctlBaseUrl({}, { PANE_ADE_URL: "http://172.28.0.1:4700", PANE_ADE_HOST: "0.0.0.0" }),
    ).toBe("http://172.28.0.1:4700");
  });

  test("without PANE_ADE_URL the bind host and port are used", () => {
    expect(ctlBaseUrl({}, { PANE_ADE_HOST: "127.0.0.1", PANE_ADE_PORT: "4700" })).toBe(
      "http://127.0.0.1:4700",
    );
  });

  test("an explicit --host or --port beats PANE_ADE_URL", () => {
    expect(ctlBaseUrl({ port: "4800" }, { PANE_ADE_URL: "http://172.28.0.1:4700" })).toBe(
      "http://127.0.0.1:4800",
    );
  });

  test("an explicit --url beats everything", () => {
    expect(ctlBaseUrl({ url: "http://x:1" }, { PANE_ADE_URL: "http://172.28.0.1:4700" })).toBe(
      "http://x:1",
    );
  });
});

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
