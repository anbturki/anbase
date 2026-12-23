import type { AuthModel } from "./schema-models";

// NAMEDATALEN - 1: Postgres truncates a longer identifier with only a NOTICE
// (postgresql.org/docs/current/sql-syntax-lexical.html#SQL-SYNTAX-IDENTIFIERS).
export const MAX_IDENTIFIER = 63;
export const ID_FIELD = "id";

export interface AuthColumn {
  readonly model: AuthModel;
  readonly field: string;
}

export interface AuthReference extends AuthColumn {
  readonly target: AuthModel;
  /** The referenced column when it is not the target's id (the OAuth provider references clientId and identifier). */
  readonly targetField?: string;
}

/** Every foreign key the generated schema holds; drizzle names each one (pg-core/foreign-keys.js). */
export const AUTH_REFERENCES: readonly AuthReference[] = [
  { model: "session", field: "userId", target: "user" },
  { model: "account", field: "userId", target: "user" },
  { model: "organization", field: "personalOwnerId", target: "user" },
  { model: "member", field: "organizationId", target: "organization" },
  { model: "member", field: "userId", target: "user" },
  { model: "invitation", field: "organizationId", target: "organization" },
  { model: "invitation", field: "inviterId", target: "user" },
  { model: "apikey", field: "userId", target: "user" },
  { model: "apikey", field: "organizationId", target: "organization" },
  { model: "oauthClient", field: "userId", target: "user" },
  {
    model: "oauthClientResource",
    field: "clientId",
    target: "oauthClient",
    targetField: "clientId",
  },
  {
    model: "oauthClientResource",
    field: "resourceId",
    target: "oauthResource",
    targetField: "identifier",
  },
  {
    model: "oauthRefreshToken",
    field: "clientId",
    target: "oauthClient",
    targetField: "clientId",
  },
  { model: "oauthRefreshToken", field: "sessionId", target: "session" },
  { model: "oauthRefreshToken", field: "userId", target: "user" },
  {
    model: "oauthAccessToken",
    field: "clientId",
    target: "oauthClient",
    targetField: "clientId",
  },
  { model: "oauthAccessToken", field: "sessionId", target: "session" },
  { model: "oauthAccessToken", field: "userId", target: "user" },
  {
    model: "oauthAccessToken",
    field: "refreshId",
    target: "oauthRefreshToken",
  },
  {
    model: "oauthConsent",
    field: "clientId",
    target: "oauthClient",
    targetField: "clientId",
  },
  { model: "oauthConsent", field: "userId", target: "user" },
];

/** Every unique column; drizzle names each constraint (pg-core/unique-constraint.js). */
export const AUTH_UNIQUE_FIELDS: readonly AuthColumn[] = [
  { model: "user", field: "email" },
  { model: "session", field: "token" },
  { model: "organization", field: "slug" },
  { model: "organization", field: "personalOwnerId" },
  { model: "rateLimit", field: "key" },
  { model: "oauthClient", field: "clientId" },
  { model: "oauthResource", field: "identifier" },
  { model: "oauthRefreshToken", field: "token" },
  { model: "oauthAccessToken", field: "token" },
];

/** What better-auth's drizzle generator imports next to the models it exports (auth@1.7.6 generateImport). */
export const GENERATED_SCHEMA_IMPORTS = [
  "relations",
  "sql",
  "pgTable",
  "pgSchema",
  "text",
  "bigint",
  "timestamp",
  "boolean",
  "integer",
  "uuid",
  "jsonb",
  "index",
  "uniqueIndex",
] as const;

/** Names `export const` cannot take in a module (ECMAScript reserved words, strict mode). */
export const JS_RESERVED_WORDS = [
  ...["arguments", "await", "break", "case", "catch", "class", "const"],
  ...["continue", "debugger", "default", "delete", "do", "else", "enum"],
  ...["eval", "export", "extends", "false", "finally", "for", "function"],
  ...["if", "implements", "import", "in", "instanceof", "interface", "let"],
  ...["new", "null", "package", "private", "protected", "public", "return"],
  ...["static", "super", "switch", "this", "throw", "true", "try", "typeof"],
  ...["var", "void", "while", "with", "yield"],
] as const;
