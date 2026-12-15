export const MARKDOWN_EXTENSIONS = [".md", ".markdown"] as const;

// @unit editor.is-markdown-path Check whether a path has a markdown extension
export function isMarkdownPath(path: string): boolean {
  return /\.(md|markdown)$/i.test(path);
}
