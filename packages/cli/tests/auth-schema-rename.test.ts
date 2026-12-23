import {
  afterEach,
  beforeEach,
  describe,
  expect,
  type Mock,
  mock,
  spyOn,
  test,
} from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { isAuthGenerate } from "./auth-cli-command";
import {
  CORE_TABLES,
  createProject,
  type Project,
} from "./auth-schema-project";

const AUTH_PATH = "apps/backend/src/lib/auth.ts";
const NAMES = ["modelNames", "fieldNames", "additionalFields"] as const;
const RENAME_USER =
  "auth: the schema answers cannot change user (table user -> app_user): drizzle-kit has already migrated it, and would ask whether it was created or renamed, which anbase cannot answer for you. Keep the recorded names and extra columns; names apply only to tables not migrated yet, and new extra columns may be added.";

let project: Project;
let errors: Mock<(...args: unknown[]) => void>;

beforeEach(() => {
  project = createProject();
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
  errors = spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  project.cleanup();
  mock.restore();
});

function printed(): string {
  return errors.mock.calls.flat().map(String).join(" ");
}

describe("renaming a table drizzle-kit has migrated", () => {
  for (const apply of [false, true]) {
    test(`a model rename is refused before anything is written (apply: ${apply})`, async () => {
      await project.init();
      project.migrate(CORE_TABLES);
      const before = project.tree();
      expect(
        await project.upgrade(["auth.modelNames=user=appUser"], apply),
      ).toBe(1);
      expect(project.tree()).toEqual(before);
      expect(await project.recorded(NAMES)).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
      expect(printed()).toContain(`Refusing to upgrade: ${RENAME_USER}`);
    });
  }

  test("a column rename, or a prefix that moves a migrated table, is refused", async () => {
    await project.init();
    project.migrate(CORE_TABLES);
    expect(
      await project.upgrade(["auth.fieldNames=user.email=emailAddress"], true),
    ).toBe(1);
    expect(printed()).toContain(
      "cannot change user.email (column user.email -> email_address)",
    );
    expect(await project.upgrade(["auth.tableNamePrefix=auth_"], true)).toBe(1);
    expect(printed()).toContain("cannot change user (table user -> auth_user)");
  });

  test("anbase add auth --force refuses with the message once, unprefixed twice", async () => {
    await project.init();
    project.migrate(CORE_TABLES);
    const before = project.tree();
    expect(await project.add("auth", ["auth.modelNames=user=appUser"])).toBe(1);
    expect(project.tree()).toEqual(before);
    expect(printed()).toContain(RENAME_USER);
    expect(printed()).not.toContain("auth: auth:");
  });
});

describe("extra columns on a migrated table", () => {
  test("adding one is fine; removing or retyping it is refused", async () => {
    await project.init();
    expect(
      await project.upgrade(
        ["auth.additionalFields=user.plan=string:default=free"],
        true,
      ),
    ).toBe(0);
    project.migrate({ ...CORE_TABLES, user: [...CORE_TABLES.user, "plan"] });
    expect(
      await project.upgrade(
        [
          "auth.additionalFields=user.plan=string:default=free,user.seats=number:default=1",
        ],
        true,
      ),
    ).toBe(0);
    expect(
      await project.upgrade(
        ["auth.additionalFields=user.seats=number:default=1"],
        true,
      ),
    ).toBe(1);
    expect(printed()).toContain(
      "cannot change user.plan (column user.plan removed)",
    );
    expect(
      await project.upgrade(
        [
          "auth.additionalFields=user.plan=number:default=1,user.seats=number:default=1",
        ],
        true,
      ),
    ).toBe(1);
    expect(printed()).toContain(
      "cannot change user.plan (column user.plan from string to number)",
    );
    expect(
      await project.upgrade(
        [
          "auth.additionalFields=user.plan=string:required:default=free,user.seats=number:default=1",
        ],
        true,
      ),
    ).toBe(1);
    expect(printed()).toContain(
      "cannot change user.plan (column user.plan from optional to required)",
    );
  });
});

describe("names the project already uses", () => {
  test("a table the database holds for something else is refused", async () => {
    await project.init();
    project.migrate({ ...CORE_TABLES, invoice: ["id"] });
    const answers = [
      "auth.organizations=true",
      "auth.modelNames=organization=invoice",
    ];
    expect(await project.upgrade(answers, true)).toBe(1);
    expect(printed()).toContain(
      "auth: organization would be table invoice, which the database already holds for something else; pick another name.",
    );
  });

  test("the audit module's exports and table are refused", async () => {
    await project.init(["audit"]);
    expect(
      await project.upgrade(
        ["auth.modelNames=verification=auditEvents"],
        false,
      ),
    ).toBe(1);
    expect(printed()).toContain(
      "auth: verification would be named auditEvents, which the audit module's schema already uses; pick another name.",
    );
    expect(
      await project.upgrade(
        ["auth.modelNames=verification=audit_events"],
        false,
      ),
    ).toBe(1);
  });
});

describe("names for tables not migrated yet", () => {
  test("before db:generate a rename applies and regenerates the schema", async () => {
    await project.init();
    expect(
      await project.upgrade(
        ["auth.modelNames=user=appUser", "auth.rateLimitStorage=memory"],
        true,
      ),
    ).toBe(0);
    expect(project.read(AUTH_PATH)).toContain(
      '  user: {\n    modelName: "appUser",\n  },\n',
    );
    const generated = project.calls.some((call) => isAuthGenerate(call.args));
    expect(generated).toBe(true);
    expect(await project.recorded(NAMES)).toEqual([
      "user=appUser",
      undefined,
      undefined,
    ]);
  });

  test("renamed organization tables join already migrated core tables", async () => {
    await project.init();
    project.migrate(CORE_TABLES);
    const answers = [
      "auth.organizations=true",
      "auth.modelNames=organization=workspace,member=workspaceMember",
      "auth.fieldNames=member.organizationId=workspaceId",
    ];
    expect(await project.upgrade(answers, true)).toBe(0);
    const drizzle = join(project.dir, "packages/db/drizzle");
    const unique =
      readdirSync(drizzle).find((name) =>
        name.endsWith("_auth_member_unique.sql"),
      ) ?? "";
    expect(project.read(`packages/db/drizzle/${unique}`)).toBe(
      '-- anbase auth: one membership per (organization, user)\nCREATE UNIQUE INDEX IF NOT EXISTS "workspace_member_workspace_id_user_id_uidx" ON "workspace_member" ("workspace_id", "user_id");\n',
    );
  });
});
