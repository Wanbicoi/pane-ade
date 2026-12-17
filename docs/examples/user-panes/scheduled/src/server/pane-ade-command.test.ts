import { expect, test } from "bun:test";
import { paneAdeCommand } from "./pane-ade-command.ts";

test("uses the pane-ade command from PATH by default", () => {
  expect(paneAdeCommand({})).toEqual({ command: "pane-ade", args: [] });
});

test("uses PANE_ADE_SELF when the runtime provides it", () => {
  expect(paneAdeCommand({ PANE_ADE_SELF: '["bun","/app/pane-ade.ts"]' })).toEqual({
    command: "bun",
    args: ["/app/pane-ade.ts"],
  });
});

test("rejects an invalid PANE_ADE_SELF command", () => {
  expect(() => paneAdeCommand({ PANE_ADE_SELF: '[""]' })).toThrow(
    "PANE_ADE_SELF must be a non-empty JSON array",
  );
});
