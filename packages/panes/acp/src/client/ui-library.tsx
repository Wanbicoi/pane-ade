import {
  type ComponentRenderer,
  createLibrary,
  FormNameContext,
  useFormName,
  useGetFieldValue,
  useSetFieldValue,
  useTriggerAction,
} from "@openuidev/react-lang";
import { isAbsoluteWirePath, resolveWirePath } from "@pane-ade/sdk";
import { Badge, type BadgeVariant, Button, reportError } from "@pane-ade/ui";
import {
  type KeyboardEvent,
  lazy,
  type ReactElement,
  type ReactNode,
  Suspense,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import type { z } from "zod";
import type { AcpQuestionField } from "../shared/index.ts";
import { UI_PARTS, UI_ROOT } from "../shared/ui-catalog.ts";
import { AgentImage } from "./AgentImage.tsx";
import { AgentMarkdown } from "./AgentMarkdown.tsx";
import { CardEntryId, CardLabels, labelKey } from "./card-labels.ts";
import { DisclosureRow } from "./DisclosureRow.tsx";
import { AgentLinkContext } from "./link-context.ts";
import { type QuestionAnswer, QuestionField } from "./QuestionField.tsx";

type Parts = typeof UI_PARTS;
type Renderers = { [Name in keyof Parts]: ComponentRenderer<z.infer<Parts[Name]["props"]>> };
type Tone = "neutral" | "good" | "warn" | "bad";

const TONE_BADGE: Record<Tone, BadgeVariant> = {
  neutral: "neutral",
  good: "success",
  warn: "warning",
  bad: "danger",
};

const BUTTON_VARIANT = { primary: "primary", secondary: "outline", danger: "destructive" } as const;

/** A field of a card's form, drawn as the same field the agent's questions use. */
function fieldOf(name: string, label: string): AcpQuestionField {
  return { key: name, label, kind: "text", numeric: false, options: [], required: false };
}

function textField(name: string, label: string, placeholder: string | undefined): AcpQuestionField {
  return {
    ...fieldOf(name, label),
    ...(placeholder === undefined ? {} : { description: placeholder }),
  };
}

const isAnswer = (value: unknown): value is QuestionAnswer =>
  typeof value === "string" ||
  typeof value === "boolean" ||
  (Array.isArray(value) && value.every((one) => typeof one === "string"));

interface CardFieldProps {
  name: string;
  field: AcpQuestionField;
}

/** A form field whose answer the card's form keeps, so a button's click sends it. */
function CardField({ name, field }: CardFieldProps): ReactElement {
  const form = useFormName();
  const get = useGetFieldValue();
  const set = useSetFieldValue();
  const labels = useContext(CardLabels);
  useEffect(() => {
    const key = labelKey(form, name);
    labels.set(key, field.label);
    return () => {
      labels.delete(key);
    };
  }, [labels, form, name, field.label]);
  const value: unknown = get(form, name);
  return (
    <QuestionField
      field={field}
      value={isAnswer(value) ? value : undefined}
      onChange={(next) => set(form, undefined, name, next)}
    />
  );
}

interface CardTextProps {
  text: string;
  muted: boolean;
}

// @unit acp.ui-text Show text the agent wrote in a card as a reply's Markdown
// Code spans, links and plain file paths work as they do in a reply.
function CardText({ text, muted }: CardTextProps): ReactElement {
  return (
    <div data-pane-ade-slot="acp-ui-text" data-muted={muted}>
      {/* @call acp.agent-markdown Render the text's markdown as a reply's */}
      <AgentMarkdown>{text}</AgentMarkdown>
    </div>
  );
}

interface CardImageProps {
  path: string;
  alt: string | undefined;
  caption: string | undefined;
}

// @unit acp.ui-image Show an image file a card names, small, opening to zoom
// A relative path is read from the chat's directory, as an image path in a reply is.
function CardImage({ path, alt, caption }: CardImageProps): ReactElement {
  const root = useContext(AgentLinkContext)?.workspaceRoot;
  const base = isAbsoluteWirePath(path) ? "/" : root;
  const absolute = base === undefined ? undefined : resolveWirePath(base, path);
  return (
    <figure data-pane-ade-slot="acp-ui-image">
      {/* @call acp.agent-image Read the file and show it as a button that opens the viewer */}
      {absolute === undefined ? (alt ?? path) : <AgentImage path={absolute} alt={alt ?? ""} />}
      {caption === undefined ? null : (
        <figcaption data-pane-ade-slot="acp-question-hint">{caption}</figcaption>
      )}
    </figure>
  );
}

/** Plan step states, by the names the plan entry styles. */
const STEP_STATUS = {
  done: "completed",
  active: "in_progress",
  failed: "failed",
  pending: "pending",
} as const;

interface TabItemNode {
  props: { label: string; children: unknown };
}

interface CardTabsProps {
  items: readonly TabItemNode[];
  renderNode: (value: unknown) => ReactNode;
}

// @unit acp.ui-tabs Show a card's tabs, one panel at a time, moved with the arrow keys
function CardTabs({ items, renderNode }: CardTabsProps): ReactElement {
  const [at, setAt] = useState(0);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const shown = Math.min(at, Math.max(items.length - 1, 0));
  const move = (event: KeyboardEvent): void => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    const to =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? items.length - 1
          : step === undefined
            ? undefined
            : (shown + step + items.length) % items.length;
    if (to === undefined) return;
    event.preventDefault();
    setAt(to);
    tabs.current[to]?.focus();
  };
  return (
    <div data-pane-ade-slot="acp-ui-tabs">
      <div role="tablist" data-pane-ade-slot="acp-ui-row" onKeyDown={move}>
        {items.map((item, index) => (
          <Button
            // biome-ignore lint/suspicious/noArrayIndexKey: tabs are fixed for the card's life
            key={index}
            ref={(node: HTMLButtonElement | null) => {
              tabs.current[index] = node;
            }}
            data-pane-ade-slot="acp-ui-tab"
            role="tab"
            id={`${id}-tab-${index}`}
            aria-selected={index === shown}
            aria-controls={`${id}-panel`}
            tabIndex={index === shown ? 0 : -1}
            onClick={() => setAt(index)}
          >
            {item.props.label}
          </Button>
        ))}
      </div>
      <div
        role="tabpanel"
        id={`${id}-panel`}
        aria-labelledby={`${id}-tab-${shown}`}
        data-pane-ade-slot="acp-ui-stack"
      >
        {renderNode(items[shown]?.props.children)}
      </div>
    </div>
  );
}

interface AccordionRowProps {
  title: string;
  open: boolean;
  children: ReactNode;
}

// @unit acp.ui-accordion Show one line of a card that opens to more parts, as an activity row does
function AccordionRow({ title, open, children }: AccordionRowProps): ReactElement {
  // The agent's `open` holds until the reader toggles the line; their choice then stands.
  const [toggled, setToggled] = useState<boolean | undefined>(undefined);
  const opened = toggled ?? open;
  const entryId = useContext(CardEntryId);
  // @call acp.disclosure-row Draw the line and what it opens to
  return (
    <DisclosureRow
      entryId={entryId}
      icon={opened ? "chevron-down" : "chevron-right"}
      title={title}
      label={title}
      running={false}
      failed={false}
      open={opened}
      onToggle={() => setToggled(!opened)}
    >
      <div data-pane-ade-slot="acp-ui-stack">{children}</div>
    </DisclosureRow>
  );
}

interface ChartProps {
  children: ReactElement;
}

function Chart({ children }: ChartProps): ReactElement {
  return (
    <div data-pane-ade-slot="acp-ui-chart">
      <Suspense fallback={null}>{children}</Suspense>
    </div>
  );
}

// The charts and their stylesheet load with the first card that draws one, not with every chat.
const LazyUiChart = lazy(() =>
  import("./UiChart.tsx").then((module) => ({ default: module.UiChart })),
);

// @unit acp.ui-parts Draw each part of a card from the chat's own primitives and slots
// Text renders as a reply's Markdown; a form's fields keep their answers in the card's form
// state, which a button's click sends; charts take the theme's hues.
const renderers: Renderers = {
  Card: ({ props, renderNode }) => (
    <div data-pane-ade-slot="acp-ui-stack">
      {props.title === undefined ? null : (
        <span data-pane-ade-slot="acp-tool-title">{props.title}</span>
      )}
      {renderNode(props.children)}
    </div>
  ),
  Row: ({ props, renderNode }) => (
    <div data-pane-ade-slot="acp-ui-row">{renderNode(props.children)}</div>
  ),
  Text: ({ props }) => <CardText text={props.text} muted={props.muted === true} />,
  Stat: ({ props }) => (
    <span data-pane-ade-slot="acp-ui-stat">
      <span data-pane-ade-slot="acp-question-hint">{props.label}</span>
      <Badge variant={TONE_BADGE[props.tone ?? "neutral"]}>{props.value}</Badge>
    </span>
  ),
  Callout: ({ props }) => (
    <div data-pane-ade-slot="acp-ui-callout" data-tone={props.tone ?? "neutral"} role="note">
      <strong>{props.title}</strong>
      {props.detail === undefined ? null : <CardText text={props.detail} muted={false} />}
    </div>
  ),
  List: ({ props, renderNode }) =>
    props.ordered === true ? (
      <ol data-pane-ade-slot="acp-ui-list">{renderNode(props.items)}</ol>
    ) : (
      <ul data-pane-ade-slot="acp-ui-list">{renderNode(props.items)}</ul>
    ),
  ListItem: ({ props }) => (
    <li data-pane-ade-slot="acp-ui-list-item">
      <CardText text={props.title} muted={false} />
      {props.detail === undefined ? null : <CardText text={props.detail} muted />}
    </li>
  ),
  Table: ({ props }) => (
    <table data-pane-ade-slot="acp-ui-table">
      <thead>
        <tr>
          {props.columns.map((column, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: columns are fixed for the card's life
            <th key={index}>{column}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {props.rows.map((row, at) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rows are fixed for the card's life
          <tr key={at}>
            {row.map((cell, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: cells are fixed for the card's life
              <td key={index}>{cell}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  ),
  Button: function CardButton({ props }): ReactElement {
    const trigger = useTriggerAction();
    const form = useFormName();
    return (
      <Button
        size="xs"
        variant={BUTTON_VARIANT[props.variant ?? "secondary"]}
        onClick={() => {
          void Promise.resolve(trigger(props.label, form, props.action)).catch((error: unknown) =>
            reportError(error, { source: "acp.card" }),
          );
        }}
      >
        {props.label}
      </Button>
    );
  },
  Form: ({ props, renderNode }) => (
    <FormNameContext.Provider value={props.name}>
      <div data-pane-ade-slot="acp-ui-stack">
        {renderNode(props.fields)}
        <div data-pane-ade-slot="acp-ui-row">{renderNode(props.buttons)}</div>
      </div>
    </FormNameContext.Provider>
  ),
  Input: ({ props }) => (
    <CardField name={props.name} field={textField(props.name, props.label, props.placeholder)} />
  ),
  Textarea: ({ props }) => (
    <CardField name={props.name} field={textField(props.name, props.label, props.placeholder)} />
  ),
  Checkbox: ({ props }) => (
    <CardField name={props.name} field={{ ...fieldOf(props.name, props.label), kind: "boolean" }} />
  ),
  Select: ({ props }) => (
    <CardField
      name={props.name}
      field={{
        ...fieldOf(props.name, props.label),
        kind: "choice",
        options: props.options.map((option) => ({ value: option, label: option })),
      }}
    />
  ),
  Series: () => null,
  Tag: ({ props }) => <Badge variant={TONE_BADGE[props.tone ?? "neutral"]}>{props.text}</Badge>,
  Separator: () => <hr data-pane-ade-slot="acp-ui-separator" />,
  Image: ({ props }) => <CardImage path={props.path} alt={props.alt} caption={props.caption} />,
  Gallery: ({ props, renderNode }) => (
    <div data-pane-ade-slot="acp-ui-gallery">{renderNode(props.images)}</div>
  ),
  Steps: ({ props, renderNode }) => (
    <ol data-pane-ade-slot="acp-plan" aria-label="Steps">
      {renderNode(props.items)}
    </ol>
  ),
  StepsItem: ({ props }) => (
    <li data-status={STEP_STATUS[props.status]}>
      <CardText text={props.title} muted={false} />
      {props.detail === undefined ? null : <CardText text={props.detail} muted />}
    </li>
  ),
  Tabs: ({ props, renderNode }) => <CardTabs items={props.items} renderNode={renderNode} />,
  TabItem: ({ props, renderNode }) => (
    <div data-pane-ade-slot="acp-ui-stack">{renderNode(props.children)}</div>
  ),
  Accordion: ({ props, renderNode }) => (
    <ul data-pane-ade-slot="acp-activity-list">{renderNode(props.items)}</ul>
  ),
  AccordionItem: ({ props, renderNode }) => (
    <AccordionRow title={props.title} open={props.open === true}>
      {renderNode(props.children)}
    </AccordionRow>
  ),
  BarChart: ({ props }) => (
    <Chart>
      <LazyUiChart chart={{ kind: "bar", part: props }} />
    </Chart>
  ),
  LineChart: ({ props }) => (
    <Chart>
      <LazyUiChart chart={{ kind: "line", part: props }} />
    </Chart>
  ),
  AreaChart: ({ props }) => (
    <Chart>
      <LazyUiChart chart={{ kind: "area", part: props }} />
    </Chart>
  ),
  PieChart: ({ props }) => (
    <Chart>
      <LazyUiChart chart={{ kind: "pie", part: props }} />
    </Chart>
  ),
};

/** The catalog with pane-ade's renderers: each part drawn from the chat's own primitives and slots. */
export const uiLibrary = createLibrary({
  components: Object.values(UI_PARTS).map((part) => {
    const byName: Record<string, Renderers[keyof Parts] | undefined> = renderers;
    const component = byName[part.name];
    if (component === undefined) throw new Error(`card part ${part.name} has no renderer`);
    return { ...part, component };
  }),
  root: UI_ROOT,
});
