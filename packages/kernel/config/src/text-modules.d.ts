/* A CSS file imported as text (`with { type: "text" }`), so a compiled program carries it. */
declare module "*.css" {
  const text: string;
  export default text;
}

/* The starter config, imported as text so a compiled program carries it. */
declare module "*/starter/pane-ade.json" {
  const text: string;
  export default text;
}
