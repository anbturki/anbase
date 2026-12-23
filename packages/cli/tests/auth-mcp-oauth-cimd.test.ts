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
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordModule } from "@anbase/scaffold";
import { AnswerError, parseAnswers } from "../src/answers";
import { modulesByIds } from "../src/discovery";
import authModule from "../src/modules/auth";
import { CIMD_PACKAGE } from "../src/modules/auth/better-auth";
import { resolveMcpOAuth } from "../src/modules/auth/mcp-oauth-plan";
import backendWorkersModule from "../src/modules/backend-workers";
import { renderAuth } from "./auth-mcp-render";
import { createProject, type Project } from "./auth-schema-project";
import {
  BACKEND_LIB,
  TSC_TIMEOUT_MS,
  typecheckGeneratedAuth,
} from "./auth-typecheck-harness";

const CIMD = { mcpOAuth: true, mcpClientMetadataDocuments: true } as const;
const AUTH_MCP = `${BACKEND_LIB}/auth-mcp.ts`;
const AUTH_EXTENSION = `${BACKEND_LIB}/auth-extension.ts`;
const WORKERS_REFUSAL = "auth: mcpClientMetadataDocuments needs a backend";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "anbase-auth-cimd-"));
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

type Rendered = Awaited<ReturnType<typeof renderAuth>>;

// The one bun add that installs the MCP plugins into the backend.
function installsMcpPlugins(command: Rendered["recorded"][number]): boolean {
  const isAdd = command.args[0] === "add";
  const inBackend = command.cwd.endsWith("apps/backend");
  return (
    isAdd &&
    inBackend &&
    command.args.some((arg) => arg.startsWith("@better-auth/mcp@"))
  );
}

function backendInstalls(ctx: Rendered): string[] {
  return ctx.recorded
    .filter(installsMcpPlugins)
    .flatMap((command) => command.args.slice(1));
}

describe("auth.mcpClientMetadataDocuments", () => {
  test("off by default: nothing of @better-auth/cimd is generated or installed", async () => {
    const ctx = await renderAuth(dir, { mcpOAuth: true });
    expect(resolveMcpOAuth({ mcpOAuth: true })?.clientMetadataDocuments).toBe(
      false,
    );
    expect(await ctx.read(AUTH_MCP)).not.toContain(CIMD_PACKAGE);
    expect(await ctx.read(AUTH_EXTENSION)).not.toContain(CIMD_PACKAGE);
    expect(backendInstalls(ctx).join(" ")).not.toContain(CIMD_PACKAGE);
  });

  test("on: the provider resolves URL client ids through the node transport, which the extension file can replace", async () => {
    const ctx = await renderAuth(dir, CIMD);
    const source = await ctx.read(AUTH_MCP);
    expect(source).toContain(
      'import { type CimdOptions, createCimdClientDiscovery } from "@better-auth/cimd";\nimport { fetchClientMetadataResource } from "@better-auth/cimd/node";\n',
    );
    expect(
      source,
    ).toContain(`const clientMetadataDocuments = createCimdClientDiscovery({
  fetchClientMetadataResource,
  metadataProfile: "mcp-2026-07-28",
  ...extension.clientMetadataDocuments,
} satisfies CimdOptions);`);
    expect(source).toContain(
      "  extensions: [{ clientDiscovery: clientMetadataDocuments }],\n",
    );
    expect(await ctx.read(AUTH_EXTENSION)).toContain(
      "  readonly clientMetadataDocuments?: Partial<CimdOptions>;\n",
    );
    expect(backendInstalls(ctx)).toContain(`${CIMD_PACKAGE}@1.7.7`);
  });

  test("--answer takes true or false only", () => {
    const modules = modulesByIds(["auth"]);
    expect(
      parseAnswers(["auth.mcpClientMetadataDocuments=true"], modules),
    ).toEqual({ auth: { mcpClientMetadataDocuments: true } });
    expect(() =>
      parseAnswers(["auth.mcpClientMetadataDocuments=yes"], modules),
    ).toThrow("mcpClientMetadataDocuments");
  });

  test("a redirect-origin allowlist is refused beside it, before anything is written", async () => {
    await expect(
      renderAuth(dir, { ...CIMD, mcpRedirectOrigins: "https://claude.ai" }),
    ).rejects.toThrow(
      "auth: mcpClientMetadataDocuments cannot run with mcpRedirectOrigins",
    );
    expect(await Bun.file(join(dir, AUTH_MCP)).exists()).toBe(false);
  });
});

describe("Cloudflare Workers", () => {
  test("applying auth with it on a project that has backend-workers is refused before anything is written", async () => {
    await expect(
      renderAuth(dir, CIMD, true, (ctx) => {
        recordModule(ctx.manifest, "backend-workers", "0.6.2", {});
      }),
    ).rejects.toThrow(WORKERS_REFUSAL);
    expect(await Bun.file(join(dir, AUTH_MCP)).exists()).toBe(false);
  });

  test("adding backend-workers to a project with it on is refused by auth's render check", async () => {
    const ctx = await renderAuth(dir, CIMD);
    recordModule(ctx.manifest, "auth", authModule.version, CIMD);
    const before = structuredClone(ctx.manifest);
    recordModule(
      ctx.manifest,
      "backend-workers",
      backendWorkersModule.version,
      {},
    );
    expect(authModule.observes).toContain("backend-workers");
    const check = Promise.resolve(
      authModule.checkRender?.({
        before: { ...ctx, manifest: before },
        after: ctx,
        applying: false,
      }),
    );
    await expect(check).rejects.toThrow(WORKERS_REFUSAL);
    // An answer error is printed as it is, not prefixed "auth: " a second time.
    await expect(check).rejects.toBeInstanceOf(AnswerError);
  });

  test("backend-workers alone, with it off, passes the check", async () => {
    const ctx = await renderAuth(dir, { mcpOAuth: true });
    recordModule(ctx.manifest, "auth", authModule.version, { mcpOAuth: true });
    recordModule(
      ctx.manifest,
      "backend-workers",
      backendWorkersModule.version,
      {},
    );
    await expect(
      Promise.resolve(
        authModule.checkRender?.({ before: ctx, after: ctx, applying: false }),
      ),
    ).resolves.toBeUndefined();
  });
});

describe("generated code type-checks against @better-auth/cimd", () => {
  test(
    "the defaults, and an extension file that sets its own fetch policy and transport",
    async () => {
      const probe = {
        [`${BACKEND_LIB}/auth-app.ts`]: `import { fetchClientMetadataResource } from "@better-auth/cimd/node";
import type { AuthExtension } from "./auth-extension";

export const appAuth = {
  plugins: [] as const,
  clientMetadataDocuments: {
    fetchClientMetadataResource: (input, init) => fetchClientMetadataResource(input, init),
    isMetadataDocumentUrlAllowed: (url) => new URL(url).hostname.endsWith(".example.com"),
    metadataFetchPolicy: { maximumFetchesPerMinute: 30 },
  },
} satisfies AuthExtension;
`,
      };
      const result = await typecheckGeneratedAuth(CIMD, probe);
      expect({ exitCode: result.exitCode, output: result.output }).toEqual({
        exitCode: 0,
        output: "",
      });
    },
    TSC_TIMEOUT_MS,
  );
});

describe("through anbase add and upgrade on a project with backend-workers", () => {
  const ANSWERS = [
    "auth.mcpOAuth=true",
    "auth.mcpClientMetadataDocuments=true",
  ];
  let project: Project;
  let errors: Mock<(...args: unknown[]) => void>;

  function printed(): string {
    return errors.mock.calls.flat().map(String).join(" ");
  }

  beforeEach(async () => {
    project = createProject();
    spyOn(console, "log").mockImplementation(() => {});
    spyOn(console, "warn").mockImplementation(() => {});
    errors = spyOn(console, "error").mockImplementation(() => {});
    await project.init(["backend-workers"]);
    expect(
      await project.upgrade(["client.sameOriginApiProxy=true"], true),
    ).toBe(0);
  });

  afterEach(() => {
    project.cleanup();
    mock.restore();
  });

  for (const apply of [false, true]) {
    test(`upgrade refuses before anything is written or recorded (apply: ${apply})`, async () => {
      const before = project.tree();
      expect(await project.upgrade(ANSWERS, apply)).toBe(1);
      expect(project.tree()).toEqual(before);
      expect(await project.recorded(["mcpClientMetadataDocuments"])).toEqual([
        undefined,
      ]);
      expect(printed()).toContain(`Refusing to upgrade: ${WORKERS_REFUSAL}`);
    });
  }

  test("add --force refuses with the message once", async () => {
    const before = project.tree();
    expect(await project.add("auth", ANSWERS)).toBe(1);
    expect(project.tree()).toEqual(before);
    expect(printed()).toContain(WORKERS_REFUSAL);
    expect(printed()).not.toContain("auth: auth:");
  });
});

describe("turning it off again", () => {
  let project: Project;
  let logs: Mock<(...args: unknown[]) => void>;

  beforeEach(async () => {
    project = createProject();
    logs = spyOn(console, "log").mockImplementation(() => {});
    spyOn(console, "warn").mockImplementation(() => {});
    spyOn(console, "error").mockImplementation(() => {});
    await project.init();
    expect(
      await project.upgrade(["client.sameOriginApiProxy=true"], true),
    ).toBe(0);
  });

  afterEach(() => {
    project.cleanup();
    mock.restore();
  });

  test("anbase upgrade --apply writes the unedited files back as they were before", async () => {
    expect(await project.upgrade(["auth.mcpOAuth=true"], true)).toBe(0);
    const off = [project.read(AUTH_MCP), project.read(AUTH_EXTENSION)];
    expect(
      await project.upgrade(["auth.mcpClientMetadataDocuments=true"], true),
    ).toBe(0);
    expect(project.read(AUTH_MCP)).toContain(CIMD_PACKAGE);
    logs.mockClear();
    expect(
      await project.upgrade(["auth.mcpClientMetadataDocuments=false"], false),
    ).toBe(0);
    expect(logs.mock.calls.flat().map(String).join(" ")).toContain(
      "apps/backend: bun remove @better-auth/cimd, once no source file there imports @better-auth/cimd",
    );
    expect(
      await project.upgrade(["auth.mcpClientMetadataDocuments=false"], true),
    ).toBe(0);
    expect([project.read(AUTH_MCP), project.read(AUTH_EXTENSION)]).toEqual(off);
  });
});
