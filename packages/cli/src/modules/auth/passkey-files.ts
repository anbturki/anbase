import type { Ctx } from "@anbase/scaffold";
import { upgradeAnswerLine, upgradeApplyLine } from "../answer-flag";
import { BACKEND_DIR, CLIENT_DIR, DB_DIR } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import { PASSKEY_PACKAGE } from "./better-auth";
import { addLockstepPlugins } from "./better-auth-lockstep";
import { AUTH_PASSKEY_RP_ID_ENV } from "./env";
import {
  AUTH_CLIENT_PATH,
  AUTH_CONFIG_PATH,
  AUTH_MODULE_ID,
  AUTH_PASSKEY_FILE,
  AUTH_PORT_PATH,
} from "./files";
import { AUTH_METHOD, type EnabledMethods } from "./methods";
import {
  type PasskeyAnswers,
  type PasskeyPlan,
  resolvePasskey,
} from "./passkey-answers";
import { passkeySource } from "./passkey-source";
import {
  PASSKEY_CLIENT,
  PASSKEY_PORT_GROUP,
  PASSKEY_PORT_GROUP_OPENING,
} from "./passkey-wiring";
import { retire } from "./retired-files";
import { PASSKEY_ATTACHMENTS, PASSKEY_USER_VERIFICATIONS } from "./sets";

export const AUTH_PASSKEY_PATH = `${BACKEND_DIR}/src/lib/${AUTH_PASSKEY_FILE.file}.ts`;

const RP_NAME_LINE = /^const RP_NAME = ("(?:[^"\\]|\\.)*");$/m;

function rpNameIn(source: string): string | null {
  const literal = RP_NAME_LINE.exec(source)?.[1];
  if (literal === undefined) return null;
  const parsed: unknown = JSON.parse(literal);
  return typeof parsed === "string" ? parsed : null;
}

function candidatesFor(source: string, scope: string): string[] {
  const rpName = rpNameIn(source);
  if (rpName === null) return [];
  const flags = [true, false] as const;
  return PASSKEY_USER_VERIFICATIONS.flatMap((userVerification) =>
    PASSKEY_ATTACHMENTS.flatMap((attachment) =>
      flags.map((requireVerifiedEmail) =>
        passkeySource(
          { rpName, userVerification, attachment, requireVerifiedEmail },
          scope,
        ),
      ),
    ),
  );
}

async function authStillSpreadsPasskeys(ctx: Ctx): Promise<boolean> {
  if (!(await ctx.exists(AUTH_CONFIG_PATH))) return false;
  return (await ctx.read(AUTH_CONFIG_PATH)).includes(
    AUTH_PASSKEY_FILE.exported,
  );
}

/** With passkeys off, the file goes once auth.ts stops spreading it, as the sign-up policy does. */
async function retirePasskeyFile(
  ctx: Ctx,
  recorded: PasskeyAnswers,
): Promise<void> {
  if (!(await ctx.exists(AUTH_PASSKEY_PATH))) return;
  if (await authStillSpreadsPasskeys(ctx)) {
    warn(
      ctx,
      MODULE_WARNING_CODE.FILE_IN_USE,
      `${AUTH_CONFIG_PATH} still spreads ${AUTH_PASSKEY_FILE.exported}, so ${AUTH_PASSKEY_PATH} was kept; run ${upgradeApplyLine(AUTH_MODULE_ID)} to turn passkeys off.`,
      `Run ${upgradeApplyLine(AUTH_MODULE_ID)} to turn passkeys off.`,
    );
    return;
  }
  const plan = resolvePasskey({ ...recorded, passkey: true }, ctx.appName);
  await retire(
    ctx,
    AUTH_PASSKEY_PATH,
    {
      recorded: () => (plan ? [passkeySource(plan, ctx.scope)] : []),
      fromFile: (current) => candidatesFor(current, ctx.scope),
    },
    "auth.passkey is off, so nothing imports it",
  );
}

/** Wholly generated from the answers; the project's own plugins live in the extension file. */
export async function writePasskeyFiles(
  ctx: Ctx,
  plan: PasskeyPlan | null,
  recorded: PasskeyAnswers,
): Promise<void> {
  if (plan === null) {
    await retirePasskeyFile(ctx, recorded);
    return;
  }
  await addLockstepPlugins(ctx, [
    { workspace: BACKEND_DIR, plugins: [PASSKEY_PACKAGE] },
    { workspace: CLIENT_DIR, plugins: [PASSKEY_PACKAGE] },
  ]);
  await ctx.write(AUTH_PASSKEY_PATH, passkeySource(plan, ctx.scope), {
    overwrite: true,
  });
  ctx.log.info(
    `auth: passkeys need their table; run bun run db:generate and bun run db:migrate in ${DB_DIR}.`,
  );
}

// better-auth's password sign-up creates a session for an address nobody has
// proven (emailAndPassword.requireEmailVerification is off in the generated
// auth.ts), so a passkey added in it outlives the owner taking the address back.
function warnIfUnprovenPasskeys(
  ctx: Ctx,
  plan: PasskeyPlan,
  methods: EnabledMethods,
): void {
  if (plan.requireVerifiedEmail || !methods.has(AUTH_METHOD.password)) return;
  warn(
    ctx,
    MODULE_WARNING_CODE.PASSKEY_UNVERIFIED_EMAIL,
    "auth: passkeyRequireVerifiedEmail=false with the password method lets someone sign up with another person's address, add a passkey, and keep signing in with it after the owner verifies the address and resets the password. Keep auth.passkeyRequireVerifiedEmail=true, or set emailAndPassword.requireEmailVerification in auth.ts so no session exists for an unproven address.",
    `Keep a verified email required (${upgradeAnswerLine<PasskeyAnswers>(AUTH_MODULE_ID, "passkeyRequireVerifiedEmail", "true")}), or require email verification in auth.ts.`,
  );
}

// What the generated files hold once passkeys are wired, and the line to add
// to a file the project has edited, which anbase leaves alone.
const WIRING = [
  {
    path: AUTH_CONFIG_PATH,
    marker: `...${AUTH_PASSKEY_FILE.exported}`,
    add: `import { ${AUTH_PASSKEY_FILE.exported} } from "./${AUTH_PASSKEY_FILE.file}" and ...${AUTH_PASSKEY_FILE.exported} in betterAuth's plugins`,
  },
  {
    path: AUTH_CLIENT_PATH,
    marker: `${PASSKEY_CLIENT}()`,
    add: `import { ${PASSKEY_CLIENT} } from "${PASSKEY_PACKAGE}/client" and ${PASSKEY_CLIENT}() in createAuthClient's plugins`,
  },
  {
    path: AUTH_PORT_PATH,
    marker: PASSKEY_PORT_GROUP_OPENING,
    add: `a ${PASSKEY_PORT_GROUP} group on authPort (signIn, register, list, remove; see the anbase-auth-ui skill)`,
  },
] as const;

async function warnIfUnwired(ctx: Ctx): Promise<void> {
  for (const { path, marker, add } of WIRING) {
    if (!(await ctx.exists(path))) continue;
    if ((await ctx.read(path)).includes(marker)) continue;
    warn(
      ctx,
      MODULE_WARNING_CODE.MANUAL_STEP,
      `auth: passkeys are on, but ${path} was left as it is and lacks them; add ${add}.`,
    );
  }
}

/**
 * After the other auth files: the variable goes beside AUTH_COOKIE_DOMAIN,
 * and a file the project edited is named with what it still needs.
 */
export async function finishPasskeys(
  ctx: Ctx,
  plan: PasskeyPlan | null,
  methods: EnabledMethods,
): Promise<void> {
  if (plan === null) return;
  warnIfUnprovenPasskeys(ctx, plan, methods);
  await warnIfUnwired(ctx);
  await ctx.addEnv({
    [AUTH_PASSKEY_RP_ID_ENV]: {
      description:
        "Passkey relying party ID: a host name every passkey origin ends with, such as example.com to share passkeys across subdomains; empty uses the first TRUSTED_ORIGINS entry's host",
      value: "",
    },
  });
}

export async function removePasskeyFiles(
  ctx: Ctx,
  answers: PasskeyAnswers,
): Promise<void> {
  if (resolvePasskey(answers, ctx.appName) === null) return;
  await ctx.deleteFile(AUTH_PASSKEY_PATH);
  await ctx.bunRemove(BACKEND_DIR, [PASSKEY_PACKAGE]);
  await ctx.bunRemove(CLIENT_DIR, [PASSKEY_PACKAGE]);
}
