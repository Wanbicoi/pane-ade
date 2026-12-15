import { describe, expect, test } from "bun:test";
import { mentionLabel, typedMentionStart, usedMentions } from "./mention.ts";

describe("mentionLabel", () => {
  test("a file inside the workspace is named from its root", () => {
    expect(mentionLabel("/w/src/a.ts", "/w")).toBe("src/a.ts");
    expect(mentionLabel("/w/src/a.ts", "/w/")).toBe("src/a.ts");
  });

  test("a file outside the root, a sibling of its name, or with no root keeps its whole path", () => {
    expect(mentionLabel("/other/a.ts", "/w")).toBe("/other/a.ts");
    expect(mentionLabel("/w-two/a.ts", "/w")).toBe("/w-two/a.ts");
    expect(mentionLabel("/w/a.ts", undefined)).toBe("/w/a.ts");
  });
});

describe("typedMentionStart", () => {
  test("an @ typed at the start or after a space starts a mention", () => {
    expect(typedMentionStart("", "@")).toBe(true);
    expect(typedMentionStart("look at ", "look at @")).toBe(true);
    expect(typedMentionStart("a\n", "a\n@")).toBe(true);
  });

  test("an @ inside a word, a paste and a deletion do not", () => {
    expect(typedMentionStart("mail me", "mail me@")).toBe(false);
    expect(typedMentionStart("", "text@")).toBe(false);
    expect(typedMentionStart("a ", "a @b")).toBe(false);
    expect(typedMentionStart("a @", "a ")).toBe(false);
  });
});

describe("usedMentions", () => {
  const mentions = [
    { path: "/w/a.ts", label: "a.ts" },
    { path: "/w/b.ts", label: "b.ts" },
    { path: "/w/a.ts", label: "a.ts" },
  ];

  test("only the files the text still names, each once", () => {
    expect(usedMentions("compare @a.ts and @a.ts", mentions)).toEqual(["/w/a.ts"]);
    expect(usedMentions("only @b.ts", mentions)).toEqual(["/w/b.ts"]);
    expect(usedMentions("none", mentions)).toEqual([]);
  });
});
