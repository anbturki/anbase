import { BACKEND_DIR, withRootEnv } from "../paths";
import {
  ADMIN_GUARD_FILE,
  ADMIN_PROMOTION_FILE,
  AUTH_ADMIN_FILE,
  AUTH_CONFIG_FILE,
  AUTH_SERVER_TRUST_FILE,
} from "./files";

export const AUTH_ADMIN_PATH = `${BACKEND_DIR}/src/lib/${AUTH_ADMIN_FILE.file}.ts`;
export const ADMIN_GUARD_PATH = `${BACKEND_DIR}/src/lib/${ADMIN_GUARD_FILE.file}.ts`;

const MAKE_ADMIN_FILE = "src/scripts/make-admin.ts";
export const MAKE_ADMIN_PATH = `${BACKEND_DIR}/${MAKE_ADMIN_FILE}`;
export const ADMIN_PROMOTION_PATH = `${BACKEND_DIR}/src/lib/${ADMIN_PROMOTION_FILE.file}.ts`;

/** The backend package.json script that runs the make-admin command. */
export const MAKE_ADMIN_SCRIPT = {
  name: "auth:make-admin",
  command: withRootEnv(MAKE_ADMIN_FILE),
} as const;

/** The variable make-admin reads a new admin's password from; never a flag, which shell history keeps. */
export const MAKE_ADMIN_PASSWORD_ENV = "AUTH_ADMIN_PASSWORD";

/**
 * better-auth's built-in roles (plugins/admin/access/statement.mjs: admin,
 * user). The file is the project's after it is written: for roles of its
 * own, a project keeps auth.admin on and passes admin({ ac, roles,
 * adminRoles }) here.
 */
export function authAdminSource(): string {
  return `import { admin } from "better-auth/plugins";

// better-auth's own role names; admin() refuses any role its roles lack. For
// your own roles, pass admin({ ac, roles, adminRoles }) here (better-auth's
// createAccessControl) and keep ADMIN_ROLE one of adminRoles.
export const ADMIN_ROLE = "admin";
export const DEFAULT_USER_ROLE = "user";

export const ${AUTH_ADMIN_FILE.exported} = [
  admin({ adminRoles: [ADMIN_ROLE], defaultRole: DEFAULT_USER_ROLE }),
] as const;
`;
}

export function adminGuardSource(): string {
  return `import { ForbiddenError, UnauthenticatedError } from "@anbase/errors";
import { ${AUTH_CONFIG_FILE.exported} } from "./${AUTH_CONFIG_FILE.file}";
import { ADMIN_ROLE } from "./${AUTH_ADMIN_FILE.file}";

// better-auth stores several roles comma-joined.
const ROLE_SEPARATOR = ",";

export interface AdminCaller {
  readonly userId: string;
}

function rolesOf(stored: string | null | undefined): string[] {
  return (stored ?? "").split(ROLE_SEPARATOR).map((role) => role.trim());
}

// UnauthenticatedError (401) without a session, ForbiddenError (403) for a
// signed-in user who is not an admin. The session is read on every call, so
// a removed role or a ban takes effect at once.
export async function ${ADMIN_GUARD_FILE.exported}(headers: Headers): Promise<AdminCaller> {
  const session = await ${AUTH_CONFIG_FILE.exported}.api.getSession({ headers });
  if (!session) throw new UnauthenticatedError();
  if (!rolesOf(session.user.role).includes(ADMIN_ROLE)) throw new ForbiddenError();
  return { userId: session.user.id };
}
`;
}

/**
 * The command's rules, kept apart from the script so a test can run them: a
 * user the command creates is made verified, an existing one is only
 * promoted, and never when its address is unproven.
 */
export function adminPromotionSource(): string {
  return `import { ${AUTH_CONFIG_FILE.exported} } from "./${AUTH_CONFIG_FILE.file}";
import { ADMIN_ROLE } from "./${AUTH_ADMIN_FILE.file}";
import { ${AUTH_SERVER_TRUST_FILE.run} } from "./${AUTH_SERVER_TRUST_FILE.file}";

export const ADMIN_PROMOTIONS = ["created", "promoted"] as const;
export type AdminPromotion = (typeof ADMIN_PROMOTIONS)[number];
export const ADMIN_PROMOTION = {
  created: "created",
  promoted: "promoted",
} as const satisfies Record<AdminPromotion, AdminPromotion>;

export interface MakeAdminInput {
  readonly email: string;
  /** Only for a user the command creates; refused for an existing one. */
  readonly password?: string;
}

/** Thrown with the next step to take; the script prints it and exits 1. */
export class ${ADMIN_PROMOTION_FILE.refused} extends Error {}

// An unverified account may hold a password someone else chose before the
// owner arrived: promoting it would hand them an admin. Its credentials and
// verification are never touched here.
async function promote(userId: string, verified: boolean, input: MakeAdminInput): Promise<AdminPromotion> {
  if (input.password !== undefined) {
    throw new ${ADMIN_PROMOTION_FILE.refused}(
      \`\${input.email} already has an account, so ${MAKE_ADMIN_PASSWORD_ENV} is refused: the account keeps its own password. Run again without it.\`,
    );
  }
  if (!verified) {
    throw new ${ADMIN_PROMOTION_FILE.refused}(
      \`\${input.email} has an account whose address is not verified, so it was not made an admin: its owner verifies it first (signs in with an email code or link), or delete the account and run again to create it fresh.\`,
    );
  }
  const { internalAdapter } = await ${AUTH_CONFIG_FILE.exported}.$context;
  await internalAdapter.updateUser(userId, { role: ADMIN_ROLE });
  return ADMIN_PROMOTION.promoted;
}

// The operator vouches for the address of a user the command creates itself.
async function create(input: MakeAdminInput): Promise<AdminPromotion> {
  await ${AUTH_SERVER_TRUST_FILE.run}(async () => {
    const created = await ${AUTH_CONFIG_FILE.exported}.api.createUser({
      body: { email: input.email, name: input.email, password: input.password, role: ADMIN_ROLE },
    });
    const { internalAdapter } = await ${AUTH_CONFIG_FILE.exported}.$context;
    await internalAdapter.updateUser(created.user.id, { emailVerified: true });
  });
  return ADMIN_PROMOTION.created;
}

export async function ${ADMIN_PROMOTION_FILE.exported}(input: MakeAdminInput): Promise<AdminPromotion> {
  const { internalAdapter } = await ${AUTH_CONFIG_FILE.exported}.$context;
  const found = await internalAdapter.findUserByEmail(input.email);
  if (found) return promote(found.user.id, found.user.emailVerified, input);
  return create(input);
}
`;
}

export function makeAdminSource(): string {
  return `import { ADMIN_PROMOTION, ${ADMIN_PROMOTION_FILE.refused}, ${ADMIN_PROMOTION_FILE.exported} } from "../lib/${ADMIN_PROMOTION_FILE.file}";

// Makes a verified user an admin, or creates a new admin: the way in for the
// first admin, whatever auth.signUp allows. Run:
//   ${MAKE_ADMIN_PASSWORD_ENV}=<password> bun run ${MAKE_ADMIN_SCRIPT.name} <email>
// The password is only for a user the command creates.
const EMAIL = /^[^\\s@]+@[^\\s@]+$/;

const email = (process.argv[2] ?? "").trim().toLowerCase();
if (!EMAIL.test(email)) {
  process.stderr.write("Usage: bun run ${MAKE_ADMIN_SCRIPT.name} <email>\\n");
  process.exit(2);
}
const password = process.env.${MAKE_ADMIN_PASSWORD_ENV} || undefined;

try {
  const outcome = await ${ADMIN_PROMOTION_FILE.exported}({ email, password });
  process.stdout.write(\`\${email} is an admin (\${outcome}).\\n\`);
  if (outcome === ADMIN_PROMOTION.created && password === undefined) {
    process.stdout.write("No password was set: sign in with an email code or link.\\n");
  }
  process.exit(0);
} catch (error) {
  if (!(error instanceof ${ADMIN_PROMOTION_FILE.refused})) throw error;
  process.stderr.write(\`\${error.message}\\n\`);
  process.exit(1);
}
`;
}
