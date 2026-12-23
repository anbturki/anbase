import {
  AUTH_ADMIN_FILE,
  AUTH_CLIENT_EXTENSION_FILE,
  AUTH_EXTENSION_FILE,
  AUTH_SIGN_UP_FILE,
} from "./files";
import { SIGN_UP_POLICY, type SignUpPolicy } from "./sets";
import { includeIf } from "./source";

export interface AccessOptions {
  readonly signUp: SignUpPolicy;
  readonly admin: boolean;
}

function restricted(options: AccessOptions): boolean {
  return options.signUp !== SIGN_UP_POLICY.open;
}

export function adminImport(options: AccessOptions): string {
  return includeIf(
    options.admin,
    `import { ${AUTH_ADMIN_FILE.exported} } from "./${AUTH_ADMIN_FILE.file}";\n`,
  );
}

export const EXTENSION_IMPORT = `import { ${AUTH_EXTENSION_FILE.exported} } from "./${AUTH_EXTENSION_FILE.file}";\n`;

export function signUpImport(options: AccessOptions): string {
  return includeIf(
    restricted(options),
    `import { ${AUTH_SIGN_UP_FILE.exported} } from "./${AUTH_SIGN_UP_FILE.file}";\n`,
  );
}

/** The sign-up policy, the admin plugin, then the project's own plugins, last. */
export function accessPluginSpreads(options: AccessOptions): string {
  const signUp = includeIf(
    restricted(options),
    `    ...${AUTH_SIGN_UP_FILE.exported},\n`,
  );
  const admin = includeIf(
    options.admin,
    `    ...${AUTH_ADMIN_FILE.exported},\n`,
  );
  return `${signUp}${admin}    ...${AUTH_EXTENSION_FILE.exported}.plugins,\n`;
}

export const ADMIN_CLIENT = "adminClient";
export const ORGANIZATION_CLIENT = "organizationClient";

export const CLIENT_EXTENSION_IMPORT = `import { ${AUTH_CLIENT_EXTENSION_FILE.exported} } from "./${AUTH_CLIENT_EXTENSION_FILE.file}";\n`;

// The project's options for these, so its own roles type-check.
const CLIENT_OPTIONS = {
  [ORGANIZATION_CLIENT]: "organization",
  [ADMIN_CLIENT]: "admin",
} as const;

function hasOptions(name: string): name is keyof typeof CLIENT_OPTIONS {
  return Object.hasOwn(CLIENT_OPTIONS, name);
}

export function clientPluginCall(name: string): string {
  if (!hasOptions(name)) return `${name}()`;
  return `${name}(${AUTH_CLIENT_EXTENSION_FILE.exported}.${CLIENT_OPTIONS[name]})`;
}

export const CLIENT_EXTENSION_SPREAD = `...${AUTH_CLIENT_EXTENSION_FILE.exported}.plugins`;
