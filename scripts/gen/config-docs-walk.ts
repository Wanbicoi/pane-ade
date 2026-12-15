/*
 * Walks a config file against the JSON schemas of its sections and describes
 * every key it uses, so docs/config.md is generated from the schemas: a key's
 * meaning lives in one place, its schema's `.meta({ description })`.
 *
 * The schemas arrive as JSON schema (`z.toJSONSchema`, input side). A union is
 * every branch at once, so a key is looked up in all of them. Several array
 * items share one path (`links.patterns[].command`), and the first value seen
 * is the example.
 */

type Schema = Readonly<Record<string, unknown>>;

interface Scoped {
  readonly node: Schema;
  readonly defs: Schema;
}

interface ConfigDocsRow {
  readonly path: string;
  readonly type: string;
  readonly required: boolean;
  readonly defaultText: string | null;
  readonly exampleText: string | null;
  readonly description: string;
}

interface ConfigDocsSection {
  readonly key: string;
  readonly description: string;
  readonly rows: readonly ConfigDocsRow[];
}

interface ConfigDocs {
  readonly sections: readonly ConfigDocsSection[];
  readonly problems: readonly string[];
}

interface WalkInput {
  readonly config: Readonly<Record<string, unknown>>;
  readonly sections: Readonly<Record<string, Schema>>;
  readonly paneConfig: (type: string) => Schema | undefined;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function schemaOf(value: unknown): Schema | undefined {
  return isRecord(value) ? value : undefined;
}

function textOf(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

function expand({ node, defs }: Scoped): Scoped[] {
  const ref = textOf(node.$ref);
  if (ref !== undefined) {
    const target = schemaOf(defs[ref.replace("#/$defs/", "")]);
    return target ? expand({ node: target, defs }) : [];
  }
  const branches = node.anyOf ?? node.oneOf;
  if (Array.isArray(branches)) {
    return branches.flatMap((branch) => {
      const next = schemaOf(branch);
      return next ? expand({ node: next, defs }) : [];
    });
  }
  return [{ node, defs }];
}

function hasShape(node: Schema): boolean {
  return (
    node.properties !== undefined ||
    node.items !== undefined ||
    node.type !== undefined ||
    node.enum !== undefined
  );
}

/** A value of any shape: a record, or `unknown`. Its inside is not the schema's to describe. */
function isFreeForm(candidates: readonly Scoped[]): boolean {
  return candidates.some(({ node }) => node.properties === undefined);
}

function descriptionOf(nodes: readonly Scoped[]): string | undefined {
  for (const scoped of nodes) {
    const own = textOf(scoped.node.description);
    if (own !== undefined) return own;
  }
  for (const scoped of nodes) {
    for (const branch of expand(scoped)) {
      const text = textOf(branch.node.description);
      if (text !== undefined) return text;
    }
  }
  return undefined;
}

function defaultOf(nodes: readonly Scoped[]): string | null {
  for (const scoped of nodes) {
    if ("default" in scoped.node) return JSON.stringify(scoped.node.default);
  }
  return null;
}

function typeOf(nodes: readonly Scoped[]): string {
  const names: string[] = [];
  for (const scoped of nodes.flatMap(expand)) {
    const { node } = scoped;
    if (Array.isArray(node.enum)) {
      names.push(...node.enum.map((value) => JSON.stringify(value)));
      continue;
    }
    const type = textOf(node.type);
    if (type === undefined) {
      names.push("any");
      continue;
    }
    const min = typeof node.minimum === "number" ? node.minimum : undefined;
    const max = typeof node.maximum === "number" ? node.maximum : undefined;
    const range = min !== undefined && max !== undefined ? ` ${min}–${max}` : "";
    names.push(type === "array" ? "list" : `${type}${range}`);
  }
  const unique = [...new Set(names)];
  return unique.length === 0 ? "any" : unique.join(" | ");
}

function propertiesNamed(candidates: readonly Scoped[], key: string): Scoped[] {
  const found: Scoped[] = [];
  for (const { node, defs } of candidates) {
    const properties = schemaOf(node.properties);
    const property = schemaOf(properties?.[key]);
    if (property) found.push({ node: property, defs });
  }
  return found;
}

function isRequired(candidates: readonly Scoped[], key: string): boolean {
  return candidates.some(({ node }) => Array.isArray(node.required) && node.required.includes(key));
}

function exampleOf(value: unknown): string | null {
  if (isRecord(value)) return null;
  if (Array.isArray(value) && value.some((item) => typeof item === "object" && item !== null)) {
    return null;
  }
  return JSON.stringify(value);
}

class Walker {
  readonly rows: ConfigDocsRow[] = [];
  readonly problems: string[] = [];
  readonly #seen = new Set<string>();

  constructor(readonly paneConfig: WalkInput["paneConfig"]) {}

  visitObject(value: Record<string, unknown>, candidates: Scoped[], path: string): void {
    for (const [key, child] of Object.entries(value)) {
      const childPath = path === "" ? key : `${path}.${key}`;
      const nodes = propertiesNamed(candidates, key);
      if (nodes.length === 0) {
        if (!isFreeForm(candidates)) this.problems.push(`${childPath}: no schema knows this key`);
        continue;
      }
      this.row(childPath, nodes, child, isRequired(candidates, key));
      this.descend(child, this.childNodes(key, value, nodes), childPath);
    }
  }

  /** A `config` beside a pane `type` is that pane type's config; the dock seed's own schema leaves it open. */
  childNodes(key: string, parent: Record<string, unknown>, nodes: Scoped[]): Scoped[] {
    const candidates = nodes.flatMap(expand);
    const type = parent.type;
    if (
      key !== "config" ||
      typeof type !== "string" ||
      candidates.some(({ node }) => hasShape(node))
    ) {
      return candidates;
    }
    const pane = this.paneConfig(type);
    if (!pane) return candidates;
    const defs = schemaOf(pane.$defs) ?? {};
    return expand({ node: pane, defs });
  }

  descend(value: unknown, candidates: Scoped[], path: string): void {
    if (Array.isArray(value)) {
      const items = candidates.flatMap(({ node, defs }) => {
        const item = schemaOf(node.items);
        return item ? expand({ node: item, defs }) : [];
      });
      for (const element of value) {
        if (isRecord(element)) this.visitObject(element, items, `${path}[]`);
      }
      return;
    }
    if (isRecord(value)) this.visitObject(value, candidates, path);
  }

  row(path: string, nodes: Scoped[], value: unknown, required: boolean): void {
    if (this.#seen.has(path)) return;
    this.#seen.add(path);
    const description = descriptionOf(nodes);
    if (description === undefined) {
      this.problems.push(`${path}: its schema has no description; add .meta({ description })`);
    }
    this.rows.push({
      path,
      type: typeOf(nodes),
      required,
      defaultText: defaultOf(nodes),
      exampleText: exampleOf(value),
      description: description ?? "",
    });
  }
}

export function walkConfig(input: WalkInput): ConfigDocs {
  const sections: ConfigDocsSection[] = [];
  const problems: string[] = [];
  for (const [key, value] of Object.entries(input.config)) {
    const root = input.sections[key];
    if (!root) {
      problems.push(`${key}: no config section has this key`);
      continue;
    }
    const defs = schemaOf(root.$defs) ?? {};
    const candidates = expand({ node: root, defs });
    const description = descriptionOf([{ node: root, defs }]);
    if (description === undefined) {
      problems.push(`${key}: the section's schema has no description; add .meta({ description })`);
    }
    const walker = new Walker(input.paneConfig);
    walker.descend(value, candidates, key);
    // A section's own keys read as `section.key`: `visitObject` starts at the section.
    sections.push({ key, description: description ?? "", rows: walker.rows });
    problems.push(...walker.problems);
  }
  return { sections, problems };
}

const MAX_EXAMPLE = 60;

function escapeCell(text: string): string {
  return text.replaceAll("|", "\\|");
}

function codeCell(text: string): string {
  const shown = text.length > MAX_EXAMPLE ? `${text.slice(0, MAX_EXAMPLE - 1)}…` : text;
  const fence = shown.includes("`") ? "``" : "`";
  const pad = shown.includes("`") ? " " : "";
  return escapeCell(`${fence}${pad}${shown}${pad}${fence}`);
}

function renderRow(row: ConfigDocsRow): string {
  const fallback = row.required ? "required" : "—";
  const cells = [
    codeCell(row.path),
    escapeCell(row.type),
    row.defaultText === null ? fallback : codeCell(row.defaultText),
    row.exampleText === null ? "—" : codeCell(row.exampleText),
    escapeCell(row.description),
  ];
  return `| ${cells.join(" | ")} |`;
}

export function renderConfigDocs(docs: ConfigDocs, source: string): string {
  const lines = [
    "# Config reference",
    "",
    `Generated by \`bun run docs:config\` from [${source}](../examples/${source}) and the config schemas. Do not edit it: a key's text is the \`description\` on its schema, so change it there and run \`bun run fix\`.`,
    "",
    "Every key the example uses, with its type, its default, the example's value and what it does. Keys in a list share one row (`links.patterns[]` stands for every pattern).",
  ];
  for (const section of docs.sections) {
    lines.push("", `## \`${section.key}\``, "");
    if (section.description !== "") lines.push(section.description, "");
    lines.push(
      "| Key | Type | Default | Example | What it does |",
      "| --- | --- | --- | --- | --- |",
      ...section.rows.map(renderRow),
    );
  }
  return `${lines.join("\n")}\n`;
}
