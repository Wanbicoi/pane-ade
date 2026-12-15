import { beforeEach, describe, expect, test } from "bun:test";
import { createUiStore } from "./store.ts";

const useStore = createUiStore();

const push = (colorScheme: string) => ({
  keymap: { leader: "ctrl+b", timeoutMs: 1000, bindings: {} },
  sections: { ui: { colorScheme } },
  customCss: true,
});

beforeEach(() => {
  useStore.setState({ config: null, systemDark: false, colorScheme: "light", customCssRev: 0 });
});

describe("color scheme in the store", () => {
  test("a fixed mode picks its scheme and bumps the stylesheet revision once", () => {
    useStore.getState().applyConfig(push("dark"));
    expect(useStore.getState().colorScheme).toBe("dark");
    const rev = useStore.getState().customCssRev;

    useStore.getState().applyConfig(push("dark"));
    expect(useStore.getState().customCssRev).toBe(rev);
  });

  test("system follows the browser preference", () => {
    useStore.getState().applyConfig(push("system"));
    expect(useStore.getState().colorScheme).toBe("light");

    useStore.getState().setSystemDark(true);

    expect(useStore.getState().colorScheme).toBe("dark");
  });

  test("a browser change under a fixed mode does not reload the stylesheet", () => {
    useStore.getState().applyConfig(push("light"));
    const rev = useStore.getState().customCssRev;

    useStore.getState().setSystemDark(true);

    expect(useStore.getState().colorScheme).toBe("light");
    expect(useStore.getState().customCssRev).toBe(rev);
  });
});
