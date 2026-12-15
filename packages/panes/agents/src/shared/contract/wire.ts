import { oscReportSchema } from "@pane-ade/contracts/terminal";
import { defineContract } from "@pane-ade/sdk";
import { z } from "zod";
import { agentRecordSchema } from "./record.ts";

const pane = z.tuple([z.string()]);

/** The agents service as it crosses a process boundary. Bump `minor` for additions, `major` for breaks. */
export const AGENTS_CONTRACT = defineContract({
  id: "agents",
  version: { major: 1, minor: 1 },
  methods: {
    list: { params: z.tuple([]), result: z.array(agentRecordSchema), exposure: "both" },
    handleReport: { params: z.tuple([z.string(), oscReportSchema]), result: z.null() },
    handlePrompt: { params: pane, result: z.null() },
    handleReset: { params: pane, result: z.null() },
    handleExit: { params: pane, result: z.null() },
  },
  events: { changed: { subscribe: "onChange", payload: z.array(agentRecordSchema) } },
});
