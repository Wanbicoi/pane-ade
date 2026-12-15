/* A Markdown file imported as text (`with { type: "text" }`), so a compiled program carries it. */
declare module "*.md" {
  const text: string;
  export default text;
}
