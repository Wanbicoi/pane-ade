import { describe, expect, test } from "bun:test";
import { skeleton } from "./markup.ts";

describe("skeleton and svg", () => {
  test("keeps the children of an svg that carry a slot", () => {
    const { html, slots } = skeleton(
      '<svg data-pane-ade-slot="lanes"><path data-pane-ade-slot="edge" d="M 0 0"></path>' +
        '<circle data-pane-ade-slot="node" cx="1"></circle></svg>',
    );

    expect([...slots].sort()).toEqual(["edge", "lanes", "node"]);
    expect(html).toContain('<path data-pane-ade-slot="edge" />');
    expect(html).toContain('<circle data-pane-ade-slot="node" />');
  });

  test("still drops the guts of an svg that carry no slot", () => {
    const { html, slots } = skeleton(
      '<span data-pane-ade-slot="icon"><svg><path d="M 0 0"></path><g><circle></circle></g></svg></span>',
    );

    expect([...slots]).toEqual(["icon"]);
    expect(html).not.toContain("path");
    expect(html).not.toContain("circle");
  });
});
