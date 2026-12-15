import { describe, expect, test } from "bun:test";
import { OSC_7501_REPLY, Osc7501Filter } from "./osc7501.ts";

const b64 = (value: string): string => Buffer.from(value, "utf8").toString("base64");

function parsePayload(payload: string) {
  const filter = new Osc7501Filter();
  const { events } = filter.push(`\x1b]7501;${payload}\x07`);
  return events.reports[0] ?? null;
}

describe("parseOsc7501Payload", () => {
  test("parses state, app, and progress", () => {
    expect(parsePayload("state=working:app=claude:progress=42")).toEqual({
      state: "working",
      app: "claude",
      progress: 42,
    });
  });

  test("parses a blocked report with a kind and nested id", () => {
    expect(parsePayload("state=blocked:kind=permission:id=task-1/step-2")).toEqual({
      state: "blocked",
      id: "task-1/step-2",
      kind: "permission",
    });
  });

  test("parses decoded title and message values", () => {
    expect(parsePayload(`state=done:title=${b64("Finished")}:msg=${b64("All good")}`)).toEqual({
      state: "done",
      title: "Finished",
      msg: "All good",
    });
  });

  test("parses the clear state", () => {
    expect(parsePayload("state=clear")).toEqual({ state: "clear" });
  });

  test("skips malformed pairs but keeps the rest", () => {
    expect(parsePayload("garbage:state=working:broken:app=codex")).toEqual({
      state: "working",
      app: "codex",
    });
  });

  test("rejects missing or unknown states", () => {
    expect(parsePayload("")).toBeNull();
    expect(parsePayload("id=x")).toBeNull();
    expect(parsePayload("state=bogus")).toBeNull();
  });

  test("drops a kind that is not in the published schema", () => {
    expect(parsePayload("state=blocked:kind=bogus")).toEqual({ state: "blocked" });
    expect(parsePayload("state=working:kind=permission")).toEqual({ state: "working" });
  });

  test("rejects malformed ids instead of falling back to the root record", () => {
    expect(parsePayload("state=working:id=")).toBeNull();
    expect(parsePayload("state=working:id=a/a/a/a/a/a/a/a/a")).toBeNull();
    expect(parsePayload(`state=working:id=${"a".repeat(33)}`)).toBeNull();
  });

  test("rejects undecodable or control-character text", () => {
    expect(parsePayload(`state=working:title=${b64("\u0000")}`)).toBeNull();
    expect(parsePayload(`state=working:msg=${b64("\u001b")}`)).toBeNull();
    expect(parsePayload(`state=working:title=${b64("x".repeat(200))}`)).toBeNull();
  });

  test("ignores out-of-context or out-of-range optional fields", () => {
    expect(parsePayload("state=working:kind=permission")).toEqual({ state: "working" });
    expect(parsePayload("state=done:progress=50")).toEqual({ state: "done" });
    expect(parsePayload("state=working:progress=101")).toEqual({ state: "working" });
    expect(parsePayload("state=blocked:progress=0")).toEqual({
      state: "blocked",
      progress: 0,
    });
    expect(parsePayload("state=working:app=my app")).toEqual({ state: "working" });
    expect(parsePayload(`state=working:app=${"a".repeat(33)}`)).toEqual({
      state: "working",
    });
  });
});

describe("Osc7501Filter", () => {
  test("strips a complete report from the clean stream", () => {
    const filter = new Osc7501Filter();
    const { clean, events } = filter.push("abc\x1b]7501;state=done\x1b\\def");
    expect(clean).toBe("abcdef");
    expect(events.reports).toEqual([{ state: "done" }]);
  });

  test("strips invalid 7501 sequences without emitting reports", () => {
    const filter = new Osc7501Filter();
    const { clean, events } = filter.push("a\x1b]7501;state=bogus\x07b");
    expect(clean).toBe("ab");
    expect(events.reports).toEqual([]);
  });

  test("holds a sequence split across chunks and resumes cleanly", () => {
    const filter = new Osc7501Filter();
    const first = filter.push("hello \x1b]7501;state=wor");
    expect(first.clean).toBe("hello ");
    expect(first.events.reports).toEqual([]);

    const second = filter.push("king\x07 world");
    expect(second.clean).toBe(" world");
    expect(second.events.reports).toEqual([{ state: "working" }]);
  });

  test("handles a terminator split across chunks", () => {
    const filter = new Osc7501Filter();
    const first = filter.push("x\x1b]7501;state=done\x1b");
    expect(first.clean).toBe("x");

    const second = filter.push("\\y");
    expect(second.clean).toBe("y");
    expect(second.events.reports).toEqual([{ state: "done" }]);
  });

  test("handles a lone trailing ESC", () => {
    const filter = new Osc7501Filter();
    expect(filter.push("text\x1b").clean).toBe("text");
    const next = filter.push("]7501;state=idle\x07more");
    expect(next.clean).toBe("more");
    expect(next.events.reports).toEqual([{ state: "idle" }]);
  });

  test("reports capability queries and strips them", () => {
    const filter = new Osc7501Filter();
    const { clean, events } = filter.push("a\x1b]7501;?\x07b");
    expect(clean).toBe("ab");
    expect(events.query).toBe(true);
    expect(events.reports).toEqual([]);
    expect(OSC_7501_REPLY).toContain("states=idle,working,done,blocked,error");
    expect(OSC_7501_REPLY).toContain("kinds=permission,question,auth");
  });

  test("forwards OSC 133 prompt marks and flags the A marker", () => {
    const filter = new Osc7501Filter();
    const prompt = filter.push("$ \x1b]133;A\x07");
    expect(prompt.clean).toBe("$ \x1b]133;A\x07");
    expect(prompt.events.prompt).toBe(true);

    const command = filter.push("\x1b]133;B\x07");
    expect(command.clean).toBe("\x1b]133;B\x07");
    expect(command.events.prompt).toBe(false);
  });

  test("forwards RIS but flags a full reset", () => {
    const filter = new Osc7501Filter();
    const { clean, events } = filter.push("a\x1bcb");
    expect(clean).toBe("a\x1bcb");
    expect(events.fullReset).toBe(true);

    const split = new Osc7501Filter();
    expect(split.push("\x1b").clean).toBe("");
    const reset = split.push("c");
    expect(reset.clean).toBe("\x1bc");
    expect(reset.events.fullReset).toBe(true);
  });

  test("passes unrelated OSC sequences through untouched", () => {
    const filter = new Osc7501Filter();
    const { clean, events } = filter.push("\x1b]0;window title\x07");
    expect(clean).toBe("\x1b]0;window title\x07");
    expect(events).toEqual({ reports: [], query: false, prompt: false, fullReset: false });
  });
});
