import type { ConfigSection, MarkdownConfig } from "@pane-ade/core";
import { markdownConfigSchema } from "@pane-ade/core";
import { zodConfigSection } from "@pane-ade/core/config";

// @unit config.parse-markdown-section Validate the markdown config section
// `fileLinks.placement` says where a markdown file link opens. The schema lives in core
// because the browser reads the same section.
export const markdownConfigSection: ConfigSection<MarkdownConfig> = zodConfigSection({
  key: "markdown",
  schema: markdownConfigSchema.prefault({}),
});
