import type { Ctx, SiblingEvent } from "@anbase/scaffold";
import type { BuiltInModule, BuiltInModuleId } from "../../module-ids";
import { anbaseSpec } from "../../versions";
import { withExtensionExport } from "../extension";
import { externalSpecs, modulePackages } from "../external-packages";
import {
  ANBASE_DB_PACKAGE,
  BACKEND_DIR,
  DB_DIR,
  DB_SCHEMAS_BARREL,
  dbPackage,
  workspaceSpec,
} from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  type AuditAnswers,
  type AuditPlan,
  auditAnswerSpecs,
  resolveAudit,
} from "./answers";
import {
  AUTH_EVENT_ANSWER_SPECS,
  resolveOrganizationAudit,
} from "./auth-events";
import { planAuditMigrations, syncAuditMigrations } from "./migration";
import {
  AUDIT_PORT_PATH,
  AUDIT_SCHEMA_FILE,
  AUDIT_SCHEMA_PATH,
  auditPortFile,
  auditSchemaFile,
  SESSION_ACTOR_PATH,
  sessionActorFile,
} from "./sources";
import { auditTaskEnv } from "./task-env";

const MODULE_VERSION = "0.5.0";

export const AUDIT_EXTERNAL_PACKAGES = modulePackages(["zod"]);

const SCHEMA_EXPORT = `export * from "./${AUDIT_SCHEMA_FILE}";`;

const AUDIT_PACKAGE = "@anbase/audit";
const DB: BuiltInModuleId = "db";
const AUTH: BuiltInModuleId = "auth";

function recordedPlan(ctx: Ctx): AuditPlan {
  return resolveAudit(ctx.manifest.modules.audit?.answers ?? {});
}

async function exportSchema(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(DB_SCHEMAS_BARREL))) return;
  const current = await ctx.read(DB_SCHEMAS_BARREL);
  if (current.includes(SCHEMA_EXPORT)) return;
  await ctx.write(
    DB_SCHEMAS_BARREL,
    withExtensionExport(current, AUDIT_SCHEMA_FILE),
    {
      overwrite: true,
    },
  );
}

async function unexportSchema(ctx: Ctx): Promise<void> {
  if (!(await ctx.exists(DB_SCHEMAS_BARREL))) return;
  const current = await ctx.read(DB_SCHEMAS_BARREL);
  if (!current.includes(SCHEMA_EXPORT)) return;
  const kept = current.split("\n").filter((line) => line !== SCHEMA_EXPORT);
  await ctx.write(DB_SCHEMAS_BARREL, kept.join("\n"), { overwrite: true });
}

// Written once: the project may extend it, and a later auth re-apply must not
// undo that. `anbase upgrade` carries a changed sessionActorKind through its merge.
async function writeSessionActor(ctx: Ctx, plan: AuditPlan): Promise<void> {
  if (await ctx.exists(SESSION_ACTOR_PATH)) return;
  await ctx.write(SESSION_ACTOR_PATH, sessionActorFile(plan));
}

// Checked here too, so a bad answer fails before audit writes anything.
function recordsOrganizations(ctx: Ctx): boolean {
  return ctx.manifest.modules[AUTH]?.answers?.organizations === true;
}

const auditModule: BuiltInModule<AuditAnswers> = {
  id: "audit",
  name: "Append-only audit log on @anbase/audit",
  description:
    "An audit table in packages/db from @anbase/audit's createAuditTable, a custom migration whose triggers refuse UPDATE, DELETE and TRUNCATE on it (and, with db.appRole, limit the app role to INSERT and SELECT), and apps/backend/src/lib/audit.ts: the AuditPort on the project's database plus auditedTransaction for recording events inside the transaction they describe. With auth, a sessionActor helper.",
  category: "db",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "shared", "db", "backend"],
  // db is required, and observed too: a db re-apply that writes new app-role
  // grants can re-give the role UPDATE and DELETE, so audit revokes them again.
  observes: [DB, AUTH],
  defaultEnabled: false,
  taskEnv: auditTaskEnv,
  answerSpecs: { ...auditAnswerSpecs, ...AUTH_EVENT_ANSWER_SPECS },

  async apply(ctx: Ctx, answers: AuditAnswers) {
    const plan = resolveAudit(answers);
    if (recordsOrganizations(ctx)) resolveOrganizationAudit(answers);

    await ctx.bunAdd(DB_DIR, [anbaseSpec(AUDIT_PACKAGE)]);
    await ctx.bunAdd(BACKEND_DIR, [
      workspaceSpec(dbPackage(ctx.scope)),
      anbaseSpec(AUDIT_PACKAGE),
      anbaseSpec(ANBASE_DB_PACKAGE),
      anbaseSpec("@anbase/env"),
      ...(await externalSpecs(ctx, BACKEND_DIR, AUDIT_EXTERNAL_PACKAGES)),
    ]);

    if (!(await ctx.exists(AUDIT_SCHEMA_PATH))) {
      await ctx.write(AUDIT_SCHEMA_PATH, auditSchemaFile(plan));
    }
    await exportSchema(ctx);
    if (!(await ctx.exists(AUDIT_PORT_PATH))) {
      await ctx.write(
        AUDIT_PORT_PATH,
        auditPortFile({ plan, dbPackage: dbPackage(ctx.scope) }),
      );
    }

    await ctx.addEnv({
      [plan.cursorKeyEnv]: {
        description:
          "32-byte base64 key encrypting audit list cursors (openssl rand -base64 32); rotating it sends open cursors back to page one",
        required: true,
        value: "",
      },
    });

    await syncAuditMigrations(ctx, plan);
  },

  async revert(ctx: Ctx, answers: AuditAnswers) {
    const plan = resolveAudit(answers);
    await ctx.deleteFile(AUDIT_PORT_PATH);
    await ctx.deleteFile(SESSION_ACTOR_PATH);
    await ctx.deleteFile(AUDIT_SCHEMA_PATH);
    await unexportSchema(ctx);
    await ctx.removeEnv([plan.cursorKeyEnv]);
    await ctx.bunRemove(BACKEND_DIR, [AUDIT_PACKAGE]);
    await ctx.bunRemove(DB_DIR, [AUDIT_PACKAGE]);
    warn(
      ctx,
      MODULE_WARNING_CODE.DATA_KEPT,
      `audit: removed the ${plan.tableName} schema; the table and its rows stay in the database, and the next bun run db:generate writes a DROP TABLE for it. Delete that statement from the migration to keep the history.`,
    );
  },

  async onSiblingApplied(ctx: Ctx, sibling: SiblingEvent) {
    const plan = recordedPlan(ctx);
    if (sibling.id === DB) await syncAuditMigrations(ctx, plan);
    if (sibling.id === AUTH) await writeSessionActor(ctx, plan);
  },

  async onSiblingReverted(ctx: Ctx, sibling: SiblingEvent) {
    if (sibling.id === AUTH) await ctx.deleteFile(SESSION_ACTOR_PATH);
  },

  upgrade: {
    plan: (project, answers) =>
      planAuditMigrations(project, resolveAudit(answers)),
    apply: (ctx, answers) => syncAuditMigrations(ctx, resolveAudit(answers)),
  },
};

export default auditModule;
