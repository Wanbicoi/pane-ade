import { describe, expect, test } from "bun:test";
import { attachmentIdOf, attachmentUrl } from "./attachment-route.ts";

describe("the attachment route", () => {
  test("the URL the browser loads names the attachment under the pane's HTTP root", () => {
    expect(attachmentUrl("303617")).toBe("/api/user-panes/jira/http/attachment/303617");
  });

  test("the server reads the id back from the path below its HTTP root", () => {
    expect(attachmentIdOf("/attachment/303617")).toBe("303617");
  });

  test("any other path is not an attachment", () => {
    expect(attachmentIdOf("/attachment/../secrets")).toBeUndefined();
    expect(attachmentIdOf("/attachment/12/x")).toBeUndefined();
    expect(attachmentIdOf("/other")).toBeUndefined();
  });
});
