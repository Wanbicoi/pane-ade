import type { ReactElement } from "react";

// @unit client.loading-screen Cover the shell until config and custom CSS are ready
// Uses structural CSS only, so it is visible before the custom
// stylesheet arrives.
export function LoadingScreen(): ReactElement {
  return (
    <div data-pane-ade-slot="loading-screen" role="status" aria-live="polite" aria-busy="true">
      <div data-pane-ade-slot="loading-mark">pane-ade</div>
      <div data-pane-ade-slot="loading-dots" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
      <p data-pane-ade-slot="loading-label">loading…</p>
    </div>
  );
}
