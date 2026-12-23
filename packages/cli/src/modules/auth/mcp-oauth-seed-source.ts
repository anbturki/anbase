/** Wraps the generated mcp() plugin: `${MCP_SEED_WRAPPER}(mcp(providerOptions))`. */
export const MCP_SEED_WRAPPER = "deferringResourceSeed";

/** The end of better-auth's drizzle adapter error for a model its schema object lacks. */
export const UNDECLARED_MODEL_MESSAGE = "was not found in the schema object";

/** The drizzle adapter's error for `model` (@better-auth/drizzle-adapter 1.7.7, getSchema). */
export function undeclaredModelMessage(model: string): string {
  return `The model "${model}" ${UNDECLARED_MODEL_MESSAGE}`;
}

/** A message @better-auth/oauth-provider's MISSING_TABLE_PATTERN reads as a missing table. */
export function missingTableMessage(model: string): string {
  return `relation "${model}" does not exist`;
}

/** auth-mcp.ts's resource seed guard, for the configured oauthResource model name. */
export function mcpSeedGuardSource(resourceModel: string): string {
  return `
// The resource seed waits for the first lookup when its table is missing, but
// the drizzle adapter words a table the schema does not declare yet (before
// auth generate writes it) differently, so plugin init failed
// (better-auth/better-auth#11294). Safe to delete once
// @better-auth/oauth-provider's seed treats an undeclared drizzle model as a
// missing table.
const UNDECLARED_RESOURCE_MESSAGE = ${JSON.stringify(undeclaredModelMessage(resourceModel))};
// Must keep matching @better-auth/oauth-provider's missing-table pattern
// (/relation.*does not exist/i), or the seed fails init again.
const MISSING_TABLE_MESSAGE = ${JSON.stringify(missingTableMessage(resourceModel))};

function undeclaredAsMissing(adapter: DBAdapter): DBAdapter {
  return {
    ...adapter,
    findOne: async <T>(query: Parameters<DBAdapter["findOne"]>[0]) => {
      try {
        return await adapter.findOne<T>(query);
      } catch (error) {
        const undeclared =
          error instanceof Error && error.message.includes(UNDECLARED_RESOURCE_MESSAGE);
        if (!undeclared) throw error;
        throw new Error(MISSING_TABLE_MESSAGE, { cause: error });
      }
    },
  };
}

function ${MCP_SEED_WRAPPER}<Plugin extends BetterAuthPlugin>(plugin: Plugin): Plugin {
  const { init } = plugin;
  if (init === undefined) return plugin;
  return {
    ...plugin,
    init: (ctx: Parameters<typeof init>[0]) =>
      init({ ...ctx, adapter: undeclaredAsMissing(ctx.adapter) }),
  };
}
`;
}
