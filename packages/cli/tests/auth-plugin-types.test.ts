import { describe, expect, test } from "bun:test";
import type { AuthAnswers } from "../src/modules/auth";
import {
  BACKEND_LIB,
  CLIENT_LIB,
  TSC_TIMEOUT_MS,
  typecheckGeneratedAuth,
} from "./auth-typecheck-harness";

// better-auth infers the session from the plugins tuple; a plain array of
// several plugin types spread into it drops every plugin's fields.
const SESSION_PROBE = {
  [`${BACKEND_LIB}/probe.ts`]: `import type { auth } from "./auth";

type Session = typeof auth.$Infer.Session;
export const active: Session["session"]["activeOrganizationId"] = null;
`,
};

const ADMIN_PROBE = {
  [`${BACKEND_LIB}/probe.ts`]: `import type { auth } from "./auth";

type Session = typeof auth.$Infer.Session;
export const active: Session["session"]["activeOrganizationId"] = null;
export const role: Session["user"]["role"] = null;
`,
};

function expectTypechecks(result: { exitCode: number; output: string }): void {
  expect({ exitCode: result.exitCode, output: result.output }).toEqual({
    exitCode: 0,
    output: "",
  });
}

describe("the inferred session keeps every plugin's fields", () => {
  const VARIANTS: Record<string, AuthAnswers> = {
    "organizations with the combined sign-in email": {
      organizations: true,
      emailDelivery: "combined",
    },
    "organizations and admin around MCP OAuth": {
      organizations: true,
      mcpOAuth: true,
      admin: true,
    },
    "organizations with API keys": { organizations: true, apiKeys: true },
    "organizations with every sign-in email safeguard and background tasks": {
      organizations: true,
      emailDelivery: "combined",
      backgroundTasks: true,
    },
    "organizations and admin with passkeys": {
      organizations: true,
      admin: true,
      passkey: true,
      passkeyUserVerification: "required",
      passkeyAttachment: "platform",
    },
    "organizations with passkeys without the email check": {
      organizations: true,
      passkey: true,
      passkeyRequireVerifiedEmail: false,
    },
    "organizations with passkeys requiring user verification, no email check": {
      organizations: true,
      passkey: true,
      passkeyRequireVerifiedEmail: false,
      passkeyUserVerification: "required",
    },
  };

  for (const [name, answers] of Object.entries(VARIANTS)) {
    test(
      name,
      async () => {
        const probe = answers.admin ? ADMIN_PROBE : SESSION_PROBE;
        expectTypechecks(await typecheckGeneratedAuth(answers, probe));
      },
      TSC_TIMEOUT_MS,
    );
  }

  test(
    "MCP OAuth with API keys and renamed OAuth models: auth-mcp.ts and mcp-auth.ts",
    async () => {
      const probe = {
        [`${BACKEND_LIB}/probe.ts`]: `import type { Logger } from "@anbase/logger";
import { createApiKeyVerifierAdapter } from "./api-key-verifier";
import { createMcpAuth, type McpPrincipal } from "./mcp-auth";

declare const logger: Logger;
const mcpAuth = createMcpAuth({ apiKeys: createApiKeyVerifierAdapter(logger) });

export async function who(request: Request): Promise<McpPrincipal | null> {
  const result = await mcpAuth.authenticate(request, {
    scopes: ["read"],
    methods: ["oauth", "api-key"],
  });
  return result.ok ? result.principal : null;
}
`,
      };
      expectTypechecks(
        await typecheckGeneratedAuth(
          {
            organizations: true,
            mcpOAuth: true,
            apiKeys: true,
            modelNames: "oauthClient=mcpClient,jwks=signingKey",
            fieldNames:
              "oauthAccessToken.userId=ownerId,jwks.privateKey=secretKey",
          },
          probe,
        ),
      );
    },
    TSC_TIMEOUT_MS,
  );

  test(
    "admin after organizations keeps the user's role",
    async () => {
      expectTypechecks(
        await typecheckGeneratedAuth(
          { organizations: true, admin: true, signUp: "invite" },
          ADMIN_PROBE,
        ),
      );
    },
    TSC_TIMEOUT_MS,
  );
});

// The anbase-auth skill's example, plus admin() to see a plugin's fields
// reach the session.
const EXTENDED_BACKEND = `import { createAuthMiddleware } from "better-auth/api";
import { APIError, type BetterAuthPlugin } from "better-auth";
import { admin } from "better-auth/plugins";
import { memberAc } from "better-auth/plugins/organization/access";
import type { AuthExtension } from "./auth-extension";

const organizationCap = {
  id: "organization-cap",
  hooks: {
    before: [
      {
        matcher: (context) => context.path === "/organization/create",
        handler: createAuthMiddleware(async () => {
          // refuse past your own limit: throw new APIError("FORBIDDEN", { message: "..." })
        }),
      },
    ],
  },
} satisfies BetterAuthPlugin;

export const appAuth = {
  plugins: [organizationCap, admin()] as const,
  organizationHooks: {
    beforeCreateOrganization: async ({ organization }) => {
      if (organization.name === "") throw new APIError("BAD_REQUEST");
    },
  },
  rolePermissions: { admin: memberAc },
  allowSignUp: async (email) => email.endsWith("@example.com"),
} satisfies AuthExtension;
`;

const EXTENDED_CLIENT = `import { adminClient } from "better-auth/client/plugins";
import type { AuthClientExtension } from "./auth-client-extension";

export const appAuthClient = {
  plugins: [adminClient()] as const,
  organization: {},
  admin: {},
} satisfies AuthClientExtension;
`;

describe("the project's extension files", () => {
  test(
    "plugins, organization hooks, role permissions and allowSignUp type-check, and a plugin's fields reach the session",
    async () => {
      expectTypechecks(
        await typecheckGeneratedAuth(
          { organizations: true, signUp: "invite", apiKeys: true },
          {
            ...ADMIN_PROBE,
            [`${BACKEND_LIB}/auth-app.ts`]: EXTENDED_BACKEND,
            [`${CLIENT_LIB}/auth-client-app.ts`]: EXTENDED_CLIENT,
          },
        ),
      );
    },
    TSC_TIMEOUT_MS,
  );

  test(
    "a role permission for a role the project does not have is refused by the compiler",
    async () => {
      const result = await typecheckGeneratedAuth(
        { organizations: true },
        {
          [`${BACKEND_LIB}/auth-app.ts`]: EXTENDED_BACKEND.replace(
            "{ admin: memberAc }",
            "{ viewer: memberAc }",
          ),
        },
      );
      expect(result.output).toContain("'viewer' does not exist");
    },
    TSC_TIMEOUT_MS,
  );

  test(
    "with no extension files the generated code still type-checks",
    async () => {
      expectTypechecks(
        await typecheckGeneratedAuth(
          {
            organizations: true,
            signUp: "closed",
            admin: true,
            extensionFile: "",
            clientExtensionFile: "",
          },
          ADMIN_PROBE,
        ),
      );
    },
    TSC_TIMEOUT_MS,
  );
});
