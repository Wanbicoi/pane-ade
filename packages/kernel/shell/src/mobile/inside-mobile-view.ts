import { createContext } from "react";

/**
 * True inside a mobile view's body. A mobile preview pane reads it: a preview shown inside
 * the mobile view it previews would draw that view again, without end.
 */
export const InsideMobileView = createContext(false);
