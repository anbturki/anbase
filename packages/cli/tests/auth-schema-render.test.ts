import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { createCtx, createLogger, recordModule } from "@anbase/scaffold";
import anbaseModule from "../src/modules/anbase";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import { memberUniqueMigration } from "../src/modules/auth/organization-files";
import {
  AUTH_MODEL_FIELDS,
  AUTH_MODELS,
} from "../src/modules/auth/schema-models";
import { resolveAuthSchemaNames } from "../src/modules/auth/schema-names-plan";
import backendModule from "../src/modules/backend";
import baseModule from "../src/modules/base";
import clientModule from "../src/modules/client";
import dbModule from "../src/modules/db";
import sharedModule from "../src/modules/shared";

const LIB = "apps/backend/src/lib";
const ORGS = { organizations: true } as const satisfies AuthAnswers;
const SKILL = join(
  import.meta.dir,
  "../../../plugins/anbase-kit/skills/anbase-auth/SKILL.md",
);

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-auth-render-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

function tree(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (at: string) => {
    for (const name of readdirSync(at)) {
      const full = join(at, name);
      if (statSync(full).isDirectory()) walk(full);
      else out[relative(root, full)] = readFileSync(full, "utf8");
    }
  };
  walk(root);
  return out;
}

async function render(answers: AuthAnswers): Promise<Record<string, string>> {
  const root = mkdtempSync(join(dir, "render-"));
  const ctx = await createCtx({
    cwd: root,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    target: "render",
    log: createLogger({ quiet: true }),
  });
  for (const module of [
    baseModule,
    anbaseModule,
    sharedModule,
    dbModule,
    backendModule,
  ]) {
    await module.apply(ctx, {});
  }
  await ctx.write("apps/client/package.json", '{ "name": "client" }\n');
  await ctx.write("apps/client/next.config.ts", "export default {};\n");
  await clientModule.apply(ctx, { sameOriginApiProxy: false });
  recordModule(ctx.manifest, "client", clientModule.version, {
    sameOriginApiProxy: false,
  });
  await authModule.apply(ctx, answers);
  return tree(root);
}

const FULL = {
  ...ORGS,
  apiKeys: true,
  personalOrgOnSignUp: true,
  apiKeyOrgBinding: "member",
} satisfies AuthAnswers;

describe("defaults render as before", () => {
  test("explicit empty naming answers render exactly what no answers render", async () => {
    const empty = {
      modelNames: "",
      fieldNames: "",
      tableNamePrefix: "",
      additionalFields: "",
    };
    expect(await render({ ...FULL, ...empty })).toEqual(await render(FULL));
  });

  test("the schema option, the key binding schema and the core options are pinned", async () => {
    const files = await render(FULL);
    expect(files[`${LIB}/auth-organization.ts`]).toContain(
      '  schema: {\n    organization: {\n      additionalFields: {\n        [PERSONAL_OWNER_FIELD]: {\n          type: "string",\n          required: false,\n          input: false,\n          unique: true,\n          references: { model: USER_MODEL, field: "id", onDelete: "cascade" },\n        },\n      },\n    },\n  },\n  organizationHooks: {\n',
    );
    expect(files[`${LIB}/auth-api-keys.ts`]).toContain(
      '  schema: {\n    [API_KEY_TABLE_NAME]: {\n      fields: {\n        userId: {\n          type: "string",\n          required: false,\n          input: false,\n          references: { model: "user", field: "id", onDelete: "cascade" },\n        },\n        organizationId: {\n          type: "string",\n          required: false,\n          input: false,\n          references: { model: "organization", field: "id", onDelete: "cascade" },\n        },\n      },\n    },\n  },\n',
    );
    expect(files[`${LIB}/auth-api-keys.ts`]).toContain(
      "  ]),\n  apiKeyPolicy,",
    );
    expect(files[`${LIB}/auth.ts`]).toContain(
      '  // Real transactions: every multi-row write commits or rolls back whole.\n  database: drizzleAdapter(database.db, {\n    provider: "pg",\n    transaction: true,\n  }),\n  emailAndPassword: { enabled: true },\n',
    );
    const invitation = files[`${LIB}/auth-invitation-email.ts`] ?? "";
    expect(invitation).toContain(
      '  en: {\n    subject: "You\'re invited to join an organization",\n    preheader: "{inviter} invited you to join {organization} as {role}.",\n    intro: "You\'re invited to join {organization}.",\n    button: "Open the invitation",\n  },\n',
    );
    expect(invitation).toContain(
      'const MESSAGES = INVITATION_EMAIL_MESSAGES.en;\nconst LOCALE = { lang: "en", dir: "ltr" } as const;\n',
    );
  });
});

describe("the rendered names", () => {
  test("auth.ts, auth-security.ts, the organization plugin and the API keys carry them", async () => {
    const files = await render({
      ...FULL,
      tableNamePrefix: "auth_",
      modelNames: "user=appUser,member=workspaceMember,apikey=workspaceKey",
      fieldNames:
        "user.email=emailAddress,session.activeOrganizationId=activeWorkspaceId,organization.personalOwnerId=personalOwner,apikey.referenceId=ownerRef,apikey.userId=makerId,rateLimit.key=bucket",
      additionalFields:
        "user.plan=string:default=free,organization.seats=number:required:default=5",
    });
    expect(files[`${LIB}/auth.ts`]).toContain(
      '  // Real transactions: every multi-row write commits or rolls back whole.\n  database: drizzleAdapter(database.db, {\n    provider: "pg",\n    transaction: true,\n  }),\n  user: {\n    modelName: "appUser",\n    fields: {\n      email: "emailAddress",\n    },\n    additionalFields: {\n      plan: {\n        type: "string",\n        required: false,\n        input: false,\n        defaultValue: "free",\n      },\n    },\n  },\n  session: {\n    modelName: "auth_session",\n  },\n  account: {\n    modelName: "auth_account",\n  },\n  verification: {\n    modelName: "auth_verification",\n  },\n  emailAndPassword',
    );
    expect(files[`${LIB}/auth-security.ts`]).toContain(
      '    customRules: {},\n    modelName: "auth_rateLimit",\n    fields: {\n      key: "bucket",\n    },\n  },\n',
    );
    expect(files[`${LIB}/auth-organization.ts`]).toContain(
      '  schema: {\n    organization: {\n      modelName: "auth_organization",\n      additionalFields: {\n        seats: {\n          type: "number",\n          required: true,\n          input: false,\n          defaultValue: 5,\n        },\n        [PERSONAL_OWNER_FIELD]: {\n          type: "string",\n          required: false,\n          input: false,\n          unique: true,\n          references: { model: USER_MODEL, field: "id", onDelete: "cascade" },\n          fieldName: "personalOwner",\n        },\n      },\n    },\n    member: {\n      modelName: "workspaceMember",\n    },\n    invitation: {\n      modelName: "auth_invitation",\n    },\n    session: {\n      fields: {\n        activeOrganizationId: "activeWorkspaceId",\n      },\n    },\n  },\n',
    );
    const keys = files[`${LIB}/auth-api-keys.ts`] ?? "";
    expect(keys).toContain(
      'const API_KEY_SCHEMA = {\n  apikey: {\n    modelName: "workspaceKey",\n    fields: {\n      referenceId: "ownerRef",\n    },\n  },\n} satisfies ApiKeyOptions["schema"];\n',
    );
    expect(keys).toContain("  ], { schema: API_KEY_SCHEMA }),\n");
    expect(keys).toContain(
      '    [API_KEY_TABLE_NAME]: {\n      modelName: "workspaceKey",\n      fields: {\n',
    );
    expect(keys).toContain('          fieldName: "makerId",\n');
  });

  test("the membership index follows the member table and columns", () => {
    const names = (answers: AuthAnswers) =>
      resolveAuthSchemaNames(answers, "demo");
    expect(memberUniqueMigration(names(ORGS))).toBe(
      '-- anbase auth: one membership per (organization, user)\nCREATE UNIQUE INDEX IF NOT EXISTS "member_organization_id_user_id_uidx" ON "member" ("organization_id", "user_id");\n',
    );
    expect(
      memberUniqueMigration(
        names({
          ...ORGS,
          modelNames: "member=workspaceMember",
          fieldNames:
            "member.organizationId=workspaceId,member.userId=accountId",
        }),
      ),
    ).toBe(
      '-- anbase auth: one membership per (organization, user)\nCREATE UNIQUE INDEX IF NOT EXISTS "workspace_member_workspace_id_account_id_uidx" ON "workspace_member" ("workspace_id", "account_id");\n',
    );
  });

  test("an Arabic auth.emailLocale sends the Arabic copy right to left", async () => {
    const invitation =
      (await render({ ...ORGS, emailLocale: "ar" }))[
        `${LIB}/auth-invitation-email.ts`
      ] ?? "";
    expect(invitation).toContain(
      'const MESSAGES = INVITATION_EMAIL_MESSAGES.ar;\nconst LOCALE = { lang: "ar", dir: "rtl" } as const;\n',
    );
  });

  test("a renamed organization model words the English subject with its noun", async () => {
    const subject = async (modelNames: string) =>
      /subject: "(You're invited[^"]*)"/.exec(
        (await render({ ...ORGS, modelNames }))[
          `${LIB}/auth-invitation-email.ts`
        ] ?? "",
      )?.[1];
    expect(await subject("organization=workspace")).toBe(
      "You're invited to join a workspace",
    );
    expect(await subject("organization=teamSpace")).toBe(
      "You're invited to join a team space",
    );
    expect(await subject("organization=agency")).toBe(
      "You're invited to join an agency",
    );
  });

  test("invitations off write no invitation file", async () => {
    const files = await render({ ...ORGS, invitations: false });
    expect(files[`${LIB}/auth-invitation-email.ts`]).toBeUndefined();
  });
});

describe("the anbase-auth skill", () => {
  test("lists every model's fields as the module knows them", () => {
    const skill = readFileSync(SKILL, "utf8");
    for (const model of AUTH_MODELS) {
      const line =
        new RegExp(`^- \`${model}\`: (.+)$`, "m").exec(skill)?.[1] ?? "";
      const listed = line.replace(/ \(with [^)]*\)/g, "").split(", ");
      expect({ model, listed }).toEqual({
        model,
        listed: [...AUTH_MODEL_FIELDS[model]],
      });
    }
  });
});
