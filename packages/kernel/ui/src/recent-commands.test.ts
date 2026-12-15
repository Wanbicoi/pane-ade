import { beforeEach, describe, expect, test } from "bun:test";
import { clearNotifications } from "./notifications.ts";
import { getRecentCommands, recordCommand, resetRecentCommands } from "./recent-commands.ts";
import { createClientRuntime } from "./runtime.ts";
import { runCommand } from "./workbench.ts";

const KEY = "pane-ade.recent-commands.v1";

beforeEach(() => {
  localStorage.clear();
  resetRecentCommands();
  clearNotifications();
});

describe("recent commands", () => {
  test("lists the newest first and each id once", () => {
    recordCommand("a");
    recordCommand("b");
    recordCommand("a");
    expect(getRecentCommands()).toEqual(["a", "b"]);
  });

  test("keeps only the ten newest", () => {
    for (let i = 0; i < 12; i++) recordCommand(`c${i}`);
    expect(getRecentCommands()).toHaveLength(10);
    expect(getRecentCommands()[0]).toBe("c11");
  });

  test("reloads what storage holds and ignores junk", () => {
    localStorage.setItem(KEY, '["x",3,"y"]');
    expect(getRecentCommands()).toEqual(["x", "y"]);
    recordCommand("z");
    expect(localStorage.getItem(KEY)).toBe('["z","x","y"]');
  });

  test("runCommand records a known command and skips an unknown one", () => {
    createClientRuntime([], { "test.go": () => {} });
    runCommand("nope");
    runCommand("test.go");
    expect(getRecentCommands()).toEqual(["test.go"]);
  });
});
