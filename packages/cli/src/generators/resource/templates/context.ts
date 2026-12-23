import type { ResourceNames } from "../names";
import type { ResolvedResource } from "../resolve";

/** better-auth as the project has it, when the auth module is applied. */
export interface AuthWiring {
  /** The import of the better-auth instance, relative to the session file. */
  readonly specifier: string;
  readonly exported: string;
  /** The organization plugin is on, so a session carries `activeOrganizationId`. */
  readonly organizations: boolean;
}

/** Everything the templates render from. */
export interface RenderContext {
  readonly resource: ResolvedResource;
  readonly names: ResourceNames;
  /** The project's db package, `@acme/db`. */
  readonly dbPackage: string;
  /** The session file, relative to a feature directory: `../session`. */
  readonly sessionSpecifier: string;
  readonly auth: AuthWiring | null;
}

/** Property names of the table's own columns, which a request body never sets. */
export const ID_KEY = "id";
export const CREATED_AT_KEY = "createdAt";
export const UPDATED_AT_KEY = "updatedAt";
export const DELETED_AT_KEY = "deletedAt";

/** The columns `createResourceSchemas` leaves out of every body. */
export function managedKeys(context: RenderContext): string[] {
  const { resource } = context;
  const keys = [ID_KEY];
  if (resource.scopeKey !== undefined) keys.push(resource.scopeKey);
  if (resource.answers.timestamps) keys.push(CREATED_AT_KEY, UPDATED_AT_KEY);
  if (resource.answers.softDelete) keys.push(DELETED_AT_KEY);
  return keys;
}

/** A string as a TypeScript string literal. */
export function literal(value: string | number | boolean): string {
  return JSON.stringify(value);
}

export function indent(lines: readonly string[], depth: number): string {
  const pad = "  ".repeat(depth);
  return lines.map((line) => `${pad}${line}`).join("\n");
}
