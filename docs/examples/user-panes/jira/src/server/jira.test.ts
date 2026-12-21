import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { JiraConfig } from "../shared/config.ts";
import { issueApiUrl, type JiraSite, paneDirOf, paneEnvOf, searchUrl, siteOf } from "./jira.ts";

const site: JiraSite = {
  baseUrl: "https://example.atlassian.net",
  email: "me@example.com",
  token: "secret",
  maxResults: 25,
};

const config: JiraConfig = {
  baseUrl: "https://example.atlassian.net/",
  email: "me@example.com",
  apiTokenEnv: "JIRA_API_TOKEN",
  maxResults: 50,
  columns: ["summary", "status"],
  savedQueries: [],
  detailFields: [],
  customFields: [],
};

describe("request urls", () => {
  test("search uses the search/jql endpoint with the JQL and page token", () => {
    const url = searchUrl(site, "project = PROJ AND status = Open", "abc");
    expect(url.pathname).toBe("/rest/api/3/search/jql");
    expect(url.searchParams.get("jql")).toBe("project = PROJ AND status = Open");
    expect(url.searchParams.get("maxResults")).toBe("25");
    expect(url.searchParams.get("nextPageToken")).toBe("abc");
  });

  test("search without a page token sends none", () => {
    expect(searchUrl(site, "project = PROJ").searchParams.has("nextPageToken")).toBe(false);
  });

  test("an issue is read by its key", () => {
    expect(issueApiUrl(site, "PROJ-12").pathname).toBe("/rest/api/3/issue/PROJ-12");
  });
});

describe("paneDirOf", () => {
  test("reads the folder the loader names", () => {
    expect(paneDirOf({ PANE_ADE_PANE_DIR: "/panes/jira" })).toBe("/panes/jira");
  });

  test("refuses to guess when the loader named no folder", () => {
    expect(() => paneDirOf({})).toThrow("PANE_ADE_PANE_DIR is unset");
    expect(() => paneDirOf({ PANE_ADE_PANE_DIR: "" })).toThrow("PANE_ADE_PANE_DIR is unset");
  });
});

describe("paneEnvOf", () => {
  // A fresh pane folder per test, so no `.env` leaks between them.
  const withFolder = (file: string | undefined, body: (dir: string) => void) => {
    const dir = mkdtempSync(join(tmpdir(), "jira-env-"));
    try {
      if (file !== undefined) writeFileSync(join(dir, ".env"), file);
      body(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };

  test("reads the token from the pane folder's .env file", () => {
    withFolder("JIRA_API_TOKEN=from-file\n", (dir) => {
      expect(siteOf(config, paneEnvOf(join(dir, ".env"), {})).token).toBe("from-file");
    });
  });

  test("the shell's variables win over the .env file", () => {
    withFolder("JIRA_API_TOKEN=from-file\n", (dir) => {
      expect(
        siteOf(config, paneEnvOf(join(dir, ".env"), { JIRA_API_TOKEN: "from-shell" })).token,
      ).toBe("from-shell");
    });
  });

  test("a missing .env file adds nothing", () => {
    withFolder(undefined, (dir) => {
      expect(paneEnvOf(join(dir, ".env"), { A: "1" })).toEqual({ A: "1" });
    });
  });

  test("an unreadable .env file names the file instead of failing raw", () => {
    withFolder(undefined, (dir) => {
      mkdirSync(join(dir, ".env"));
      expect(() => paneEnvOf(join(dir, ".env"), {})).toThrow(
        "Cannot read the Jira pane's .env file",
      );
    });
  });

  test("the .env file takes quoted values and skips comments", () => {
    withFolder('# jira\nJIRA_API_TOKEN="tok with space"\n', (dir) => {
      expect(paneEnvOf(join(dir, ".env"), {}).JIRA_API_TOKEN).toBe("tok with space");
    });
  });
});

describe("siteOf", () => {
  test("reads the token from the named environment variable and trims the base url", () => {
    const resolved = siteOf(config, { JIRA_API_TOKEN: "tok" });
    expect(resolved.baseUrl).toBe("https://example.atlassian.net");
    expect(resolved.token).toBe("tok");
  });

  test("refuses to start without the token", () => {
    expect(() => siteOf(config, {})).toThrow("Set JIRA_API_TOKEN");
  });

  test("the missing-token error names the .env file it checked", () => {
    expect(() => siteOf(config, {}, "/panes/jira/.env")).toThrow(
      "Set JIRA_API_TOKEN to a Jira API token in the shell or in the pane's .env file (checked /panes/jira/.env).",
    );
  });

  test("names the missing site fields instead of failing at startup", () => {
    expect(() => siteOf({ ...config, baseUrl: undefined }, { JIRA_API_TOKEN: "tok" })).toThrow(
      "Set baseUrl and email",
    );
  });
});
