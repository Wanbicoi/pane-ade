import { describe, expect, test } from "bun:test";
import type { JiraConfig } from "../shared/config.ts";
import { savedQueriesOf } from "./saved-queries.ts";

const config: JiraConfig = {
  apiTokenEnv: "JIRA_API_TOKEN",
  maxResults: 50,
  columns: ["summary", "status"],
  savedQueries: [
    { name: "Mine", jql: "assignee = currentUser()" },
    { name: "Team", jql: "project = PROJ", columns: ["updated", "assignee"] },
  ],
  detailFields: [],
  customFields: [],
};

describe("saved queries", () => {
  test("a query without its own columns shows the default columns", () => {
    expect(savedQueriesOf(config).queries[0]).toEqual({
      name: "Mine",
      jql: "assignee = currentUser()",
      columns: ["summary", "status"],
    });
  });

  test("a query with its own columns keeps them, in the order written", () => {
    expect(savedQueriesOf(config).queries[1]?.columns).toEqual(["updated", "assignee"]);
  });

  test("the default columns are returned for a custom search", () => {
    expect(savedQueriesOf(config).columns).toEqual(["summary", "status"]);
  });
});
