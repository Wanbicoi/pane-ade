import { describe, expect, test } from "bun:test";
import { markdownConfigSchema } from "./markdown-config.ts";

describe("markdown config", () => {
  test("an empty section opens file links beside the markdown", () => {
    expect(markdownConfigSchema.parse({}).fileLinks.placement).toBe("split");
  });

  test("the follow placement is accepted", () => {
    const parsed = markdownConfigSchema.parse({ fileLinks: { placement: "follow" } });
    expect(parsed.fileLinks.placement).toBe("follow");
  });

  test("an unknown placement is refused", () => {
    expect(markdownConfigSchema.safeParse({ fileLinks: { placement: "tab" } }).success).toBe(false);
  });
});
