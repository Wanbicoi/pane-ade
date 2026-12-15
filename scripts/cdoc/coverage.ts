import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";
import { type Participant, sourceFiles } from "./scan";

/** An exported function or public method with no `@unit` above it. */
interface Gap {
  readonly file: string;
  readonly line: number;
  readonly name: string;
}

interface Coverage {
  readonly prefix: string;
  readonly annotated: number;
  readonly gaps: readonly Gap[];
}

const COMMENT_LINE = /^\s*(\/\/|\/\*|\*|\{\/\*)/;

function isFunctionInit(node: ts.Expression | undefined): boolean {
  return !!node && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return ts.canHaveModifiers(node) && !!ts.getModifiers(node)?.some((m) => m.kind === kind);
}

function candidates(source: ts.SourceFile): { node: ts.Node; name: string }[] {
  const out: { node: ts.Node; name: string }[] = [];
  for (const statement of source.statements) {
    const exported = hasModifier(statement, ts.SyntaxKind.ExportKeyword);
    if (!exported) continue;
    if (ts.isFunctionDeclaration(statement) && statement.body) {
      out.push({ node: statement, name: statement.name?.text ?? "default" });
    } else if (ts.isVariableStatement(statement)) {
      for (const decl of statement.declarationList.declarations) {
        if (isFunctionInit(decl.initializer))
          out.push({ node: statement, name: decl.name.getText() });
      }
    } else if (ts.isClassDeclaration(statement)) {
      for (const member of statement.members) {
        const method = ts.isMethodDeclaration(member) && member.body;
        if (!method) continue;
        if (hasModifier(member, ts.SyntaxKind.PrivateKeyword)) continue;
        out.push({
          node: member,
          name: `${statement.name?.text ?? "class"}.${member.name.getText()}`,
        });
      }
    }
  }
  return out;
}

function annotated(lines: readonly string[], line: number): boolean {
  for (let i = line - 2; i >= 0 && COMMENT_LINE.test(lines[i] ?? ""); i--) {
    if ((lines[i] ?? "").includes("@unit")) return true;
  }
  return false;
}

/** Per participant: how many candidates carry a `@unit` and which do not. */
export function coverage(root: string, participants: readonly Participant[]): Coverage[] {
  return participants.map((participant) => {
    const gaps: Gap[] = [];
    let count = 0;
    for (const path of sourceFiles(join(root, participant.path))) {
      const text = readFileSync(path, "utf8");
      const kind = path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
      const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, kind);
      const lines = text.split("\n");
      for (const { node, name } of candidates(source)) {
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        if (annotated(lines, line)) count += 1;
        else gaps.push({ file: relative(root, path), line, name });
      }
    }
    return { prefix: participant.prefix, annotated: count, gaps };
  });
}
