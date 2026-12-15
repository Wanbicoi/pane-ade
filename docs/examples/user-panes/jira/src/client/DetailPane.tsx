import { Badge, Markdown } from "@pane-ade/ui";
import { type ComponentProps, type ReactElement, useEffect, useMemo, useState } from "react";
import type { Attachment, DetailEntry, IssueDetail } from "../shared/methods.ts";
import { AttachmentTable } from "./AttachmentTable.tsx";
import { absent, api, errorMessage } from "./api.ts";
import { DetailPaneIdContext } from "./detail-pane-id.ts";
import { InlineMedia } from "./InlineMedia.tsx";
import { RelatedIssues } from "./RelatedIssues.tsx";

type Detail =
  | { state: "loading" }
  | { state: "error"; message: string }
  | { state: "ready"; issue: IssueDetail };

/** One issue, fetched once for its key. The parent gives a new key a new pane. */
function useIssue(key: string): Detail {
  const [detail, setDetail] = useState<Detail>({ state: "loading" });
  useEffect(() => {
    let live = true;
    api.call("issue", { key }).then(
      (issue) => {
        if (live) setDetail({ state: "ready", issue });
      },
      (cause: unknown) => {
        if (live) setDetail({ state: "error", message: errorMessage(cause) });
      },
    );
    return () => {
      live = false;
    };
  }, [key]);
  return detail;
}

interface FieldProps {
  label: string;
  value: string | undefined;
}

function Field({ label, value }: FieldProps): ReactElement | null {
  if (value === undefined || value === "") return null;
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

type MarkdownComponents = NonNullable<ComponentProps<typeof Markdown>["components"]>;

// The description writes an image or video as `attachment/<id>` (see the server's adfToMarkdown);
// each one shows from the pane's attachment URL, as an image or as a video by its type.
function descriptionComponents(attachments: readonly Attachment[]): MarkdownComponents {
  return {
    img({ src }) {
      const id = /^attachment\/(\d+)$/.exec(src ?? "")?.[1];
      const file = attachments.find((attachment) => attachment.id === id);
      return file === undefined ? null : <InlineMedia file={file} />;
    },
  };
}

type LinksEntry = Extract<DetailEntry, { kind: "links" }>;
type FieldEntry = Exclude<DetailEntry, { kind: "links" }>;

const isLinks = (entry: DetailEntry): entry is LinksEntry => entry.kind === "links";
const isField = (entry: DetailEntry): entry is FieldEntry => entry.kind !== "links";

/** One optional field, as the row its kind calls for. Related issues show as tables instead. */
function DetailRow({ entry }: { entry: FieldEntry }): ReactElement {
  switch (entry.kind) {
    case "text":
      return <Field label={entry.label} value={entry.value} />;
    case "markdown":
      return (
        <div>
          <dt>{entry.label}</dt>
          <dd>
            <Markdown content={entry.value} path={null} />
          </dd>
        </div>
      );
    case "tags":
      return (
        <div>
          <dt>{entry.label}</dt>
          <dd>
            {entry.values.map((value) => (
              <Badge key={value} variant="neutral">
                {value}
              </Badge>
            ))}
          </dd>
        </div>
      );
    default: {
      const unreachable: never = entry;
      return unreachable;
    }
  }
}

interface IssueBodyProps {
  issue: IssueDetail;
}

function IssueBody({ issue }: IssueBodyProps): ReactElement {
  // Markdown memoises its renderer map on `components`, so a new object each render would rebuild
  // every renderer and remount the inline images and videos (a playing video would restart).
  const components = useMemo(() => descriptionComponents(issue.attachments), [issue.attachments]);
  return (
    <article data-pane-ade-slot="jira-issue">
      <header>
        <span data-pane-ade-slot="jira-key">{issue.key}</span>
        <h2 data-pane-ade-slot="jira-summary">{issue.summary}</h2>
      </header>
      <dl data-pane-ade-slot="jira-meta">
        <Field label="Type" value={issue.issueType} />
        <Field label="Status" value={issue.status} />
        <Field label="Priority" value={absent(issue.priority)} />
        <Field label="Assignee" value={absent(issue.assignee)} />
        <Field label="Reporter" value={absent(issue.reporter)} />
        <Field label="Created" value={new Date(issue.created).toLocaleString()} />
        <Field label="Updated" value={new Date(issue.updated).toLocaleString()} />
        <Field label="Comments" value={String(issue.comments)} />
        {issue.details.filter(isField).map((entry) => (
          <DetailRow key={entry.label} entry={entry} />
        ))}
        <Field
          label="Labels"
          value={issue.labels.length === 0 ? undefined : issue.labels.join(", ")}
        />
      </dl>
      <RelatedIssues entries={issue.details.filter(isLinks)} />
      <div data-pane-ade-slot="jira-description">
        {issue.description === "" ? (
          "No description."
        ) : (
          <Markdown content={issue.description} path={null} components={components} />
        )}
      </div>
      <AttachmentTable attachments={issue.attachments} />
      <a href={issue.url} target="_blank" rel="noreferrer">
        Open in Jira
      </a>
    </article>
  );
}

export interface DetailPaneProps {
  issueKey: string;
  paneId: string;
}

/** The detail view of one issue, keyed by its key so a new key starts a fresh fetch. */
export function DetailPane({ issueKey, paneId }: DetailPaneProps): ReactElement {
  const detail = useIssue(issueKey);
  if (detail.state === "loading") return <p data-pane-ade-slot="jira-loading">Loading…</p>;
  if (detail.state === "error") {
    return (
      <p role="alert" data-pane-ade-slot="jira-error">
        {detail.message}
      </p>
    );
  }
  return (
    <DetailPaneIdContext.Provider value={paneId}>
      <IssueBody issue={detail.issue} />
    </DetailPaneIdContext.Provider>
  );
}
