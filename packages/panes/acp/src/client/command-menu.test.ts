import { describe, expect, test } from "bun:test";
import type { AcpCommand } from "../shared/index.ts";
import { matchingCommands } from "./command-menu.ts";

const commands: AcpCommand[] = [
  { name: "compact", kind: "command", description: "" },
  { name: "context", kind: "command", description: "" },
  { name: "code-review", kind: "command", description: "" },
  { name: "recompact", kind: "command", description: "" },
];

const names = (draft: string) => matchingCommands(draft, commands).map((command) => command.name);

describe("matchingCommands", () => {
  test("a lone slash matches everything in the agent's order", () => {
    expect(names("/")).toEqual(["compact", "context", "code-review", "recompact"]);
  });

  test("names that begin with the word come before names that only contain it", () => {
    expect(names("/co")).toEqual(["compact", "context", "code-review", "recompact"]);
    expect(names("/compact")).toEqual(["compact", "recompact"]);
  });

  test("the match ignores case", () => {
    expect(names("/COM")).toEqual(["compact", "recompact"]);
  });

  test("a word that is a complete name and nothing else matches leaves nothing to complete", () => {
    expect(names("/code-review")).toEqual([]);
  });

  test("anything but one `/word` is just text", () => {
    expect(names("hello")).toEqual([]);
    expect(names("/compact now")).toEqual([]);
    expect(names(" /co")).toEqual([]);
    expect(names("")).toEqual([]);
  });
});
