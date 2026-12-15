import type { JiraConfig } from "../shared/config.ts";
import type { SavedQueryList } from "../shared/methods.ts";

/** The saved queries in the order the config writes them, each with the columns it shows. */
export function savedQueriesOf(config: JiraConfig): SavedQueryList {
  return {
    columns: config.columns,
    queries: config.savedQueries.map((query) => ({
      name: query.name,
      jql: query.jql,
      columns: query.columns ?? config.columns,
    })),
  };
}
