import { expect, test } from "bun:test";
import { folderName } from "./workspace.ts";

test("names a workspace after its last segment, which may hold a backslash", () => {
  expect(folderName("/home/me/project/")).toBe("project");
  expect(folderName("/home/me/a\\b")).toBe("a\\b");
  expect(folderName("/")).toBe("/");
});

test("names a Windows workspace after its last segment, whichever separator it has", () => {
  expect(folderName("C:/Users/me/proj")).toBe("proj");
  expect(folderName("C:\\Users\\me\\proj")).toBe("proj");
  expect(folderName("C:\\Users\\me\\proj\\")).toBe("proj");
});
