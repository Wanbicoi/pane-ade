import { describe, expect, test } from "bun:test";
import { editOf } from "./pane-api-additive.ts";

const props = (...members: string[]) => `export interface Props {\n${members.join("\n")}\n}`;

describe("a zod enum", () => {
  test("reads alike in any order of its members", () => {
    const a = 'export declare const s: z.ZodEnum<{ builtin: "builtin"; user: "user"; }>;';
    const b = 'export declare const s: z.ZodEnum<{ user: "user"; builtin: "builtin"; }>;';
    expect(editOf(a, b)).toBe("same");
    const c = 'export declare const s: z.ZodEnum<{ builtin: "builtin"; }>;';
    expect(editOf(a, c)).toBe("changed");
  });
});

describe("an interface or object type", () => {
  test("reads alike when only a comment differs", () => {
    expect(editOf(props("a: string;"), `${props("a: string;")}\n// uses x#Y`)).toBe("same");
    expect(editOf('export type K = "a  b";', 'export type K = "a b";')).toBe("changed");
  });

  test("is extended by an optional property or method, wherever it lands", () => {
    expect(editOf(props("a: string;"), props("a: string;", "b?: number;"))).toBe("extended");
    expect(editOf(props("a: string;"), props("b?(): void;", "a: string;"))).toBe("extended");
  });

  test("is changed by a required member, a removed member or a reordered one", () => {
    expect(editOf(props("a: string;"), props("a: string;", "b: number;"))).toBe("changed");
    expect(editOf(props("a: string;", "b?: number;"), props("a: string;"))).toBe("changed");
    expect(editOf(props("a: string;", "b: number;"), props("b: number;", "a: string;"))).toBe(
      "changed",
    );
  });

  test("is changed by a member whose type changed, even to a wider one", () => {
    expect(editOf(props("a: string;"), props("a: string | number;"))).toBe("changed");
    expect(editOf(props("a: string;"), props("a?: string;"))).toBe("changed");
  });

  test("is changed by a new type parameter, base type or name", () => {
    expect(editOf(props("a: 1;"), "export interface Props<T> {\na: 1;\n}")).toBe("changed");
    expect(editOf(props("a: 1;"), "export interface Props extends Base {\na: 1;\n}")).toBe(
      "changed",
    );
    expect(editOf(props("a: 1;"), "export interface Other {\na: 1;\n}")).toBe("changed");
  });

  test("reads the members of a type alias that is an object type", () => {
    const alias = (...members: string[]) => `export type Props = {\n${members.join("\n")}\n};`;
    expect(editOf(alias("a: 1;"), alias("a: 1;", "b?: 2;"))).toBe("extended");
    expect(editOf(alias("a: 1;"), alias("a: 1;", "b: 2;"))).toBe("changed");
    expect(editOf("export type Id = string;", "export type Id = string | number;")).toBe("changed");
  });
});

describe("a function or method", () => {
  const fn = (parameters: string) => `export declare function open(${parameters}): void;`;

  test("is extended by trailing optional parameters", () => {
    expect(editOf(fn("a: string"), fn("a: string, b?: number"))).toBe("extended");
    expect(editOf(fn("a: string"), fn("a: string, ...rest: number[]"))).toBe("extended");
  });

  test("is changed by a required parameter, a changed one or a leading one", () => {
    expect(editOf(fn("a: string"), fn("a: string, b: number"))).toBe("changed");
    expect(editOf(fn("a: string"), fn("a: number"))).toBe("changed");
    expect(editOf(fn("a: string"), fn("b?: number, a: string"))).toBe("changed");
    expect(editOf(fn("a: string, b: number"), fn("a: string"))).toBe("changed");
  });

  test("is changed by another return type or type parameters", () => {
    expect(editOf(fn("a: string"), "export declare function open(a: string): number;")).toBe(
      "changed",
    );
    expect(editOf(fn("a: string"), "export declare function open<T>(a: string): void;")).toBe(
      "changed",
    );
  });

  test("a method of an interface is extended the same way", () => {
    expect(editOf(props("run(a: string): void;"), props("run(a: string, b?: number): void;"))).toBe(
      "extended",
    );
    expect(editOf(props("run(a: string): void;"), props("run(a: string, b: number): void;"))).toBe(
      "changed",
    );
  });
});

describe("anything else", () => {
  test("is changed, including a class, a const and text that is not a declaration", () => {
    expect(editOf("export declare const a: 1;", "export declare const a: 2;")).toBe("changed");
    expect(
      editOf(
        "export declare class A {\n  x(): void;\n}",
        "export declare class A {\n  x(): void;\n  y?(): void;\n}",
      ),
    ).toBe("changed");
    expect(editOf("b1", "b2")).toBe("changed");
  });

  test("is changed when the number of declarations differs", () => {
    expect(
      editOf("export declare const a: 1;", "export declare const a: 1;\nexport type B = 1;"),
    ).toBe("changed");
  });
});
