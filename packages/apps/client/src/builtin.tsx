import { KERNEL_PANES } from "@pane-ade/composition";
import { CONTRACT_VERSION } from "@pane-ade/sdk";
import type { ClientManifest, PaneView } from "@pane-ade/sdk/client";
import {
  BarPane,
  DoctorPane,
  MobilePreviewPane,
  searchShell,
  useWorkspacesHeader,
  WorkspaceIcons,
  WorkspacesPane,
} from "@pane-ade/shell";
import { reportError, workbench } from "@pane-ade/ui";
import { newPaneRequest } from "./new-pane.ts";

// @unit client.pane-workspaces Workspaces pane #pane
// The built-in navigation pane: the projects the user has open.
const workspacesView: PaneView = {
  // @call client.workspaces-pane See every workspace
  // @call client.workspace-row Click a workspace to switch to it, or remove it
  // @call ui.add-workspace-by-pick Pick a folder in search to add a workspace
  // @call client.pane-workspaces-commands Commands
  icon: "folder-tree",
  title: () => "workspaces",
  View: () => <WorkspacesPane />,
};

// @unit client.pane-doctor Doctor pane #pane
// A floating report of the install's health: version and changes, server, config,
// theme, database, every pane. It only reports.
const doctorView: PaneView = {
  // @call client.doctor-pane See what needs attention and how the install is set up
  // @call client.pane-doctor-commands Commands
  icon: "stethoscope",
  title: () => "doctor",
  View: () => <DoctorPane />,
};

// @unit client.pane-mobile-preview Mobile preview pane #pane
// The mobile view in a phone-sized frame, so the desktop can try what the
// phone shows without a phone.
const mobilePreviewView: PaneView = {
  // @call client.mobile-preview-pane Show the mobile view in a phone-sized frame
  // @call client.pane-mobile-preview-commands Commands
  icon: "smartphone",
  title: () => "mobile preview",
  View: ({ pane }) => <MobilePreviewPane pane={pane} />,
};

// @unit client.pane-bar Bar pane #pane
// The bar of command buttons and menus, alone on its dock side. It hosts what
// panes contribute to it, so it is shell chrome rather than a pane package.
const barView: PaneView = {
  // @call client.bar-pane See the command buttons and menus the panes publish
  icon: "panel-top",
  title: () => "bar",
  View: ({ pane }) => <BarPane pane={pane} />,
};

// @unit client.builtin-pane Contribute the built-in bar, navigation, search and mobile preview panes
// The bar, the workspaces list, the search over commands, workspaces and panes,
// and the mobile preview host or project kernel state, so they live in the shell
// rather than in a pane.
export const builtinManifest: ClientManifest = {
  id: "builtin",
  version: "0.1.0",
  contract: CONTRACT_VERSION,
  panes: {
    workspaces: KERNEL_PANES.workspaces,
    search: KERNEL_PANES.search,
    doctor: KERNEL_PANES.doctor,
    "mobile-preview": KERNEL_PANES["mobile-preview"],
    bar: KERNEL_PANES.bar,
  },
  views: {
    bar: barView,
    workspaces: workspacesView,
    doctor: doctorView,
    "mobile-preview": mobilePreviewView,
    ...searchShell.views,
  },
  // The shell's own panes register their header hooks here, as the search pane's views do above.
  paneHeader: { workspaces: useWorkspacesHeader },
  // @call client.bar-workspace-icons Show each workspace as an icon on the bar
  barWidgets: { workspaces: { side: "left", Widget: WorkspaceIcons } },
  searchProviders: searchShell.searchProviders,
  activate: searchShell.activate,
  // @unit client.pane-workspaces-commands Commands
  commandHandlers: {
    ...searchShell.commandHandlers,
    // @call client.cmd-new-pane pane.new — New pane of a type
    // @unit client.cmd-new-pane pane.new — open a pane of any type, with the config and placement its args give
    "pane.new": (args) => {
      // @call ui.open Create the pane the args name, where the args place it
      workbench.open(newPaneRequest(args)).catch((error: unknown) => {
        reportError(error, { source: "command.pane.new", key: "command.pane.new" });
      });
    },
    // @call client.cmd-new-workspaces pane.newWorkspaces — New workspaces pane
    // @call client.cmd-focus-workspaces pane.focusWorkspaces — Focus workspaces pane
    // @unit client.cmd-new-workspaces pane.newWorkspaces — open the workspaces pane
    "pane.newWorkspaces": () => {
      // @call ui.open Create another workspaces pane
      void workbench.open({ target: { kind: "pane", type: "workspaces" }, duplicate: true });
    },
    // @unit client.cmd-focus-workspaces pane.focusWorkspaces — jump to the workspaces pane
    "pane.focusWorkspaces": () => {
      // @call ui.open Reveal the workspaces pane, creating it if absent (it is a singleton)
      void workbench.open({ target: { kind: "pane", type: "workspaces" } });
    },
    // @unit client.pane-doctor-commands Commands
    // @call client.cmd-new-doctor pane.newDoctor — Doctor
    // @unit client.cmd-new-doctor pane.newDoctor — open the doctor pane
    "pane.newDoctor": () => {
      // @call ui.open Reveal the doctor, creating it if absent (it is a singleton)
      void workbench.open({ target: { kind: "pane", type: "doctor" } });
    },
    // @unit client.pane-mobile-preview-commands Commands
    // @call client.cmd-new-mobile-preview pane.newMobilePreview — Mobile preview pane
    // @unit client.cmd-new-mobile-preview pane.newMobilePreview — open the mobile preview pane
    "pane.newMobilePreview": () => {
      // @call ui.open Reveal the mobile preview, creating it if absent (it is a singleton)
      void workbench.open({ target: { kind: "pane", type: "mobile-preview" } });
    },
  },
};
