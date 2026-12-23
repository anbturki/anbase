import { RESOURCE_OPERATIONS } from "@anbase/resource/constants";
import { SEEDED_HEADER } from "../../../modules/extension";
import { RESOURCE_PACKAGE } from "../../../modules/paths";
import type { PaginationKind } from "../answers";
import {
  CREATED_AT_KEY,
  DELETED_AT_KEY,
  ID_KEY,
  indent,
  literal,
  managedKeys,
  type RenderContext,
} from "./context";
import { SESSION_EXPORT } from "./session";

/** The repository options each pagination kind adds. */
const PAGINATION_OPTIONS = {
  keyset: (context: RenderContext) =>
    context.resource.answers.timestamps
      ? [`sort: ${literal(CREATED_AT_KEY)},`]
      : [],
} as const satisfies Record<
  PaginationKind,
  (context: RenderContext) => string[]
>;

/** The names every feature file exports, so the files and tests agree on them. */
export function featureExports(context: RenderContext) {
  const { camel, pascal } = context.names;
  return {
    schemas: `${camel}Schemas`,
    repository: `${camel}Repository`,
    service: `${camel}Service`,
    routes: `${camel}Routes`,
    createRoutes: `create${pascal}Routes`,
  } as const;
}

/** Feature file stems, imported by each other as `./<stem>`. */
export const FEATURE_FILES = {
  schemas: "schemas",
  repository: "repository",
  service: "service",
  routes: "routes",
} as const;

export function schemasSource(context: RenderContext): string {
  const { names, dbPackage } = context;
  const exported = featureExports(context);
  const managed = managedKeys(context).map((key) => `${key}: true,`);
  return `${SEEDED_HEADER}
import { createResourceSchemas } from "${RESOURCE_PACKAGE}/zod";
import { ${names.pluralCamel} } from "${dbPackage}";

/** The create and update bodies: every column but the ones the server sets. Extend or refine them here. */
export const ${exported.schemas} = createResourceSchemas(${names.pluralCamel}, {
  managed: {
${indent(managed, 2)}
  },
});
`;
}

export function repositorySource(context: RenderContext): string {
  const { names, dbPackage, resource } = context;
  const exported = featureExports(context);
  const options = [`name: ${literal(names.snake)},`, `id: ${literal(ID_KEY)},`];
  if (resource.scopeKey !== undefined) {
    options.push(`scope: ${literal(resource.scopeKey)},`);
  }
  options.push(...PAGINATION_OPTIONS[resource.answers.pagination](context));
  if (resource.answers.softDelete) {
    options.push(`softDelete: ${literal(DELETED_AT_KEY)},`);
  }
  options.push(
    `pageSize: { default: ${resource.answers.pageSize}, max: ${resource.answers.maxPageSize} },`,
  );
  return `${SEEDED_HEADER}
import { createDrizzleRepository } from "${RESOURCE_PACKAGE}/drizzle";
import { database, ${names.pluralCamel} } from "${dbPackage}";

export const ${exported.repository} = createDrizzleRepository(() => database.db, ${names.pluralCamel}, {
${indent(options, 1)}
});
`;
}

export function serviceSource(context: RenderContext): string {
  const { names } = context;
  const exported = featureExports(context);
  return `${SEEDED_HEADER}
import { createResourceService } from "${RESOURCE_PACKAGE}";
import { ${exported.repository} } from "./${FEATURE_FILES.repository}";

/** Hooks, overrides and plugins go in a third argument: { hooks: { beforeCreate } }. */
export const ${exported.service} = createResourceService(${exported.repository}, {
  name: ${literal(names.snake)},
});
`;
}

export function routesSource(context: RenderContext): string {
  const { resource, sessionSpecifier } = context;
  const exported = featureExports(context);
  const served = RESOURCE_OPERATIONS.filter((operation) =>
    resource.answers.operations.includes(operation),
  );
  const guards = served.map(
    (operation) => `${operation}: ROUTE_GUARD.${resource.guards[operation]},`,
  );
  return `${SEEDED_HEADER}
import { ROUTE_GUARD } from "${RESOURCE_PACKAGE}";
import { createResourceRoutes } from "${RESOURCE_PACKAGE}/elysia";
import type { AnyElysia } from "elysia";
import { ${SESSION_EXPORT} } from "${sessionSpecifier}";
import { ${exported.schemas} } from "./${FEATURE_FILES.schemas}";
import { ${exported.service} } from "./${FEATURE_FILES.service}";

/** The routes behind \`session\`; a test passes a guard of its own. */
export function ${exported.createRoutes}(session: AnyElysia = ${SESSION_EXPORT}) {
  return createResourceRoutes({
    prefix: ${literal(resource.answers.path)},
    service: ${exported.service},
    schemas: ${exported.schemas},
    scoped: ${resource.scopeKey !== undefined},
    session,
    operations: [${served.map(literal).join(", ")}],
    guards: {
${indent(guards, 3)}
    },
  });
}

export const ${exported.routes} = ${exported.createRoutes}();
`;
}
