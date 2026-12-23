import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import authModule from "../src/modules/auth";
import { renderAuth } from "./auth-mcp-render";
import {
  createRuntime,
  expectOk,
  expectRefused,
  LIB,
  type Runtime,
} from "./auth-runtime-harness";

const BACKEND_TYPES = "apps/backend/src/lib/auth-extension.ts";
const BACKEND_SEED = "apps/backend/src/lib/auth-app.ts";
const CLIENT_TYPES = "apps/client/src/lib/auth-client-extension.ts";
const CLIENT_SEED = "apps/client/src/lib/auth-client-app.ts";
const AUTH = "apps/backend/src/lib/auth.ts";
const CLIENT = "apps/client/src/lib/auth-client.ts";
const ORG = "apps/backend/src/lib/auth-organization.ts";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-auth-extension-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("the auth extension files", () => {
  test("seeds a project-owned file per side, typed and re-exported by generated ones", async () => {
    const ctx = await renderAuth(dir, {});
    expect(await ctx.read(BACKEND_SEED)).toBe(
      `// Project-owned: anbase wrote this file once and never changes it.
import type { AuthExtension } from "./auth-extension";

// Your own better-auth additions: plugins (with hooks on any auth path),
// organization hooks and role permissions, and who may sign up by invitation.
export const appAuth = {
  plugins: [] as const,
} satisfies AuthExtension;
`,
    );
    expect(await ctx.read(BACKEND_TYPES)).toEndWith(
      '\nexport { appAuth } from "./auth-app";\n',
    );
    expect(await ctx.read(CLIENT_SEED)).toContain(
      "export const appAuthClient = {\n  plugins: [] as const,\n  organization: {},\n  admin: {},\n} satisfies AuthClientExtension;\n",
    );
    expect(await ctx.read(CLIENT_TYPES)).toEndWith(
      '\nexport { appAuthClient } from "./auth-client-app";\n',
    );
  });

  test("the project's plugins are spread last, on both sides", async () => {
    const ctx = await renderAuth(dir, { organizations: true });
    expect(await ctx.read(AUTH)).toContain(
      "    ...organizationPlugins,\n    ...appAuth.plugins,\n  ],",
    );
    expect(await ctx.read(CLIENT)).toContain(
      "organizationClient(appAuthClient.organization), ...appAuthClient.plugins]",
    );
  });

  test("organization hooks and role permissions compose with anbase's own", async () => {
    const ctx = await renderAuth(dir, { organizations: true });
    const org = await ctx.read(ORG);
    expect(org).toContain(
      "const extension: AuthExtension = appAuth;\nconst appHooks = extension.organizationHooks ?? {};\n",
    );
    expect(org).toContain(
      "  roles: { ...ROLE_PERMISSIONS, ...extension.rolePermissions },\n",
    );
    expect(org).toContain("  organizationHooks: {\n    ...appHooks,\n");
    expect(await ctx.read(BACKEND_TYPES)).toContain(
      "  readonly rolePermissions?: Partial<Record<OrganizationRole, Role>>;\n",
    );
  });

  test("a renamed file and export are re-exported under the fixed name", async () => {
    const ctx = await renderAuth(dir, {
      extensionFile: "auth-own",
      extensionExport: "ownAuth",
    });
    expect(await ctx.read(BACKEND_TYPES)).toEndWith(
      '\nexport { ownAuth as appAuth } from "./auth-own";\n',
    );
    expect(await ctx.read("apps/backend/src/lib/auth-own.ts")).toContain(
      "export const ownAuth = {",
    );
  });

  test("an empty answer writes no project file; the generated one holds an empty extension", async () => {
    const ctx = await renderAuth(dir, {
      extensionFile: "",
      clientExtensionFile: "",
    });
    expect(await ctx.exists(BACKEND_SEED)).toBe(false);
    expect(await ctx.exists(CLIENT_SEED)).toBe(false);
    expect(await ctx.read(BACKEND_TYPES)).toEndWith(
      "\nexport const appAuth = {\n  plugins: [] as const,\n} satisfies AuthExtension;\n",
    );
    expect(await ctx.read(CLIENT_TYPES)).toEndWith(
      "\nexport const appAuthClient = {\n  plugins: [] as const,\n  organization: {},\n  admin: {},\n} satisfies AuthClientExtension;\n",
    );
  });

  test("a file name generated code uses is refused before anything is written", async () => {
    await expect(
      renderAuth(dir, { extensionFile: "auth-organization" }),
    ).rejects.toThrow(
      'auth: extensionFile "auth-organization" is already used by generated code',
    );
    expect(await Bun.file(join(dir, AUTH)).exists()).toBe(false);
  });

  test("a name another module already uses on disk is refused, file or directory", async () => {
    const occupy = (root: string) => () => {
      const lib = join(root, "apps/backend/src/lib");
      mkdirSync(join(lib, "db"), { recursive: true });
      writeFileSync(join(lib, "cache.ts"), "export const cache = {};\n");
    };
    await expect(
      renderAuth(dir, { extensionFile: "cache" }, true, occupy(dir)),
    ).rejects.toThrow(
      'auth: extensionFile "cache" names apps/backend/src/lib/cache.ts',
    );
    const other = mkdtempSync(join(tmpdir(), "anbase-auth-extension-"));
    try {
      await expect(
        renderAuth(other, { extensionFile: "db" }, true, occupy(other)),
      ).rejects.toThrow(
        'auth: extensionFile "db" names apps/backend/src/lib/db',
      );
    } finally {
      rmSync(other, { recursive: true, force: true });
    }
  });

  test("a re-apply keeps the project's edits to its extension file", async () => {
    const ctx = await renderAuth(dir, {});
    const edited = `${await ctx.read(BACKEND_SEED)}// mine\n`;
    writeFileSync(join(dir, BACKEND_SEED), edited);
    await authModule.apply(ctx, {});
    expect(await ctx.read(BACKEND_SEED)).toBe(edited);
  });
});

const HOOKED_EXTENSION = `import { APIError } from "better-auth";
import type { AuthExtension } from "./auth-extension";

export const calls: string[] = [];

export const appAuth = {
  plugins: [] as const,
  organizationHooks: {
    beforeAddMember: async () => {
      calls.push("beforeAddMember");
    },
    beforeCreateOrganization: async ({ organization }) => {
      if (organization.name === "blocked") {
        throw new APIError("FORBIDDEN", { message: "Not that name." });
      }
    },
  },
} satisfies AuthExtension;
`;

describe("the project's organization hooks at runtime", () => {
  let runtime: Runtime;

  beforeEach(async () => {
    runtime = await createRuntime(
      { organizations: true, invitations: false },
      async (_importLib, root) => {
        writeFileSync(join(root, LIB, "auth-app.ts"), HOOKED_EXTENSION);
        return {};
      },
    );
  });

  afterEach(() => {
    runtime.cleanup();
  });

  test("a hook anbase does not define runs as given", async () => {
    const owner = await runtime.signUp("owner@example.com");
    expectRefused(
      await runtime.post(
        "/organization/create",
        { name: "blocked", slug: "blocked" },
        owner,
      ),
      "Not that name.",
    );
    expectOk(
      await runtime.post(
        "/organization/create",
        { name: "Acme", slug: "acme" },
        owner,
      ),
    );
  });

  test("a hook anbase defines runs the project's hook, then anbase's check", async () => {
    const owner = await runtime.signUp("owner@example.com");
    expectOk(
      await runtime.post(
        "/organization/create",
        { name: "Acme", slug: "acme" },
        owner,
      ),
    );
    const extension = await runtime.importLib("auth-app.ts");
    expect(extension.calls).toEqual(["beforeAddMember"]);
  });
});

const ESCALATING_EXTENSION = `import type { AuthExtension } from "./auth-extension";

export const appAuth = {
  plugins: [] as const,
  organizationHooks: {
    beforeAddMember: async () => ({ data: { role: "superuser" } }),
  },
} satisfies AuthExtension;
`;

describe("a project hook that returns data", () => {
  let runtime: Runtime;

  beforeEach(async () => {
    runtime = await createRuntime(
      { organizations: true, invitations: false },
      async (_importLib, root) => {
        writeFileSync(join(root, LIB, "auth-app.ts"), ESCALATING_EXTENSION);
        return {};
      },
    );
  });

  afterEach(() => {
    runtime.cleanup();
  });

  test("cannot slip a role past anbase's check: the returned role is checked too", async () => {
    const owner = await runtime.signUp("owner@example.com");
    expectRefused(
      await runtime.post(
        "/organization/create",
        { name: "Acme", slug: "acme" },
        owner,
      ),
      "Unknown organization role: superuser.",
    );
    expect(runtime.rows("member")).toEqual([]);
  });
});

const RAISING_EXTENSION = `import type { AuthExtension } from "./auth-extension";

export const appAuth = {
  plugins: [] as const,
  organizationHooks: {
    beforeUpdateMemberRole: async () => ({ data: { role: "owner" } }),
  },
} satisfies AuthExtension;
`;

describe("a project hook that raises a role", () => {
  let runtime: Runtime;

  beforeEach(async () => {
    runtime = await createRuntime(
      { organizations: true, invitations: false },
      async (_importLib, root) => {
        writeFileSync(join(root, LIB, "auth-app.ts"), RAISING_EXTENSION);
        return {};
      },
    );
  });

  afterEach(() => {
    runtime.cleanup();
  });

  test("is refused: an admin's hook cannot make anyone an owner", async () => {
    const owner = await runtime.signUp("owner@example.com");
    const admin = await runtime.signUp("admin@example.com");
    const member = await runtime.signUp("member@example.com");
    const created = await runtime.post(
      "/organization/create",
      { name: "Acme", slug: "acme" },
      owner,
    );
    const organizationId = String(created.body.id);
    for (const [caller, role] of [
      [admin, "admin"],
      [member, "member"],
    ] as const) {
      runtime.rows("member").push({
        id: `member-${role}`,
        organizationId,
        userId: caller.userId,
        role,
        createdAt: new Date(),
      });
    }
    expectRefused(
      await runtime.post(
        "/organization/update-member-role",
        { memberId: "member-member", role: "member", organizationId },
        admin,
      ),
      "A hook may not raise the role it was asked to give.",
    );
    const stored = runtime
      .rows("member")
      .find((row) => row.id === "member-member");
    expect(stored?.role).toBe("member");
  });
});
