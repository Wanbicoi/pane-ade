import ts from "typescript";

/** @public Where a pane word turned up in a kernel or app file. */
export interface WordHit {
  word: string;
  where: "identifier" | "comment" | "text";
  line: number;
  column: number;
}

/** @public Split `useTerminalSession`, `terminal-pane` and `Terminal pane.` into lower-case words. */
export function wordsOf(text: string): string[] {
  return (
    text
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
      .toLowerCase()
      .match(/[a-z]+/g) ?? []
  );
}

/**
 * NOTE: Words a pane id shares with the kernel: terminal's list pane is `panes`, and `task` is the
 * ordinary word for a unit of work (a mutex runs one).
 */
const KERNEL_WORDS: ReadonlySet<string> = new Set(["pane", "panes", "task", "tasks"]);

/**
 * The words pane vocabulary adds to a kernel file: each single-word term
 * plus its singular (`agents` also gives `agent`). Terms with a dot or dash
 * (`pane.newEditor`) are literals, which `collectLiterals` already covers.
 */
export function paneWords(terms: Iterable<string>): Set<string> {
  const words = new Set<string>();
  for (const term of terms) {
    if (!/^[a-z]+$/.test(term) || KERNEL_WORDS.has(term)) continue;
    words.add(term);
    if (term.length > 3 && term.endsWith("s")) words.add(term.slice(0, -1));
  }
  return words;
}

/**
 * Pane ids that are also ordinary English. A comment may say "a bar of
 * options" or "the web"; only a declared name is a claim on the pane.
 *
 * @public
 */
export const COMMON_WORDS: ReadonlySet<string> = new Set([
  "web",
  "bar",
  "media",
  "search",
  "terminal",
]);

function declarationName(node: ts.Node): ts.Identifier | null {
  if (
    (ts.isVariableDeclaration(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isClassDeclaration(node) ||
      ts.isInterfaceDeclaration(node) ||
      ts.isTypeAliasDeclaration(node) ||
      ts.isEnumDeclaration(node) ||
      ts.isEnumMember(node) ||
      ts.isPropertySignature(node) ||
      ts.isPropertyDeclaration(node) ||
      ts.isPropertyAssignment(node) ||
      ts.isMethodSignature(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isParameter(node)) &&
    node.name !== undefined &&
    ts.isIdentifier(node.name)
  ) {
    return node.name;
  }
  return null;
}

/**
 * NOTE: Pane words in the names a file declares, in its comments, and in the text of
 * its template literals. `terminal` is a generic word in prose but a noun in a
 * name, so `commonWords` count only as declared names.
 */
export function wordHits(
  source: ts.SourceFile,
  words: ReadonlySet<string>,
  commonWords: ReadonlySet<string> = COMMON_WORDS,
): WordHit[] {
  const hits: WordHit[] = [];
  const at = (pos: number) => {
    const { line, character } = source.getLineAndCharacterOfPosition(pos);
    return { line: line + 1, column: character + 1 };
  };
  const add = (text: string, pos: number, where: WordHit["where"]) => {
    for (const word of wordsOf(text)) {
      if (!words.has(word)) continue;
      if (where !== "identifier" && commonWords.has(word)) continue;
      hits.push({ word, where, ...at(pos) });
    }
  };

  const seenComments = new Set<number>();
  const comments = (pos: number) => {
    for (const range of [
      ...(ts.getLeadingCommentRanges(source.text, pos) ?? []),
      ...(ts.getTrailingCommentRanges(source.text, pos) ?? []),
    ]) {
      if (seenComments.has(range.pos)) continue;
      seenComments.add(range.pos);
      const body = source.text.slice(range.pos, range.end);
      // Annotation lines are the pane tree's own syntax, not prose.
      add(body.replace(/@(?:unit|call)\s+\S+/g, ""), range.pos, "comment");
    }
  };

  const visit = (node: ts.Node): void => {
    comments(node.getFullStart());
    comments(node.getEnd());
    const name = declarationName(node);
    if (name) add(name.text, name.getStart(source), "identifier");
    if (ts.isNoSubstitutionTemplateLiteral(node) || ts.isTemplateHead(node)) {
      add(node.text, node.getStart(source), "text");
    } else if (ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      add(node.text, node.getStart(source), "text");
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return hits;
}
