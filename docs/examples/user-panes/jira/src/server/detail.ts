import { z } from "zod";
import {
  DETAIL_FIELD_LABEL,
  type DetailFieldName,
  JIRA_FIELD_ID,
} from "../shared/detail-fields.ts";
import type { DetailEntry } from "../shared/methods.ts";
import { adfToMarkdown } from "./adf.ts";

const named = z.object({ name: z.string() });
const issueRef = z.object({
  key: z.string(),
  fields: z.object({ summary: z.string(), status: named.optional() }),
});

// The status of a linked issue, or null when Jira did not send one.
const statusOf = (issue: z.infer<typeof issueRef>): string | null =>
  issue.fields.status?.name ?? null;

// The shape of each optional Jira field. A value that does not match is left out of the view.
const shapes = {
  labels: z.array(z.string()),
  components: z.array(named),
  fixVersions: z.array(named),
  parent: issueRef,
  subtasks: z.array(issueRef),
  issueLinks: z.array(
    z.object({
      type: z.object({ inward: z.string(), outward: z.string() }),
      inwardIssue: issueRef.optional(),
      outwardIssue: issueRef.optional(),
    }),
  ),
  resolution: named.nullable(),
  duedate: z.string().nullable(),
  timetracking: z.object({
    timeSpent: z.string().optional(),
    remainingEstimate: z.string().optional(),
  }),
  watches: z.object({ watchCount: z.number() }),
  votes: z.object({ votes: z.number() }),
} as const;

function read<K extends keyof typeof shapes>(
  name: K,
  value: unknown,
): z.infer<(typeof shapes)[K]> | undefined {
  const parsed = shapes[name].safeParse(value);
  return parsed.success ? (parsed.data as z.infer<(typeof shapes)[K]>) : undefined;
}

function tags(label: string, values: readonly string[] | undefined): DetailEntry | null {
  return values && values.length > 0 ? { kind: "tags", label, values: [...values] } : null;
}

function text(label: string, value: string | undefined): DetailEntry | null {
  return value ? { kind: "text", label, value } : null;
}

function links(
  label: string,
  items: { key: string; summary: string; status: string | null; relation: string | null }[],
): DetailEntry | null {
  return items.length > 0 ? { kind: "links", label, links: items } : null;
}

/** The entry one optional field shows, or null when it has nothing to show. */
function formatOne(name: DetailFieldName, value: unknown): DetailEntry | null {
  const label = DETAIL_FIELD_LABEL[name];
  switch (name) {
    case "labels":
      return tags(label, read("labels", value));
    case "components":
      return tags(
        label,
        read("components", value)?.map((item) => item.name),
      );
    case "fixVersions":
      return tags(
        label,
        read("fixVersions", value)?.map((item) => item.name),
      );
    case "parent": {
      const parent = read("parent", value);
      return links(
        label,
        parent
          ? [
              {
                key: parent.key,
                summary: parent.fields.summary,
                status: statusOf(parent),
                relation: null,
              },
            ]
          : [],
      );
    }
    case "subtasks":
      return links(
        label,
        (read("subtasks", value) ?? []).map((issue) => ({
          key: issue.key,
          summary: issue.fields.summary,
          status: statusOf(issue),
          relation: null,
        })),
      );
    case "issueLinks":
      return links(
        label,
        (read("issueLinks", value) ?? []).flatMap((link) => {
          const outward = link.outwardIssue;
          if (outward) {
            return [
              {
                key: outward.key,
                summary: outward.fields.summary,
                status: statusOf(outward),
                relation: link.type.outward,
              },
            ];
          }
          const inward = link.inwardIssue;
          if (inward) {
            return [
              {
                key: inward.key,
                summary: inward.fields.summary,
                status: statusOf(inward),
                relation: link.type.inward,
              },
            ];
          }
          return [];
        }),
      );
    case "resolution": {
      const parsed = read("resolution", value);
      return parsed === undefined ? null : text(label, parsed?.name ?? "Unresolved");
    }
    case "duedate":
      return text(label, read("duedate", value) ?? undefined);
    case "environment": {
      // Jira's v3 API gives the environment as an ADF document; a plain string is shown as it is.
      const markdown =
        typeof value === "string"
          ? value
          : value === undefined || value === null
            ? ""
            : adfToMarkdown(value);
      return markdown === "" ? null : { kind: "markdown", label, value: markdown };
    }
    case "timetracking": {
      const time = read("timetracking", value);
      const parts = [
        time?.remainingEstimate ? `${time.remainingEstimate} remaining` : null,
        time?.timeSpent ? `${time.timeSpent} spent` : null,
      ].filter((part): part is string => part !== null);
      return text(label, parts.length > 0 ? parts.join(", ") : undefined);
    }
    case "watches": {
      const watches = read("watches", value);
      return watches ? text(label, String(watches.watchCount)) : null;
    }
    case "votes": {
      const votes = read("votes", value);
      return votes ? text(label, String(votes.votes)) : null;
    }
  }
}

/** The formatted entries of the asked-for fields, in the order they are asked for. */
export function formatDetails(
  rawFields: Readonly<Record<string, unknown>>,
  names: readonly DetailFieldName[],
): DetailEntry[] {
  const entries: DetailEntry[] = [];
  for (const name of names) {
    const entry = formatOne(name, rawFields[JIRA_FIELD_ID[name]]);
    if (entry) entries.push(entry);
  }
  return entries;
}

/**
 * A custom field, whose value Jira shapes per field: text, a number, a list of options, a user,
 * or a rich text document. Its label is the one the config gives. Null when the value is empty.
 */
export function formatCustom(label: string, value: unknown): DetailEntry | null {
  if (value === null || value === undefined || value === "") return null;
  if (typeof value === "string") return { kind: "text", label, value };
  if (typeof value === "number" || typeof value === "boolean") {
    return { kind: "text", label, value: String(value) };
  }
  if (Array.isArray(value)) {
    const names = value.map(optionName).filter((name): name is string => name !== null);
    if (names.length === 0) return null;
    return { kind: "tags", label, values: names };
  }
  if (typeof value === "object") {
    const record = value as Record<string, unknown>;
    if (record.type === "doc") {
      const markdown = adfToMarkdown(value);
      return markdown === "" ? null : { kind: "markdown", label, value: markdown };
    }
    const name = optionName(value);
    return name === null ? null : { kind: "text", label, value: name };
  }
  return null;
}

// The readable name of one option, user or plain string value Jira gives a field.
function optionName(value: unknown): string | null {
  if (typeof value === "string") return value === "" ? null : value;
  if (typeof value !== "object" || value === null) return null;
  const record = value as Record<string, unknown>;
  for (const key of ["value", "name", "displayName"]) {
    const found = record[key];
    if (typeof found === "string" && found !== "") return found;
  }
  return null;
}
