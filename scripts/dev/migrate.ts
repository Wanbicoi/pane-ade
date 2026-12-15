#!/usr/bin/env bun
import { loadPaneAdeConfig, MIGRATIONS } from "@pane-ade/composition/server";
import { PaneAdeError } from "@pane-ade/core";
import { migrate, openDatabase } from "@pane-ade/db";

async function main(): Promise<void> {
  const config = loadPaneAdeConfig({
    path: process.argv[2] ?? process.env.PANE_ADE_CONFIG,
  });
  const db = openDatabase(config.database);
  try {
    const results = await migrate(db, MIGRATIONS);
    for (const result of results) {
      console.log(`${result.status}: ${result.migrationName}`);
    }
    if (results.length === 0) console.log("database is up to date");
  } finally {
    await db.destroy();
  }
}

void main().catch((error: unknown) => {
  if (error instanceof PaneAdeError) {
    console.error(`pane-ade: ${error.message}`);
    process.exit(1);
  }
  throw error;
});
