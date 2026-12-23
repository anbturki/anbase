import {
  RESOURCE_OPERATION,
  type ResourceOperation,
  ROUTE_GUARD,
} from "@anbase/resource/constants";
import { SEEDED_HEADER } from "../../../modules/extension";
import { ELYSIA_PACKAGE, LOGGER_PACKAGE } from "../../../modules/paths";
import { isRequired } from "../fields";
import { indent, literal, type RenderContext } from "./context";
import { FEATURE_FILES, featureExports } from "./feature";
import { cleanup, DATABASE_NOTE, sampleInput, updateOf } from "./samples";

interface RouteCall {
  readonly method: string;
  readonly path: string;
  readonly body?: string;
}

const MISSING_ID_EXPRESSION = "crypto.randomUUID()";

/** The request an anonymous-call test makes for `operation`. */
function anonymousCall(operation: ResourceOperation): RouteCall {
  switch (operation) {
    case RESOURCE_OPERATION.list:
      return { method: "GET", path: "PATH" };
    case RESOURCE_OPERATION.get:
      return {
        method: "GET",
        path: `\`\${PATH}/\${${MISSING_ID_EXPRESSION}}\``,
      };
    case RESOURCE_OPERATION.create:
      return { method: "POST", path: "PATH", body: "sampleInput()" };
    case RESOURCE_OPERATION.update:
      return {
        method: "PATCH",
        path: `\`\${PATH}/\${${MISSING_ID_EXPRESSION}}\``,
        body: "{}",
      };
    case RESOURCE_OPERATION.delete:
      return {
        method: "DELETE",
        path: `\`\${PATH}/\${${MISSING_ID_EXPRESSION}}\``,
      };
  }
}

function callLine(call: RouteCall, headers: string): string {
  const body = call.body === undefined ? "" : `, ${call.body}`;
  return `await request(${literal(call.method)}, ${call.path}, ${headers}${body})`;
}

function routeTests(context: RenderContext): string[] {
  const { resource, names } = context;
  const { service } = featureExports(context);
  const served = resource.answers.operations;
  const serves = (operation: ResourceOperation) => served.includes(operation);
  const scoped = resource.scopeKey !== undefined;
  const update = updateOf(resource.fields);
  const tests: string[] = [];
  const guarded = served.find(
    (operation) => resource.guards[operation] === ROUTE_GUARD.session,
  );
  if (guarded !== undefined) {
    const call = anonymousCall(guarded);
    tests.push(`test("refuses a request with no session", async () => {
  const response = ${callLine(call, "{}")};
  expect(response.status).toBe(401);
});`);
    if (scoped) {
      tests.push(`test("refuses a session with no scope", async () => {
  const response = ${callLine(call, "{ [PRINCIPAL_HEADER]: PRINCIPAL }")};
  expect(response.status).toBe(403);
});`);
    }
  }
  if (serves(RESOURCE_OPERATION.create)) {
    tests.push(`test("creates with 201", async () => {
  const response = await request("POST", PATH, SIGNED_IN, sampleInput());
  expect(response.status).toBe(201);
  const row = await response.json();
  created.push(row.id);
  expect(typeof row.id).toBe("string");
});`);
    if (resource.fields.some(isRequired)) {
      tests.push(`test("refuses a body without its required fields with 422", async () => {
  const response = await request("POST", PATH, SIGNED_IN, {});
  expect(response.status).toBe(422);
});`);
    }
    if (resource.fields.some((field) => field.unique)) {
      tests.push(`test("refuses a duplicate of a unique field with 409", async () => {
  const body = sampleInput();
  const first = await request("POST", PATH, SIGNED_IN, body);
  created.push((await first.json()).id);
  const second = await request("POST", PATH, SIGNED_IN, body);
  expect(second.status).toBe(409);
  expect((await second.json()).code).toBe(${literal(`${names.snake}_conflict`)});
});`);
    }
  }
  if (serves(RESOURCE_OPERATION.get)) {
    tests.push(`test("reads one, and answers 404 for an id it does not have", async () => {
  const row = await seed();
  const found = await request("GET", \`\${PATH}/\${row.id}\`, SIGNED_IN);
  expect(found.status).toBe(200);
  expect((await found.json()).id).toBe(row.id);
  const missing = await request("GET", \`\${PATH}/\${crypto.randomUUID()}\`, SIGNED_IN);
  expect(missing.status).toBe(404);
  expect((await missing.json()).code).toBe(${literal(`${names.snake}_not_found`)});
});`);
    if (scoped) {
      tests.push(`test("another scope's row is 404", async () => {
  const row = await seed();
  const other = { [PRINCIPAL_HEADER]: PRINCIPAL, [SCOPE_HEADER]: crypto.randomUUID() };
  expect((await request("GET", \`\${PATH}/\${row.id}\`, other)).status).toBe(404);
});`);
    }
  }
  if (serves(RESOURCE_OPERATION.list)) {
    tests.push(`test("lists in an envelope", async () => {
  const row = await seed();
  const response = await request("GET", \`\${PATH}?limit=100\`, SIGNED_IN);
  expect(response.status).toBe(200);
  const page = await response.json();
  expect(page.object).toBe("list");
  expect(page.data.map((item: { id: string }) => item.id)).toContain(row.id);
});`);
  }
  if (serves(RESOURCE_OPERATION.update)) {
    const body =
      update === undefined ? "{}" : `{ ${update.field.name}: ${update.value} }`;
    const check =
      update === undefined
        ? "expect((await response.json()).id).toBe(row.id);"
        : `expect((await response.json()).${update.field.name}).toEqual(${update.value});`;
    tests.push(`test("updates with PATCH", async () => {
  const row = await seed();
  const response = await request("PATCH", \`\${PATH}/\${row.id}\`, SIGNED_IN, ${body});
  expect(response.status).toBe(200);
  ${check}
});`);
  }
  if (serves(RESOURCE_OPERATION.delete)) {
    tests.push(`test("deletes with 204, then answers 404", async () => {
  const row = await seed();
  const response = await request("DELETE", \`\${PATH}/\${row.id}\`, SIGNED_IN);
  expect(response.status).toBe(204);
  expect(await ${service}.get(SCOPE, row.id).catch((error: { status?: number }) => error.status)).toBe(404);
});`);
  }
  return tests;
}

/** Operations whose route test reads a row it put there through the service first. */
const SEEDING_OPERATIONS: readonly ResourceOperation[] = [
  RESOURCE_OPERATION.get,
  RESOURCE_OPERATION.list,
  RESOURCE_OPERATION.update,
  RESOURCE_OPERATION.delete,
];

function seedSource(service: string): string {
  return `

async function seed() {
  const row = await ${service}.create(SCOPE, sampleInput());
  created.push(row.id);
  return row;
}`;
}

export function routesTestSource(context: RenderContext): string {
  const { names, resource, dbPackage } = context;
  const { service, createRoutes } = featureExports(context);
  const scoped = resource.scopeKey !== undefined;
  const seeds = SEEDING_OPERATIONS.some((operation) =>
    resource.answers.operations.includes(operation),
  );
  const scopeId = scoped ? "crypto.randomUUID()" : "null";
  const signedIn = scoped
    ? "{ [PRINCIPAL_HEADER]: PRINCIPAL, [SCOPE_HEADER]: SCOPE.scopeId }"
    : "{ [PRINCIPAL_HEADER]: PRINCIPAL }";
  const scopeLine =
    seeds || scoped ? `\nconst SCOPE = { scopeId: ${scopeId} };` : "";
  const serviceImport = seeds
    ? `\nimport { ${service} } from "./${FEATURE_FILES.service}";`
    : "";
  return `${SEEDED_HEADER}
${DATABASE_NOTE}
import { afterAll, describe, expect, test } from "bun:test";
import { errorPlugin, sessionGuard } from "${ELYSIA_PACKAGE}";
import { createLogger } from "${LOGGER_PACKAGE}";
import { database, ${names.pluralCamel} } from "${dbPackage}";
import { inArray } from "drizzle-orm";
import { Elysia } from "elysia";
import { ${createRoutes} } from "./${FEATURE_FILES.routes}";${serviceImport}

const PATH = ${literal(resource.answers.path)};
const ORIGIN = "http://localhost";
const PRINCIPAL_HEADER = "x-test-principal";
const SCOPE_HEADER = "x-test-scope";
const PRINCIPAL = "test-principal";${scopeLine}
const SIGNED_IN = ${signedIn};

interface TestPrincipal {
  readonly id: string;
  readonly scopeId: string | null;
}

// Stands in for the project's session guard: the principal comes from test headers.
const testSession = sessionGuard(
  (request): TestPrincipal | null => {
    const id = request.headers.get(PRINCIPAL_HEADER);
    if (id === null) return null;
    return { id, scopeId: request.headers.get(SCOPE_HEADER) };
  },
  { scopeOf: (principal) => principal.scopeId },
);

const app = new Elysia()
  .use(errorPlugin(createLogger({ name: "test", level: "silent" })))
  .use(${createRoutes}(testSession));

function request(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  return app.handle(
    new Request(\`\${ORIGIN}\${path}\`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

${sampleInput(resource.fields)}

${cleanup(context)}${seeds ? seedSource(service) : ""}

describe(${literal(`${createRoutes} at ${resource.answers.path}`)}, () => {
${indent(routeTests(context).join("\n\n").split("\n"), 1)}
});
`;
}
