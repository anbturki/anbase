import { AUTH_EXTENSION_FILE } from "./files";

/** The organization file's import of the project's auth extension. */
export const ORGANIZATION_EXTENSION_IMPORT = `import { type ${AUTH_EXTENSION_FILE.type}, ${AUTH_EXTENSION_FILE.exported} } from "./${AUTH_EXTENSION_FILE.file}";\n`;

/**
 * Widened to the interface: the project's file may leave any optional field
 * out, and only the plugins are read off the narrow type (in auth.ts).
 */
export const ORGANIZATION_EXTENSION_SETUP = `
const extension: ${AUTH_EXTENSION_FILE.type} = ${AUTH_EXTENSION_FILE.exported};
const appHooks = extension.organizationHooks ?? {};

const ABOVE_REQUESTED_ROLE = "A hook may not raise the role it was asked to give.";

// A project hook may return { data: { role } }, which better-auth stores in
// place of the requested role. The requested role already passed the rank
// guard against the caller (and on organization creation is the creator
// role), so the returned one may lower it but never rank above it; it is then
// checked as a known role like a requested one.
function checkedRole(result: unknown, requested: string): string {
  const returned = field(field(result, "data"), "role");
  if (typeof returned !== "string") return requested;
  if (highestRank(rolesIn(returned)) < highestRank(rolesIn(requested))) {
    refuse("FORBIDDEN", ABOVE_REQUESTED_ROLE);
  }
  return returned;
}
`;

export const ORGANIZATION_ROLES_OPTION =
  "  roles: { ...ROLE_PERMISSIONS, ...extension.rolePermissions },\n";

export const ORGANIZATION_HOOKS_OPEN =
  "  organizationHooks: {\n    ...appHooks,\n";

/**
 * The project's organization hook of the same name runs first; anbase's check
 * then runs on what better-auth will store, the project's returned data
 * included, so the project's hook can add a check but never skip anbase's.
 */
export function composedHook(
  name: string,
  binding: string,
  body: string,
): string {
  return `    ${name}: async (data) => {
      const result = await appHooks.${name}?.(data);
      const ${binding} = data;
${body}      return result;
    },
`;
}

/** The role anbase checks: the one the project's hook returned, no higher than the requested one. */
export function storedRole(requested: string): string {
  return `checkedRole(result, ${requested})`;
}
