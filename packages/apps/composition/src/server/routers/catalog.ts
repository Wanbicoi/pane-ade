import { type PanePackageEntry, panePackageEntrySchema } from "@pane-ade/protocol";
import { t } from "@pane-ade/sdk/server";
import { z } from "zod";
import type { Catalog } from "../../shared/catalog.ts";

const jsonSchema = z.record(z.string(), z.unknown());

const paneEntrySchema = z.object({
  type: z.string(),
  singleton: z.boolean(),
  defaultFloating: z.boolean(),
  configSchema: jsonSchema,
  defaultConfig: z.unknown(),
});

const commandEntrySchema = z.object({
  id: z.string(),
  title: z.string(),
  group: z.string(),
});

const procedureEntrySchema = z.object({
  path: z.string(),
  type: z.enum(["query", "mutation", "subscription"]),
  input: jsonSchema.nullable(),
});

export type ProcedureEntry = z.infer<typeof procedureEntrySchema>;

const procedureTypes = ["query", "mutation", "subscription"] as const;

function isProcedureType(value: unknown): value is ProcedureEntry["type"] {
  return procedureTypes.some((type) => type === value);
}

function readDefinition(procedure: unknown) {
  if (typeof procedure !== "function" || !("_def" in procedure)) return undefined;
  const definition = procedure._def;
  if (typeof definition !== "object" || definition === null) return undefined;
  if (!("type" in definition) || !isProcedureType(definition.type)) return undefined;
  const inputs =
    "inputs" in definition && Array.isArray(definition.inputs) ? definition.inputs : [];
  return { type: definition.type, inputs: inputs.filter((input) => input instanceof z.ZodType) };
}

/**
 * NOTE: One input as JSON Schema without the `$schema` banner, which only repeats on
 * every entry. `unrepresentable: "any"` keeps a transform or a date from
 * failing the whole listing.
 */
function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _banner, ...rest } = jsonSchema.parse(
    z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }),
  );
  return rest;
}

function inputSchema(inputs: readonly z.ZodType[]): ProcedureEntry["input"] {
  const schemas = inputs.map(toJsonSchema);
  if (schemas.length === 0) return null;
  return schemas.length === 1 && schemas[0] ? schemas[0] : { allOf: schemas };
}

// @unit composition.trpc-procedures List every procedure with its type and input schema
// Read from the merged router itself, so a procedure a pane adds is
// listed without anyone editing a table. An agent calls this before `call`.
export function describeProcedures(router: {
  _def: { procedures: Record<string, unknown> };
}): ProcedureEntry[] {
  const entries: ProcedureEntry[] = [];
  for (const [path, procedure] of Object.entries(router._def.procedures)) {
    const definition = readDefinition(procedure);
    if (definition) {
      entries.push({ path, type: definition.type, input: inputSchema(definition.inputs) });
    }
  }
  return entries.sort((a, b) => a.path.localeCompare(b.path));
}

interface CatalogRouterDeps {
  catalog: Catalog;
  panePackages: () => readonly PanePackageEntry[];
  /** NOTE: Lists the merged router, which does not exist yet when this fragment is built. */
  procedures: () => readonly ProcedureEntry[];
}

const catalogSchema = z.object({
  panes: z.array(paneEntrySchema),
  commands: z.array(commandEntrySchema),
  panePackages: z.array(panePackageEntrySchema),
});

// @unit composition.trpc-catalog-get Read pane types, commands and pane packages
// Each pane type carries the JSON Schema of the config it accepts, so an
// agent knows what `pane.create` takes without reading source.
function readCatalog(deps: CatalogRouterDeps): z.infer<typeof catalogSchema> {
  return {
    panes: Object.values(deps.catalog.panes).map((definition) => ({
      type: definition.type,
      singleton: definition.singleton ?? false,
      defaultFloating: definition.defaultFloating ?? false,
      configSchema: toJsonSchema(definition.configSchema),
      defaultConfig: definition.defaultConfig,
    })),
    commands: deps.catalog.commands.commands.map(({ id, title, group }) => ({ id, title, group })),
    panePackages: [...deps.panePackages()],
  };
}

// @unit composition.trpc-catalog tRPC fragment that says what the running server offers
// Pane types, commands and pane packages come from the running boot, so a user
// pane shows up here; the procedure list comes from the router.
export function createCatalogRouter(deps: CatalogRouterDeps) {
  return t.router({
    catalog: t.router({
      // @call composition.trpc-catalog-get Read pane types, commands and pane packages
      get: t.procedure.output(catalogSchema).query(() => readCatalog(deps)),
      // @call composition.trpc-procedures List procedures with their input schemas
      procedures: t.procedure
        .output(z.array(procedureEntrySchema))
        .query(() => [...deps.procedures()]),
    }),
  });
}
