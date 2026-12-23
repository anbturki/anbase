import { describe, expect, test } from "bun:test";
import { dirname } from "node:path";
import { AnswerError, parseAnswers } from "../src/answers";
import authModule, { type AuthAnswers } from "../src/modules/auth";
import { snakeCase, tableNameOf } from "../src/modules/auth/schema-lookup";
import { resolveSchemaNames } from "../src/modules/auth/schema-names";
import { resolveAuthSchemaNames } from "../src/modules/auth/schema-names-plan";

const ORGS = { organizations: true } as const satisfies AuthAnswers;
const EMPTY = { prefix: "", models: {}, fields: {}, additional: {} };

function names(answers: AuthAnswers) {
  return resolveAuthSchemaNames(answers, "demo");
}

describe("the naming answers", () => {
  test("default to better-auth's own names; a field renamed to itself is dropped", () => {
    expect(resolveSchemaNames({})).toEqual(EMPTY);
    expect(resolveSchemaNames({ fieldNames: "user.email=email" })).toEqual(
      EMPTY,
    );
    expect(
      resolveSchemaNames({
        modelNames: "member=workspaceMember",
        fieldNames: "member.organizationId=workspaceId",
        tableNamePrefix: "auth_",
        additionalFields:
          "user.plan=string:default=free,user.nickname=string:input,organization.seats=number:required:default=5",
      }),
    ).toEqual({
      prefix: "auth_",
      models: { member: "workspaceMember" },
      fields: { member: { organizationId: "workspaceId" } },
      additional: {
        user: [
          {
            name: "plan",
            type: "string",
            required: false,
            input: false,
            defaultValue: "free",
          },
          {
            name: "nickname",
            type: "string",
            required: false,
            input: true,
            defaultValue: undefined,
          },
        ],
        organization: [
          {
            name: "seats",
            type: "number",
            required: true,
            input: false,
            defaultValue: 5,
          },
        ],
      },
    });
  });

  test("--answer refuses a malformed list before anything runs", () => {
    for (const bad of [
      "auth.modelNames=team=workspace",
      "auth.modelNames=member=Workspace",
      "auth.modelNames=member=work-space",
      "auth.modelNames=member=workSpace_member",
      "auth.modelNames=apikey=keyV2",
      "auth.fieldNames=member=workspaceId",
      "auth.tableNamePrefix=auth",
      "auth.tableNamePrefix=Auth_",
      "auth.additionalFields=apikey.note=string",
      "auth.additionalFields=user.plan=text",
      "auth.additionalFields=user.plan=string:default=a b",
    ]) {
      expect(() => parseAnswers([bad], [authModule])).toThrow();
    }
    expect(
      parseAnswers(["auth.modelNames=member=workspace_member"], [authModule]),
    ).toEqual({ auth: { modelNames: "member=workspace_member" } });
  });

  test("an unknown field, a repeated entry or a bad default is refused as an answer error", () => {
    const refusals: [AuthAnswers, string][] = [
      [
        { fieldNames: "member.teamId=x" },
        "auth: fieldNames member.teamId must be one of member's fields (organizationId, userId, role, createdAt), not teamId.",
      ],
      [
        { modelNames: "user=a,user=b" },
        "auth: modelNames names user more than once.",
      ],
      [
        { additionalFields: "user.age=number:default=old" },
        "auth: additionalFields user.age cannot default to old as a number.",
      ],
      [
        { additionalFields: "user.born=date:default=today" },
        "auth: additionalFields user.born cannot default to today as a date.",
      ],
      [
        { additionalFields: "user.plan=string:required:input" },
        "auth: additionalFields user.plan is required but has no :default.",
      ],
      [
        { additionalFields: "user.plan=string:input:input" },
        "auth: additionalFields user.plan repeats :input.",
      ],
      [
        { additionalFields: "user.plan=string:default=a:default=b" },
        "auth: additionalFields user.plan repeats :default.",
      ],
    ];
    for (const [answers, message] of refusals) {
      let caught: unknown;
      try {
        resolveSchemaNames(answers);
      } catch (error) {
        caught = error;
      }
      expect({
        answerError: caught instanceof AnswerError,
        message: String(Reflect.get(Object(caught), "message")),
      }).toEqual({ answerError: true, message });
    }
  });

  test("the SQL name is better-auth's own toSnakeCase", async () => {
    const better = dirname(
      Bun.resolveSync("better-auth/package.json", import.meta.dir),
    );
    const core: unknown = await import(
      Bun.resolveSync("@better-auth/core/utils/string", better)
    );
    const toSnakeCase = Reflect.get(Object(core), "toSnakeCase");
    if (typeof toSnakeCase !== "function") throw new Error("no toSnakeCase");
    const samples = [
      "member",
      "rateLimit",
      "workspaceMember",
      "keyVx2",
      "a1Bc2",
      "key_v2",
      "workspace_member",
      "userId",
      "auth_rateLimit",
      "auth_apikey",
    ];
    expect(samples.map(snakeCase)).toEqual(
      samples.map((name) => toSnakeCase(name)),
    );
  });

  test("tableNamePrefix names every model modelNames leaves out", () => {
    const prefixed = names({
      ...ORGS,
      tableNamePrefix: "auth_",
      modelNames: "member=workspaceMember,user=user",
    });
    const models = [
      "user",
      "session",
      "rateLimit",
      "organization",
      "member",
    ] as const;
    expect(models.map((model) => tableNameOf(prefixed, model))).toEqual([
      "user",
      "auth_session",
      "auth_rate_limit",
      "auth_organization",
      "workspace_member",
    ]);
  });

  test("tableNamePrefix leaves the MCP OAuth models alone; modelNames names them", () => {
    const prefixed = names({
      mcpOAuth: true,
      tableNamePrefix: "auth_",
      modelNames: "oauthConsent=mcpConsent",
    });
    const models = [
      "oauthClient",
      "oauthAccessToken",
      "oauthConsent",
      "jwks",
      "session",
    ] as const;
    expect(models.map((model) => tableNameOf(prefixed, model))).toEqual([
      "oauth_client",
      "oauth_access_token",
      "mcp_consent",
      "jwks",
      "auth_session",
    ]);
  });
});

describe("names the generated schema cannot hold", () => {
  const refused: [AuthAnswers, string][] = [
    [
      { modelNames: "member=team" },
      "auth: modelNames, fieldNames or additionalFields name member, which is only generated with auth.organizations=true.",
    ],
    [
      { additionalFields: "member.seat=string" },
      "auth: modelNames, fieldNames or additionalFields name member, which is only generated with auth.organizations=true.",
    ],
    [
      { modelNames: "oauthClient=mcpClient" },
      "auth: modelNames, fieldNames or additionalFields name oauthClient, which is only generated with auth.mcpOAuth=true.",
    ],
    [
      { fieldNames: "jwks.privateKey=secretKey" },
      "auth: modelNames, fieldNames or additionalFields name jwks, which is only generated with auth.mcpOAuth=true.",
    ],
    [
      { mcpOAuth: true, modelNames: "oauthClient=user" },
      "auth: model name user is used twice.",
    ],
    [
      {
        mcpOAuth: true,
        modelNames: `oauthAccessToken=${"a".repeat(26)},oauthRefreshToken=${"r".repeat(20)}`,
      },
      `auth: foreign key ${"a".repeat(26)}_refresh_id_${"r".repeat(20)}_id_fk is 64 characters; Postgres keeps 63, so pick a shorter name.`,
    ],
    [
      { mcpOAuth: true, modelNames: `oauthClient=${"o".repeat(19)}` },
      `auth: foreign key oauth_client_resource_client_id_${"o".repeat(19)}_client_id_fk is 64 characters; Postgres keeps 63, so pick a shorter name.`,
    ],
    [
      { mcpOAuth: true, modelNames: `oauthResource=${"r".repeat(16)}` },
      `auth: foreign key oauth_client_resource_resource_id_${"r".repeat(16)}_identifier_fk is 64 characters; Postgres keeps 63, so pick a shorter name.`,
    ],
    [
      { ...ORGS, fieldNames: "organization.personalOwnerId=owner" },
      "auth: fieldNames names organization.personalOwnerId, which is only generated with auth.personalOrgOnSignUp=true.",
    ],
    [
      { ...ORGS, modelNames: "organization=team,member=team" },
      "auth: model name team is used twice.",
    ],
    [
      { modelNames: "user=appUser,session=app_user" },
      "auth: table app_user is used twice.",
    ],
    [
      { modelNames: "user=org,session=orgRelations" },
      "auth: model name orgRelations is used twice.",
    ],
    [
      { modelNames: "user=text" },
      "auth: model name text is taken in the generated schema file.",
    ],
    [
      { modelNames: "user=delete" },
      "auth: model name delete is taken in the generated schema file.",
    ],
    [
      { fieldNames: "user.email=name" },
      "auth: user field name name is used twice.",
    ],
    [
      { fieldNames: "user.image=id" },
      "auth: user field name id is used twice.",
    ],
    [
      { fieldNames: "user.image=email_verified" },
      "auth: user column email_verified is used twice.",
    ],
    [
      { additionalFields: "user.email=string" },
      "auth: additionalFields user.email is one of better-auth's own fields.",
    ],
    [
      {
        fieldNames: "user.image=avatar",
        additionalFields: "user.avatar=string",
      },
      "auth: user field name avatar is used twice.",
    ],
    [
      { additionalFields: "user.planName=string,user.plan_name=string" },
      "auth: user column plan_name is used twice.",
    ],
    [
      { modelNames: `user=${"u".repeat(64)}` },
      `auth: table ${"u".repeat(64)} is 64 characters; Postgres keeps 63, so pick a shorter name.`,
    ],
    [
      { tableNamePrefix: `${"p".repeat(58)}_` },
      `auth: table ${"p".repeat(58)}_session is 66 characters; Postgres keeps 63, so pick a shorter name.`,
    ],
    [
      { modelNames: `user=${"u".repeat(40)},session=${"s".repeat(20)}` },
      `auth: foreign key ${"s".repeat(20)}_user_id_${"u".repeat(40)}_id_fk is 75 characters; Postgres keeps 63, so pick a shorter name.`,
    ],
    [
      { ...ORGS, fieldNames: `member.userId=${"u".repeat(40)}` },
      `auth: index member_organization_id_${"u".repeat(40)}_uidx is 68 characters; Postgres keeps 63, so pick a shorter name.`,
    ],
  ];
  for (const [answers, message] of refused) {
    test(message, () => {
      expect(() => names(answers)).toThrow(message);
    });
  }
});
