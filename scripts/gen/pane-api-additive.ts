/*
 * Whether a changed pane API declaration only added something a pane can ignore. Each question is
 * answered on the parsed declarations, never on their text, so a `// uses` line or a changed
 * spacing is not a change. Anything this file cannot prove additive is a change.
 */
import ts from "typescript";
import { canonicalDeclarations } from "./pane-api-enums.ts";

type Edit = "same" | "extended" | "changed";

function parse(text: string): readonly ts.Statement[] {
  // The enum order is not part of the surface (`pane-api-enums.ts (./scripts/gen/pane-api-enums.ts:1)`), so both sides are read in it.
  const canonical = canonicalDeclarations(text);
  return ts.createSourceFile("declaration.d.ts", canonical, ts.ScriptTarget.Latest, true)
    .statements;
}

function nodeText(node: ts.Node | undefined): string {
  return node === undefined ? "" : node.getText();
}

function listText(nodes: readonly ts.Node[] | undefined): string {
  return (nodes ?? []).map(nodeText).join("\u0000");
}

/** A member a caller may leave out: `name?: T` or `name?(): T`. */
function isOptionalMember(member: ts.TypeElement): boolean {
  return (
    (ts.isPropertySignature(member) || ts.isMethodSignature(member)) &&
    member.questionToken !== undefined
  );
}

/** A parameter list that keeps every old parameter and ends in new ones a caller may leave out. */
function extendsParameters(
  before: ts.NodeArray<ts.ParameterDeclaration>,
  after: ts.NodeArray<ts.ParameterDeclaration>,
): boolean {
  if (after.length < before.length) return false;
  if (before.some((parameter, at) => nodeText(parameter) !== nodeText(after[at]))) return false;
  return after
    .slice(before.length)
    .every(
      (parameter) =>
        parameter.questionToken !== undefined || parameter.dotDotDotToken !== undefined,
    );
}

/** A function or method whose only difference is trailing optional parameters. */
function editSignature(
  before: ts.FunctionDeclaration | ts.MethodSignature,
  after: ts.FunctionDeclaration | ts.MethodSignature,
): Edit {
  if (before.kind !== after.kind) return "changed";
  const sameHeader =
    listText(before.modifiers) === listText(after.modifiers) &&
    nodeText(before.name) === nodeText(after.name) &&
    nodeText(before.questionToken) === nodeText(after.questionToken) &&
    listText(before.typeParameters) === listText(after.typeParameters) &&
    nodeText(before.type) === nodeText(after.type);
  if (!sameHeader) return "changed";
  if (listText(before.parameters) === listText(after.parameters)) return "same";
  return extendsParameters(before.parameters, after.parameters) ? "extended" : "changed";
}

/** Members in the same order, where each new one is optional or an extended method of an old one. */
function editMembers(before: readonly ts.TypeElement[], after: readonly ts.TypeElement[]): Edit {
  let at = 0;
  let edit: Edit = "same";
  for (const member of after) {
    const old = before[at];
    if (old !== undefined && nodeText(old) === nodeText(member)) {
      at += 1;
    } else if (old !== undefined && ts.isMethodSignature(old) && ts.isMethodSignature(member)) {
      const nested = editSignature(old, member);
      if (nested === "changed") {
        if (!isOptionalMember(member)) return "changed";
        edit = "extended";
      } else {
        at += 1;
        if (nested === "extended") edit = "extended";
      }
    } else if (isOptionalMember(member)) {
      edit = "extended";
    } else return "changed";
  }
  return at === before.length ? edit : "changed";
}

function editStatement(before: ts.Statement, after: ts.Statement): Edit {
  if (nodeText(before) === nodeText(after)) return "same";
  if (ts.isInterfaceDeclaration(before) && ts.isInterfaceDeclaration(after)) {
    const sameHeader =
      listText(before.modifiers) === listText(after.modifiers) &&
      nodeText(before.name) === nodeText(after.name) &&
      listText(before.typeParameters) === listText(after.typeParameters) &&
      listText(before.heritageClauses) === listText(after.heritageClauses);
    return sameHeader ? editMembers(before.members, after.members) : "changed";
  }
  if (ts.isTypeAliasDeclaration(before) && ts.isTypeAliasDeclaration(after)) {
    const sameHeader =
      listText(before.modifiers) === listText(after.modifiers) &&
      nodeText(before.name) === nodeText(after.name) &&
      listText(before.typeParameters) === listText(after.typeParameters);
    if (sameHeader && ts.isTypeLiteralNode(before.type) && ts.isTypeLiteralNode(after.type)) {
      return editMembers(before.type.members, after.type.members);
    }
    return "changed";
  }
  if (ts.isFunctionDeclaration(before) && ts.isFunctionDeclaration(after)) {
    return editSignature(before, after);
  }
  return "changed";
}

/**
 * How `after` differs from `before`: `same` when the declarations read alike, `extended` when it
 * only adds optional members or trailing optional parameters, `changed` for anything else.
 */
export function editOf(before: string, after: string): Edit {
  const old = parse(before);
  const next = parse(after);
  if (old.length !== next.length) return "changed";
  let edit: Edit = "same";
  for (const [at, statement] of old.entries()) {
    const other = next[at];
    const nested = other === undefined ? "changed" : editStatement(statement, other);
    if (nested === "changed") return "changed";
    if (nested === "extended") edit = "extended";
  }
  return edit;
}
