import { action, createLibrary, defineComponent } from "@openuidev/lang-core";
import { z } from "zod";

/** The MCP server pane-ade serves to the agent over the chat's own connection. */
export const UI_SERVER = "pane-ade-ui";
/** The tool the agent calls to show a card. */
export const UI_TOOL = "show_ui";

const tone = z.enum(["neutral", "good", "warn", "bad"]);

// Each part names its props and what it is for; the server checks programs against them and the
// client draws each one. `component` is the part's name: the client gives each name its renderer.
const Text = defineComponent({
  name: "Text",
  description: "A paragraph of Markdown (code, links, lists).",
  props: z.object({
    text: z.string(),
    muted: z.boolean().optional().describe("Secondary text"),
  }),
  component: "Text",
});
const Stat = defineComponent({
  name: "Stat",
  description:
    "A label with a short value, such as a file and its changed lines, or a check and its result.",
  props: z.object({ label: z.string(), value: z.string(), tone: tone.optional() }),
  component: "Stat",
});
const Callout = defineComponent({
  name: "Callout",
  description: "A highlighted verdict or warning with an optional Markdown detail line.",
  props: z.object({
    title: z.string(),
    detail: z.string().optional(),
    tone: tone.optional(),
  }),
  component: "Callout",
});
const ListItem = defineComponent({
  name: "ListItem",
  description: "One row of a List: a Markdown title and an optional Markdown detail line.",
  props: z.object({ title: z.string(), detail: z.string().optional() }),
  component: "ListItem",
});
const List = defineComponent({
  name: "List",
  description: "Rows such as findings or steps; numbered when ordered.",
  props: z.object({ items: z.array(ListItem.ref), ordered: z.boolean().optional() }),
  component: "List",
});
const Table = defineComponent({
  name: "Table",
  description: "A table: column titles, then one array of cells per row.",
  props: z.object({
    columns: z.array(z.string()),
    rows: z.array(z.array(z.union([z.string(), z.number()]))),
  }),
  component: "Table",
});
const Button = defineComponent({
  name: "Button",
  description:
    "A button. Its action (or, without one, its label) is sent to you as the user's next message.",
  props: z.object({
    label: z.string(),
    action: action().optional(),
    variant: z.enum(["primary", "secondary", "danger"]).optional(),
  }),
  component: "Button",
});
const Input = defineComponent({
  name: "Input",
  description: "A one-line text field of a Form.",
  props: z.object({
    name: z.string(),
    label: z.string(),
    placeholder: z.string().optional(),
  }),
  component: "Input",
});
const Textarea = defineComponent({
  name: "Textarea",
  description: "A multi-line text field of a Form.",
  props: z.object({
    name: z.string(),
    label: z.string(),
    placeholder: z.string().optional(),
  }),
  component: "Textarea",
});
const Checkbox = defineComponent({
  name: "Checkbox",
  description: "A yes/no field of a Form.",
  props: z.object({ name: z.string(), label: z.string() }),
  component: "Checkbox",
});
const Select = defineComponent({
  name: "Select",
  description: "A field of a Form that picks one of its options.",
  props: z.object({ name: z.string(), label: z.string(), options: z.array(z.string()) }),
  component: "Select",
});
const Form = defineComponent({
  name: "Form",
  description: "Fields and the buttons that send them; a button's message carries the answers.",
  props: z.object({
    name: z.string(),
    fields: z.array(z.union([Input.ref, Textarea.ref, Checkbox.ref, Select.ref])),
    buttons: z.array(Button.ref),
  }),
  component: "Form",
});
const Series = defineComponent({
  name: "Series",
  description: "One named line of values of a chart, one value per label.",
  props: z.object({ category: z.string(), values: z.array(z.number()) }),
  component: "Series",
});
// A fresh object per chart: a part is known by its props object, so two charts cannot share one.
const xyChart = () =>
  z.object({
    labels: z.array(z.string()),
    series: z.array(Series.ref),
    xLabel: z.string().optional(),
    yLabel: z.string().optional(),
  });
const BarChart = defineComponent({
  name: "BarChart",
  description: "Vertical bars comparing values across the labels, one bar per series.",
  props: xyChart().extend({ variant: z.enum(["grouped", "stacked"]).optional() }),
  component: "BarChart",
});
const LineChart = defineComponent({
  name: "LineChart",
  description: "Lines of values over the labels, such as a trend over time.",
  props: xyChart(),
  component: "LineChart",
});
const AreaChart = defineComponent({
  name: "AreaChart",
  description: "Filled lines of values over the labels, such as totals over time.",
  props: xyChart(),
  component: "AreaChart",
});
const PieChart = defineComponent({
  name: "PieChart",
  description: "Shares of a whole: one label and one value per slice.",
  props: z.object({ labels: z.array(z.string()), values: z.array(z.number()) }),
  component: "PieChart",
});
/** A file on the agent's host, never a URL: the chat reads it through the agent's own files. */
const imagePath = z
  .string()
  .regex(/^(?![A-Za-z][A-Za-z0-9+.-]+:)/, "a file path, not a URL")
  .describe("Path of a png, jpeg, gif or webp file, absolute or from the chat's directory");
const Image = defineComponent({
  name: "Image",
  description: "An image file; a click opens it to zoom.",
  props: z.object({ path: imagePath, alt: z.string().optional(), caption: z.string().optional() }),
  component: "Image",
});
const Gallery = defineComponent({
  name: "Gallery",
  description: "Images side by side as thumbnails.",
  props: z.object({ images: z.array(Image.ref) }),
  component: "Gallery",
});
const StepsItem = defineComponent({
  name: "StepsItem",
  description: "One step: a Markdown title, an optional detail and its status.",
  props: z.object({
    title: z.string(),
    detail: z.string().optional(),
    status: z.enum(["done", "active", "failed", "pending"]),
  }),
  component: "StepsItem",
});
const Steps = defineComponent({
  name: "Steps",
  description: "Numbered steps with their status, as a plan.",
  props: z.object({ items: z.array(StepsItem.ref) }),
  component: "Steps",
});
const Tag = defineComponent({
  name: "Tag",
  description: "A short label, such as a state or a kind.",
  props: z.object({ text: z.string(), tone: tone.optional() }),
  component: "Tag",
});
const Separator = defineComponent({
  name: "Separator",
  description: "A line between parts.",
  props: z.object({}),
  component: "Separator",
});
/** Every part that shows content; containers hold any of them. */
const content = [
  Text.ref,
  Stat.ref,
  Tag.ref,
  Callout.ref,
  List.ref,
  Steps.ref,
  Table.ref,
  Image.ref,
  Gallery.ref,
  Separator.ref,
  Button.ref,
  Form.ref,
  BarChart.ref,
  LineChart.ref,
  AreaChart.ref,
  PieChart.ref,
] as const;
const Row = defineComponent({
  name: "Row",
  description: "Parts side by side, wrapping when narrow (stats, tags, buttons).",
  props: z.object({ children: z.array(z.union(content)) }),
  component: "Row",
});
const TabItem = defineComponent({
  name: "TabItem",
  description: "One tab: its label and the parts it shows.",
  props: z.object({ label: z.string(), children: z.array(z.union([...content, Row.ref])) }),
  component: "TabItem",
});
const Tabs = defineComponent({
  name: "Tabs",
  description: "Tabs, one shown at a time; the first is open.",
  props: z.object({ items: z.array(TabItem.ref) }),
  component: "Tabs",
});
const AccordionItem = defineComponent({
  name: "AccordionItem",
  description: "A line that opens to its parts; open says it starts open.",
  props: z.object({
    title: z.string(),
    children: z.array(z.union([...content, Row.ref])),
    open: z.boolean().optional(),
  }),
  component: "AccordionItem",
});
const Accordion = defineComponent({
  name: "Accordion",
  description: "Lines that each open to more parts, such as details per finding.",
  props: z.object({ items: z.array(AccordionItem.ref) }),
  component: "Accordion",
});
const Card = defineComponent({
  name: "Card",
  description: "The root: an optional title, then its parts top to bottom.",
  props: z.object({
    title: z.string().optional(),
    children: z.array(z.union([...content, Row.ref, Tabs.ref, Accordion.ref])),
  }),
  component: "Card",
});

/** Every part a card may use, by name, in the order the syntax reference lists them. */
export const UI_PARTS = {
  Card,
  Row,
  Text,
  Stat,
  Tag,
  Callout,
  List,
  ListItem,
  Steps,
  StepsItem,
  Table,
  Image,
  Gallery,
  Separator,
  Tabs,
  TabItem,
  Accordion,
  AccordionItem,
  Button,
  Form,
  Input,
  Textarea,
  Checkbox,
  Select,
  BarChart,
  LineChart,
  AreaChart,
  PieChart,
  Series,
};

export const UI_ROOT = "Card";

/** The catalog without renderers: what the server checks a program against and describes to the agent. */
export const uiCatalog = createLibrary({ components: Object.values(UI_PARTS), root: UI_ROOT });
