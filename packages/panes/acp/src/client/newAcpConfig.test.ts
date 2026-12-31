import { expect, test } from "bun:test";
import { newAcpConfig } from "./newAcpConfig.ts";

test("no args gives the default Claude pane config", () => {
  expect(newAcpConfig(undefined)).toEqual({});
});

test("backend and cwd are passed through, other keys ignored", () => {
  expect(
    newAcpConfig({ backend: { command: "opencode", args: ["acp"] }, cwd: "src", other: 1 }),
  ).toEqual({ backend: { command: "opencode", args: ["acp"], env: {} }, cwd: "src" });
});

test("agent is passed through", () => {
  expect(newAcpConfig({ agent: "codex" })).toEqual({ agent: "codex" });
});

test("options are passed through", () => {
  expect(newAcpConfig({ options: { model: "opus", thinking: true } })).toEqual({
    options: { model: "opus", thinking: true },
  });
});

test("cards are passed through", () => {
  expect(newAcpConfig({ cards: false })).toEqual({ cards: false });
});

test("an invalid option value throws", () => {
  expect(() => newAcpConfig({ options: { model: 3 } })).toThrow("pane.newAcp args");
});

test("an unknown agent throws", () => {
  expect(() => newAcpConfig({ agent: "gemini" })).toThrow("pane.newAcp args");
});

test("an invalid backend throws", () => {
  expect(() => newAcpConfig({ backend: { command: "" } })).toThrow("pane.newAcp args");
});
