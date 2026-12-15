import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "pathe";
import ts from "typescript";

/** A function, method or statement a `@unit` comment sits above. */
export interface Unit {
  readonly id: string;
  readonly description: string;
  readonly tags: readonly string[];
  readonly file: string;
  readonly line: number;
  readonly calls: readonly Call[];
}

/** One `@call` inside a unit, in source order. */
export interface Call {
  readonly target: string;
  readonly description: string;
  readonly file: string;
  readonly line: number;
}

interface Problem {
  readonly file: string;
  readonly line: number;
  readonly message: string;
}

export interface Participant {
  readonly path: string;
  readonly prefix: string;
}

interface Scan {
  readonly units: ReadonlyMap<string, Unit>;
  readonly problems: readonly Problem[];
}

const UNIT_ID = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+$/;

const UNIT_LINE = /@unit(?:\s+(\S+))?(?:\s+(.*))?$/;
const CALL_LINE = /@call(?:\s+(\S+))?(?:\s+(.*))?$/;
const COMMENT_LINE = /^\s*(\/\/|\/\*|\*|\{\/\*)/;
const COMMENT_CLOSE = /\s*(\*\/\}?|-->)\s*$/;

interface RawUnit {
  readonly id: string;
  readonly description: string;
  readonly tags: string[];
  readonly line: number;
  readonly start: number;
  readonly end: number;
  readonly calls: Call[];
}

function annotationText(line: string, tag: string): string | null {
  const at = line.indexOf(tag);
  if (at < 0 || !COMMENT_LINE.test(line)) return null;
  const before = line.slice(0, at).replace(/\s|\/|\*|\{/g, "");
  return before === "" ? line.slice(at).replace(COMMENT_CLOSE, "").trim() : null;
}

/** Split trailing `#tag` words off a description. @public */
export function splitTags(text: string): { description: string; tags: string[] } {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const tags: string[] = [];
  while (words.length > 0 && /^#[a-z0-9-]+$/.test(words[words.length - 1] ?? "")) {
    tags.unshift((words.pop() ?? "").slice(1));
  }
  return { description: words.join(" "), tags };
}

function nodeAt(root: ts.Node, offset: number): ts.Node | null {
  let found: ts.Node | null = null;
  const visit = (node: ts.Node): void => {
    if (found) return;
    const jsx =
      node.kind === ts.SyntaxKind.JsxText ||
      (node.kind >= ts.SyntaxKind.JsxElement && node.kind <= ts.SyntaxKind.JsxNamespacedName);
    if (node.getStart() === offset && node.kind !== ts.SyntaxKind.SourceFile) {
      if (!jsx) found = node;
      return;
    }
    if (node.pos <= offset && offset < node.end) ts.forEachChild(node, visit);
  };
  visit(root);
  return found;
}

function scanSource(file: string, text: string, prefix: string, problems: Problem[]): RawUnit[] {
  if (!text.includes("@unit") && !text.includes("@call")) return [];
  const lines = text.split("\n");
  const offsets: number[] = [];
  let at = 0;
  for (const line of lines) {
    offsets.push(at);
    at += line.length + 1;
  }
  const kind = file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const units: RawUnit[] = [];
  const calls: Call[] = [];

  lines.forEach((line, index) => {
    const number = index + 1;
    const unitText = annotationText(line, "@unit");
    if (unitText !== null) {
      const match = UNIT_LINE.exec(unitText);
      const id = match?.[1] ?? "";
      const { description, tags } = splitTags(match?.[2] ?? "");
      if (!UNIT_ID.test(id)) {
        problems.push({
          file,
          line: number,
          message: `@unit id "${id}" must be lower-case dotted`,
        });
        return;
      }
      if (id.split(".")[0] !== prefix) {
        problems.push({ file, line: number, message: `@unit ${id} must start with "${prefix}."` });
      }
      if (description === "") {
        problems.push({ file, line: number, message: `@unit ${id} needs a description` });
      }
      // The unit is the node after this line and any comment lines that follow it.
      let next = index + 1;
      while (next < lines.length && COMMENT_LINE.test(lines[next] ?? "")) next += 1;
      const lineText = lines[next] ?? "";
      const offset = (offsets[next] ?? text.length) + lineText.length - lineText.trimStart().length;
      const node = lineText.trim() === "" ? null : nodeAt(source, offset);
      if (!node) {
        problems.push({ file, line: number, message: `@unit ${id} is not above a declaration` });
        return;
      }
      units.push({
        id,
        description,
        tags,
        line: number,
        start: node.getStart(),
        end: node.end,
        calls: [],
      });
      return;
    }
    const callText = annotationText(line, "@call");
    if (callText !== null) {
      const match = CALL_LINE.exec(callText);
      const target = match?.[1] ?? "";
      if (!UNIT_ID.test(target)) {
        problems.push({
          file,
          line: number,
          message: `@call target "${target}" must be lower-case dotted`,
        });
        return;
      }
      calls.push({ target, description: (match?.[2] ?? "").trim(), file, line: number });
    }
  });

  for (const call of calls) {
    const offset = offsets[call.line - 1] ?? 0;
    const owner = units
      .filter((unit) => unit.start <= offset && offset < unit.end)
      .sort((a, b) => b.start - a.start)[0];
    if (owner) owner.calls.push(call);
    else
      problems.push({
        file,
        line: call.line,
        message: `@call ${call.target} is outside any @unit`,
      });
  }
  return units;
}

export function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === "dist") continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(path));
    else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec|d)\.tsx?$/.test(entry.name))
      out.push(path);
  }
  return out;
}

export function scan(root: string, participants: readonly Participant[]): Scan {
  const units = new Map<string, Unit>();
  const problems: Problem[] = [];
  for (const participant of participants) {
    for (const path of sourceFiles(join(root, participant.path))) {
      const file = relative(root, path);
      const found = scanSource(file, readFileSync(path, "utf8"), participant.prefix, problems);
      for (const raw of found) {
        const earlier = units.get(raw.id);
        if (earlier) {
          problems.push({
            file,
            line: raw.line,
            message: `duplicate @unit ${raw.id} (first at ${earlier.file}:${earlier.line})`,
          });
          continue;
        }
        units.set(raw.id, { ...raw, file });
      }
    }
  }
  for (const unit of units.values()) {
    for (const call of unit.calls) {
      if (!units.has(call.target)) {
        problems.push({
          file: call.file,
          line: call.line,
          message: `@call target ${call.target} is not a @unit`,
        });
      }
    }
  }
  return { units, problems };
}
