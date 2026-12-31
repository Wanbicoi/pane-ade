import { createContext } from "react";

/** Each drawn field's label by its form and name, so a click's message can name the answers. */
export const CardLabels = createContext<Map<string, string>>(new Map());

/** The transcript entry of the card being drawn, so a row inside it cites the card. */
export const CardEntryId = createContext("");

/** The key a field's label is kept under: its form, then its name. */
export const labelKey = (form: string | undefined, name: string): string => `${form ?? ""}/${name}`;
