import * as sdk from "@pane-ade/sdk";
import * as sdkClient from "@pane-ade/sdk/client";
import * as ui from "@pane-ade/ui";
import * as React from "react";
import * as jsxRuntime from "react/jsx-runtime";
import * as ReactDOM from "react-dom";
import * as ReactDOMClient from "react-dom/client";

// @unit client.register-host-modules Expose the shell's own modules to user pane bundles
// A pane bundle leaves React, `@pane-ade/ui` and the SDK as bare imports.
// The import map in index.html sends each to a stub that reads this registry,
// so every pane shares the shell's single React and UI store. Registered
// before any pane is imported.
export function registerHostModules(): void {
  Reflect.set(globalThis, "__ADE_HOST__", {
    react: React,
    "react/jsx-runtime": jsxRuntime,
    "react-dom": ReactDOM,
    "react-dom/client": ReactDOMClient,
    "@pane-ade/ui": ui,
    "@pane-ade/sdk": sdk,
    "@pane-ade/sdk/client": sdkClient,
  });
}
