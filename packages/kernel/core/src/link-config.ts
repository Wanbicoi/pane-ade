import { z } from "zod";

const MAX_PATTERN_LENGTH = 512;
const MAX_PATTERNS = 64;

function isRegularExpression(source: string): boolean {
  try {
    new RegExp(source, "g");
    return true;
  } catch {
    return false;
  }
}

export const LINK_PLACEMENTS = ["tab", "split", "follow"] as const;
export type LinkPlacement = (typeof LINK_PLACEMENTS)[number];

const LINK_ACTIVATIONS = ["click", "ctrl-click", "shift-click"] as const;
export type LinkActivation = (typeof LINK_ACTIVATIONS)[number];

const linkPatternSchema = z.strictObject({
  pattern: z
    .string("must be a string")
    .min(1, "must not be empty")
    .max(MAX_PATTERN_LENGTH, `must be at most ${MAX_PATTERN_LENGTH} characters`)
    .refine(isRegularExpression, "must be a valid regular expression")
    .meta({
      description:
        "A JavaScript regular expression; each match in a listed pane becomes a link. The text acted on is the first capture group when there is one, else the whole match. Runs on every line of output, so avoid heavy backtracking.",
    }),
  panes: z.array(z.string().min(1), "must list pane types").min(1, "must list a pane type").meta({
    description: "Pane types whose text is scanned for the pattern; there is no default pane.",
  }),
  command: z
    .string("must name a command")
    .min(1, "must name a command")
    .meta({ description: "The command the link gesture runs. A link never does anything itself." }),
  args: z.record(z.string(), z.unknown()).default({}).meta({
    description:
      "Arguments for the command. Every `$text` inside a string value becomes the matched text, so `https://example.com/browse/$text` builds a URL.",
  }),
  placement: z
    .enum(LINK_PLACEMENTS, { error: `must be one of ${LINK_PLACEMENTS.join(", ")}` })
    .default("tab")
    .meta({
      description:
        "Where the target opens: a `tab` of the source pane's stack (the outermost stack when there is no source; the default), a `split` beside it, or `follow`: a tab of the stack of the pane the last `follow` link from the same source opened, so a chain of links shares one stack (a `split` beside the source when the chain has no pane yet).",
    }),
});

export const linksConfigSchema = z
  .strictObject({
    activation: z
      .enum(LINK_ACTIVATIONS, { error: `must be one of ${LINK_ACTIVATIONS.join(", ")}` })
      .default("click")
      .meta({
        description:
          "The gesture that opens a link: `click`, `ctrl-click` (Ctrl or Cmd) or `shift-click`. Only that exact gesture opens one, so with `click` a Ctrl-click or Shift-click still selects.",
      }),
    patterns: z
      .array(linkPatternSchema)
      .max(MAX_PATTERNS, `at most ${MAX_PATTERNS} patterns`)
      .default([])
      .meta({
        description:
          "Regular expressions to turn into links in chosen panes, tried in order: an earlier pattern wins an overlap. Your list replaces the built-in patterns for URLs, markdown links and file paths, so copy the ones you keep.",
      }),
  })
  .meta({
    description:
      "Text in a pane that becomes a link: a pattern finds it, a gesture opens it and a command acts on it.",
  });

export type LinksConfig = z.output<typeof linksConfigSchema>;
