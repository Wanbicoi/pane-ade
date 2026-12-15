import {
  type LinkActivation,
  type LinkPlacement,
  type LinksConfig,
  linksConfigSchema,
  parseWithSchema,
} from "@pane-ade/core";
import { clientState } from "./active.ts";

export interface Link {
  from: number;
  to: number;
  text: string;
  command: string;
  placement: LinkPlacement;
  args: Record<string, unknown>;
}

type Pattern = LinksConfig["patterns"][number];

const MAX_LINKS = 200;
const TEXT_PLACEHOLDER = "$text";

const compiled = new Map<string, RegExp>();

function compile(source: string): RegExp {
  let expression = compiled.get(source);
  if (!expression) {
    expression = new RegExp(source, "g");
    compiled.set(source, expression);
  }
  return expression;
}

function overlaps(links: readonly Link[], from: number, to: number): boolean {
  return links.some((link) => from < link.to && to > link.from);
}

function withText(args: Readonly<Record<string, unknown>>, text: string): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(args).map(([key, value]) => [
      key,
      typeof value === "string" ? value.replaceAll(TEXT_PLACEHOLDER, () => text) : value,
    ]),
  );
}

// @unit ui.find-links Find the links a text holds for a pane type
// Every link comes from a configured pattern that lists the pane type;
// nothing is built in and a link knows only its command. The span is the whole
// match, the text acted on is the first capture group when there is one. The
// first pattern wins an overlap. Links come back sorted.
/** @public */
export function findLinksIn(text: string, paneType: string, patterns: readonly Pattern[]): Link[] {
  const links: Link[] = [];
  for (const pattern of patterns) {
    if (!pattern.panes.includes(paneType)) continue;
    const found: Link[] = [];
    for (const match of text.matchAll(compile(pattern.pattern))) {
      if (match.index === undefined || match[0].length === 0) continue;
      const to = match.index + match[0].length;
      if (overlaps(links, match.index, to) || overlaps(found, match.index, to)) continue;
      const acted = match[1] ?? match[0];
      found.push({
        from: match.index,
        to,
        text: acted,
        command: pattern.command,
        placement: pattern.placement,
        args: withText(pattern.args, acted),
      });
      if (links.length + found.length >= MAX_LINKS) break;
    }
    links.push(...found);
  }
  return links.sort((a, b) => a.from - b.from || a.to - b.to);
}

// NOTE: The section is replaced, never mutated, so its identity says when to re-parse;
// a decoration rebuild asks for the config once per visible line.
let parsedFrom: unknown;
let parsed: LinksConfig = { activation: "click", patterns: [] };

function configuredLinks(): LinksConfig {
  const raw = clientState().config?.sections.links;
  if (raw !== parsedFrom) {
    parsedFrom = raw;
    parsed = parseWithSchema(linksConfigSchema, raw) ?? { activation: "click", patterns: [] };
  }
  return parsed;
}

export function linkActivation(): LinkActivation {
  return configuredLinks().activation;
}

// @unit ui.find-links-configured Find a text's links with the live links config
export function findLinks(text: string, paneType: string): Link[] {
  // @call ui.find-links Find the links for this pane type
  return findLinksIn(text, paneType, configuredLinks().patterns);
}

/** The link covering a text offset (the end counts, so a caret after a link still finds it). */
export function findLinkAt(text: string, paneType: string, offset: number): Link | null {
  return findLinks(text, paneType).find((link) => offset >= link.from && offset <= link.to) ?? null;
}
