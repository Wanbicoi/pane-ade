#!/usr/bin/env bun
import { SERVER_MANIFESTS } from "../../packages/apps/composition/src/server/registry.generated.ts";
// @unit check.services Fail when the built-in service graph is broken
// Every built-in server manifest's `requires` must have a provider in
// the built-ins or be provided by the kernel itself, no key has two
// providers, and there are no cycles. User panes are checked by the loader
// at load time, not here.
import { errorMessage } from "../../packages/kernel/core/src/errors.ts";
import { planServices } from "../../packages/sdk/src/server/services.ts";
import { KERNEL } from "../../packages/sdk/src/shared/kernel.ts";

try {
  const plan = planServices(SERVER_MANIFESTS, [KERNEL.id]);
  if (plan.failed.size === 0) {
    console.log(`[services] ok: ${plan.order.join(" -> ")}`);
  } else {
    for (const [id, reason] of plan.failed) console.error(`[services] ${id}: ${reason}`);
    process.exit(1);
  }
} catch (error) {
  console.error(`[services] ${errorMessage(error)}`);
  process.exit(1);
}
