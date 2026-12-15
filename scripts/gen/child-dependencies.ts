/** The pane packages that have a child but that the program's package does not depend on, so its generated registry of children could not import them. */
export function missingChildDependencies(
  panes: readonly { readonly pkg: string; readonly hasChild: boolean }[],
  dependencies: Readonly<Record<string, string>> | undefined,
): string[] {
  return panes.filter((pane) => pane.hasChild && !dependencies?.[pane.pkg]).map((pane) => pane.pkg);
}
