/*
 * Icon-name extraction shared by the generator and its test.
 *
 * Static forms are matched directly. A JSX expression can also choose between
 * string literals (`name={severity === "error" ? "circle-alert" : "info"}`);
 * those literals are collected after removing the operands of equality checks,
 * which are comparison values, not icon names. A bare `name={icon}` stays
 * dynamic and is intentionally not collected; user configuration owns it.
 */

const STATIC_USES = [
  /<Icon\b[^>]*?\bname="([a-z0-9-]+)"/g,
  /\bicon"?:\s*"([a-z0-9-]+)"/g,
  /\b\w*ICON\w*\s*=\s*"([a-z0-9-]+)"/g,
];

const DYNAMIC_NAME = /<Icon\b[^>]*?\bname=\{([^}]*)\}/g;
// An `icon:` property that picks its value with a conditional, as a toggle does for its on and off
// icons (`icon: showHidden ? "eye" : "eye-off"`). Only a line holding `?` counts, so a schema's
// `icon:` with a description string is not read as icon names.
const CONDITIONAL_ICON_PROPERTY = /\bicon"?:\s*([^,\n]*\?[^,\n]*)/g;
const STRING_LITERAL = /"([a-z0-9-]+)"|'([a-z0-9-]+)'/g;
const COMPARISON = /[!=]==?\s*(["'])[^"']*\1/g;

function iconNamesInExpression(expression: string): string[] {
  const cleaned = expression.replace(COMPARISON, "");
  return [...cleaned.matchAll(STRING_LITERAL)].flatMap((match) => {
    const name = match[1] ?? match[2];
    return name ? [name] : [];
  });
}

export function iconNamesInSource(source: string): string[] {
  const names = new Set<string>();
  for (const pattern of STATIC_USES) {
    for (const match of source.matchAll(pattern)) {
      if (match[1]) names.add(match[1]);
    }
  }
  for (const pattern of [DYNAMIC_NAME, CONDITIONAL_ICON_PROPERTY]) {
    for (const match of source.matchAll(pattern)) {
      for (const name of iconNamesInExpression(match[1] ?? "")) names.add(name);
    }
  }
  return [...names].sort();
}
