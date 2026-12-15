import { HighlightStyle } from "@codemirror/language";
import { tags } from "@lezer/highlight";

// @unit ui.syntax-style Colour code by the theme's syntax hooks
// Each colour is a `--pane-ade-syntax-*` hook with a fallback, so a theme that sets none
// still gets readable code, and one that does follows its palette in every code view.
/** The highlight style the panes with a code view share. */
export const syntaxStyle = HighlightStyle.define([
  { tag: tags.comment, color: "var(--pane-ade-syntax-comment, #8b94a5)", fontStyle: "italic" },
  {
    tag: [
      tags.keyword,
      tags.controlKeyword,
      tags.operatorKeyword,
      tags.definitionKeyword,
      tags.moduleKeyword,
      tags.modifier,
    ],
    color: "var(--pane-ade-syntax-keyword, #708)",
  },
  {
    tag: [tags.string, tags.special(tags.string), tags.regexp],
    color: "var(--pane-ade-syntax-string, #a11)",
  },
  {
    tag: [tags.number, tags.bool, tags.null, tags.atom],
    color: "var(--pane-ade-syntax-number, #164)",
  },
  {
    tag: [tags.typeName, tags.className, tags.namespace, tags.tagName, tags.heading],
    color: "var(--pane-ade-syntax-type, #085)",
  },
  {
    tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
    color: "var(--pane-ade-syntax-function, #00f)",
  },
  {
    tag: [tags.propertyName, tags.attributeName],
    color: "var(--pane-ade-syntax-property, #00c)",
  },
  {
    tag: [tags.operator, tags.punctuation, tags.meta, tags.processingInstruction],
    color: "var(--pane-ade-syntax-punctuation, inherit)",
  },
  { tag: tags.link, textDecoration: "underline" },
]);
