import { SEEDED_HEADER } from "../../../modules/extension";
import { literal, type RenderContext } from "./context";
import { FEATURE_FILES, featureExports } from "./feature";
import { cleanup, DATABASE_NOTE, sampleInput, updateOf } from "./samples";

export function serviceTestSource(context: RenderContext): string {
  const { names, resource, dbPackage } = context;
  const { service } = featureExports(context);
  const scoped = resource.scopeKey !== undefined;
  const update = updateOf(resource.fields);
  const updateBody =
    update === undefined ? "{}" : `{ ${update.field.name}: ${update.value} }`;
  const updateCheck =
    update === undefined
      ? "expect(updated.id).toBe(row.id);"
      : `expect(updated.${update.field.name}).toEqual(${update.value});`;
  const otherScope = scoped
    ? `

  test("another scope can neither read, change nor delete it", async () => {
    const row = await ${service}.create(scope, sampleInput());
    created.push(row.id);
    const other = { scopeId: crypto.randomUUID() };
    await expect(${service}.get(other, row.id)).rejects.toMatchObject(NOT_FOUND);
    await expect(${service}.update(other, row.id, ${updateBody})).rejects.toMatchObject(NOT_FOUND);
    await expect(${service}.delete(other, row.id)).rejects.toMatchObject(NOT_FOUND);
    expect((await ${service}.get(scope, row.id)).id).toBe(row.id);
  });`
    : "";
  const scopeValue = scoped
    ? "{ scopeId: crypto.randomUUID() }"
    : "{ scopeId: null }";
  return `${SEEDED_HEADER}
${DATABASE_NOTE}
import { afterAll, describe, expect, test } from "bun:test";
import { database, ${names.pluralCamel} } from "${dbPackage}";
import { inArray } from "drizzle-orm";
import { ${service} } from "./${FEATURE_FILES.service}";

const scope = ${scopeValue};
const NOT_FOUND = { status: 404, code: ${literal(`${names.snake}_not_found`)} };

${sampleInput(resource.fields)}

${cleanup(context)}

describe(${literal(service)}, () => {
  test("creates, reads, updates, lists and deletes", async () => {
    const row = await ${service}.create(scope, sampleInput());
    created.push(row.id);
    expect(await ${service}.get(scope, row.id)).toEqual(row);
    const updated = await ${service}.update(scope, row.id, ${updateBody});
    ${updateCheck}
    const page = await ${service}.list(scope, {});
    expect(page.items.map((item) => item.id)).toContain(row.id);
    await ${service}.delete(scope, row.id);
    await expect(${service}.get(scope, row.id)).rejects.toMatchObject(NOT_FOUND);
  });${otherScope}
});
`;
}
