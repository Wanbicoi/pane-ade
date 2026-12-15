import { describe, expect, test } from "bun:test";
import { rawControls } from "./raw-controls.ts";

const lines = (text: string): number[] => rawControls(text).map((control) => control.line);

describe("raw controls", () => {
  test("flags a raw control with no slot", () => {
    expect(lines("const a = <button onClick={go}>go</button>;")).toEqual([1]);
    expect(lines("const a = <input value={v} />;")).toEqual([1]);
  });

  test("a spread does not stand in for a slot", () => {
    expect(lines("const a = <button {...props} />;")).toEqual([1]);
  });

  test("allows a raw control with its own pane slot", () => {
    expect(lines('const a = <button data-pane-ade-slot="stack-tab" />;')).toEqual([]);
    expect(lines('const a = <textarea data-pane-ade-slot="notes" />;')).toEqual([]);
  });

  test("flags a raw control that sets the shared slot", () => {
    expect(lines('const a = <button data-pane-ade-slot="button" />;')).toEqual([1]);
    expect(lines('const a = <input data-pane-ade-slot="input" />;')).toEqual([1]);
  });

  test("flags a raw checkbox even with a slot", () => {
    expect(lines('const a = <input type="checkbox" data-pane-ade-slot="todo-check" />;')).toEqual([
      1,
    ]);
  });

  test("ignores the primitives and other elements", () => {
    expect(lines("const a = <><Button /><Input /><Checkbox /><Toggle /><span /></>;")).toEqual([]);
  });
});
