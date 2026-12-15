import { childProcesses } from "@pane-ade/loader/self-command";
import { BUILTIN_CHILDREN } from "./children.ts";

for (const [id, load] of Object.entries(BUILTIN_CHILDREN)) childProcesses.set(id, load);

await import("@pane-ade/loader/child-host");
