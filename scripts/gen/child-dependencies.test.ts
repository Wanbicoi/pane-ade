import { expect, test } from "bun:test";
import { missingChildDependencies } from "./child-dependencies.ts";

const panes = [
  { pkg: "@pane-ade/panes-git", hasChild: true },
  { pkg: "@pane-ade/panes-media", hasChild: false },
  { pkg: "@pane-ade/panes-new", hasChild: true },
];

test("names a pane with a child that the program does not depend on", () => {
  expect(missingChildDependencies(panes, { "@pane-ade/panes-git": "workspace:*" })).toEqual([
    "@pane-ade/panes-new",
  ]);
});

test("a pane without a child needs no dependency", () => {
  const all = { "@pane-ade/panes-git": "1", "@pane-ade/panes-new": "1" };
  expect(missingChildDependencies(panes, all)).toEqual([]);
});

test("no dependencies at all misses every pane with a child", () => {
  expect(missingChildDependencies(panes, undefined)).toHaveLength(2);
});
