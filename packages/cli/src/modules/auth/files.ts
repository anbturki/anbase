import type { BuiltInModuleId } from "../../module-ids";
import { BACKEND_DIR, CLIENT_DIR } from "../paths";

export const AUTH_MODULE_ID = "auth" as const satisfies BuiltInModuleId;

export const AUTH_MODULE_VERSION = "0.27.1";

/** The routes file auth writes next to the backend's routes barrel, and the plugin it exports. */
export const AUTH_ROUTE_FILE = {
  file: "auth",
  exported: "authRoutes",
} as const;

/** The backend's better-auth instance and the binding it exports. */
export const AUTH_CONFIG_FILE = { file: "auth", exported: "auth" } as const;

export const AUTH_CONFIG_PATH = `${BACKEND_DIR}/src/lib/${AUTH_CONFIG_FILE.file}.ts`;

/** The generated file that types the server extension and re-exports it under a fixed name. */
export const AUTH_EXTENSION_FILE = {
  file: "auth-extension",
  exported: "appAuth",
  type: "AuthExtension",
} as const;

export const AUTH_CLIENT_EXTENSION_FILE = {
  file: "auth-client-extension",
  exported: "appAuthClient",
  type: "AuthClientExtension",
} as const;

/** The backend's wholly generated sender for auth email. */
export const AUTH_EMAIL_FILE = "auth-email";

/** The client's better-auth client and its AuthPort adapter. */
export const AUTH_CLIENT_LIB_FILES = {
  client: "auth-client",
  port: "auth-port",
} as const;

export const AUTH_CLIENT_PATH = `${CLIENT_DIR}/src/lib/${AUTH_CLIENT_LIB_FILES.client}.ts`;
export const AUTH_PORT_PATH = `${CLIENT_DIR}/src/lib/${AUTH_CLIENT_LIB_FILES.port}.ts`;

/** The sign-up policy plugin, written while auth.signUp is not open. */
export const AUTH_SIGN_UP_FILE = {
  file: "auth-sign-up",
  exported: "signUpPlugins",
} as const;

/** The explicit opt-in that lets trusted server code create users under a restricted sign-up. */
export const AUTH_SERVER_TRUST_FILE = {
  file: "auth-server-trust",
  run: "asTrustedServer",
  check: "isTrustedServer",
} as const;

/** better-auth's admin plugin and the guard for the project's own admin routes. */
export const AUTH_ADMIN_FILE = {
  file: "auth-admin",
  exported: "adminPlugins",
} as const;

/** The make-admin command's logic, a module so it is testable apart from the script. */
export const ADMIN_PROMOTION_FILE = {
  file: "admin-promotion",
  exported: "makeAdmin",
  refused: "AdminPromotionRefused",
} as const;

/** better-auth's passkey plugin with the relying party anbase derives, and its policy. */
export const AUTH_PASSKEY_FILE = {
  file: "auth-passkey",
  exported: "passkeyPlugins",
} as const;

export const ADMIN_GUARD_FILE = {
  file: "admin-guard",
  exported: "adminGuard",
} as const;

/** The drizzle schema file auth generates into the db package's schemas directory. */
export const AUTH_SCHEMA_FILE = "auth";
