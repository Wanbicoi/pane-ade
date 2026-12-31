/*
 * The pane API's declarations, with the members of each zod enum put in name order. The compiler
 * orders a union's members by when it first met each one, which moves with the files a program
 * loads, so the same source can print its enum either way. Compared and written in this order, a
 * declaration changes only when one of its members does.
 */
import ts from "typescript";

const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });

/**
 * The members of a zod enum's type (`ZodEnum<{ builtin: "builtin"; user: "user" }>`) are the
 * members of a union, which the compiler orders by when it first met each one. That order moves
 * with the files a program loads, so the text is sorted by name: the surface then changes only
 * when a member does.
 */
export function sortedEnumMembers(statement: ts.Statement): ts.Statement {
  const memberName = (member: ts.TypeElement): string =>
    ts.isPropertySignature(member) &&
    (ts.isIdentifier(member.name) || ts.isStringLiteral(member.name))
      ? member.name.text
      : "";
  const referredName = (name: ts.EntityName): string =>
    ts.isQualifiedName(name) ? name.right.text : name.text;
  const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  const visit = (context: ts.TransformationContext) => {
    const visitor = (node: ts.Node): ts.Node => {
      const argument = ts.isTypeReferenceNode(node) ? node.typeArguments?.[0] : undefined;
      if (
        ts.isTypeReferenceNode(node) &&
        referredName(node.typeName) === "ZodEnum" &&
        argument !== undefined &&
        ts.isTypeLiteralNode(argument)
      ) {
        const literal = argument;
        const members = [...literal.members].sort((a, b) =>
          compareText(memberName(a), memberName(b)),
        );
        return ts.factory.updateTypeReferenceNode(
          node,
          node.typeName,
          ts.factory.createNodeArray([
            ts.factory.updateTypeLiteralNode(literal, ts.factory.createNodeArray(members)),
          ]),
        );
      }
      return ts.visitEachChild(node, visitor, context);
    };
    return (root: ts.Statement) => ts.visitNode(root, visitor, ts.isStatement);
  };
  const [transformed] = ts.transform(statement, [visit]).transformed;
  return transformed ?? statement;
}

/** The declarations in `text`, printed with each zod enum's members in name order. */
export function canonicalDeclarations(text: string): string {
  const file = ts.createSourceFile("declaration.d.ts", text, ts.ScriptTarget.Latest, true);
  return file.statements
    .map((statement) =>
      printer.printNode(ts.EmitHint.Unspecified, sortedEnumMembers(statement), file).trim(),
    )
    .join("\n");
}
