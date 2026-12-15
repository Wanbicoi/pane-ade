import { describe, expect, test } from "bun:test";
import { formatCustom, formatDetails } from "./detail.ts";

const raw = {
  labels: ["ops", "urgent"],
  components: [{ name: "Staging" }, { name: "Mass request" }],
  fixVersions: [],
  parent: { key: "SJS-1", fields: { summary: "Epic" } },
  subtasks: [{ key: "SJS-2767", fields: { summary: "Child" } }],
  issuelinks: [
    {
      type: { inward: "is blocked by", outward: "blocks" },
      outwardIssue: { key: "SJS-9", fields: { summary: "Next" } },
    },
    {
      type: { inward: "is blocked by", outward: "blocks" },
      inwardIssue: { key: "SJS-8", fields: { summary: "Prev" } },
    },
  ],
  resolution: null,
  duedate: "2026-12-05",
  environment: {
    type: "doc",
    version: 1,
    content: [{ type: "paragraph", content: [{ type: "text", text: "QAS" }] }],
  },
  timetracking: { timeSpent: "0.5h", remainingEstimate: "2h" },
  watches: { watchCount: 2 },
  votes: { votes: 0 },
};

describe("formatDetails", () => {
  test("formats each kind in the order the names are asked for", () => {
    const entries = formatDetails(raw, [
      "labels",
      "components",
      "parent",
      "subtasks",
      "issueLinks",
      "resolution",
      "duedate",
      "environment",
      "timetracking",
      "watches",
      "votes",
    ]);
    expect(entries).toEqual([
      { kind: "tags", label: "Labels", values: ["ops", "urgent"] },
      { kind: "tags", label: "Components", values: ["Staging", "Mass request"] },
      {
        kind: "links",
        label: "Parent",
        links: [{ key: "SJS-1", summary: "Epic", status: null, relation: null }],
      },
      {
        kind: "links",
        label: "Sub-tasks",
        links: [{ key: "SJS-2767", summary: "Child", status: null, relation: null }],
      },
      {
        kind: "links",
        label: "Issue links",
        links: [
          { key: "SJS-9", summary: "Next", status: null, relation: "blocks" },
          { key: "SJS-8", summary: "Prev", status: null, relation: "is blocked by" },
        ],
      },
      { kind: "text", label: "Resolution", value: "Unresolved" },
      { kind: "text", label: "Due", value: "2026-12-05" },
      { kind: "markdown", label: "Environment", value: "QAS" },
      { kind: "text", label: "Time", value: "2h remaining, 0.5h spent" },
      { kind: "text", label: "Watchers", value: "2" },
      { kind: "text", label: "Votes", value: "0" },
    ]);
  });

  test("leaves out an empty field, and a field the response did not return", () => {
    expect(formatDetails(raw, ["fixVersions", "parent"]).map((entry) => entry.label)).toEqual([
      "Parent",
    ]);
    expect(formatDetails({}, ["labels", "resolution", "duedate"])).toEqual([]);
  });

  test("leaves out a value of an unexpected shape rather than failing the view", () => {
    expect(
      formatDetails({ labels: "not a list", watches: { watchCount: "two" } }, [
        "labels",
        "watches",
      ]),
    ).toEqual([]);
  });

  test("shows a resolved issue with its resolution name", () => {
    expect(formatDetails({ resolution: { name: "Done" } }, ["resolution"])).toEqual([
      { kind: "text", label: "Resolution", value: "Done" },
    ]);
  });

  test("shows a plain string environment as it is", () => {
    expect(formatDetails({ environment: "Windows 11" }, ["environment"])).toEqual([
      { kind: "markdown", label: "Environment", value: "Windows 11" },
    ]);
  });
});

describe("formatCustom", () => {
  test("shows text, numbers and booleans as text under the given label", () => {
    expect(formatCustom("Team", "Platform")).toEqual({
      kind: "text",
      label: "Team",
      value: "Platform",
    });
    expect(formatCustom("Points", 5)).toEqual({ kind: "text", label: "Points", value: "5" });
    expect(formatCustom("Blocked", false)).toEqual({
      kind: "text",
      label: "Blocked",
      value: "false",
    });
  });

  test("shows an option list as tags, from each option's value", () => {
    expect(formatCustom("Systems", [{ value: "All" }, { value: "Staging" }])).toEqual({
      kind: "tags",
      label: "Systems",
      values: ["All", "Staging"],
    });
  });

  test("shows a single option or a user by its name", () => {
    expect(formatCustom("Epic", { value: "Epic A" })).toEqual({
      kind: "text",
      label: "Epic",
      value: "Epic A",
    });
    expect(formatCustom("Owner", { displayName: "Troy Hoang" })).toEqual({
      kind: "text",
      label: "Owner",
      value: "Troy Hoang",
    });
  });

  test("shows a rich text document as markdown", () => {
    const doc = {
      type: "doc",
      version: 1,
      content: [{ type: "paragraph", content: [{ type: "text", text: "Notes" }] }],
    };
    expect(formatCustom("Notes", doc)).toEqual({
      kind: "markdown",
      label: "Notes",
      value: "Notes",
    });
  });

  test("leaves out a value of a shape it does not know", () => {
    expect(formatCustom("Odd", { unknown: { nested: true } })).toBeNull();
  });

  test("keeps the text of a node that has no attributes", () => {
    const doc = {
      type: "doc",
      version: 1,
      content: [{ type: "heading", content: [{ type: "text", text: "Heading" }] }],
    };
    expect(formatCustom("Notes", doc)).toEqual({
      kind: "markdown",
      label: "Notes",
      value: "# Heading",
    });
  });

  test("leaves out an empty value", () => {
    expect(formatCustom("Team", null)).toBeNull();
    expect(formatCustom("Team", "")).toBeNull();
    expect(formatCustom("Systems", [])).toBeNull();
  });
});
