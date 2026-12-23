import { readdir } from "node:fs/promises";
import { posix } from "node:path";
import { type Ctx, type ProjectView, readBase } from "@anbase/scaffold";
import { upgradeApplyLine } from "../answer-flag";
import { MATCH, matchGenerated } from "../backend/entry-match";
import { BACKEND_DIR, CLIENT_DIR } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";
import {
  SIGN_IN_LINK_CONFIRM,
  SIGN_IN_LINK_CONFIRM_PATH,
  signInLinkPagePath,
  signInLinkPageSource,
} from "./client-pages";
import { usesSameOriginApiProxy } from "./client-proxy";
import {
  confirmsLinks,
  type EmailSignInAnswers,
  type EmailSignInPlan,
  isCombined,
  resolveEmailSignIn,
} from "./email-sign-in";
import {
  AUTH_SIGN_IN_EMAIL_FILE,
  signInEmailCandidates,
  signInEmailSource,
} from "./email-sign-in-source";
import { AUTH_CONFIG_PATH, AUTH_MODULE_ID } from "./files";
import { retireInvitationEmail } from "./invitation-email-retire";
import {
  AUTH_INVITATION_EMAIL_PATH,
  type InvitationEmailSourceOptions,
} from "./invitation-email-source";
import { AUTH_METHOD, type EnabledMethods } from "./methods";

export const AUTH_SIGN_IN_EMAIL_PATH = `${BACKEND_DIR}/src/lib/${AUTH_SIGN_IN_EMAIL_FILE.file}.ts`;

const CLIENT_SRC = `${CLIENT_DIR}/src`;
const CLIENT_APP = `${CLIENT_SRC}/app`;
const SIGN_IN_LINK_PAGE = /\/sign-in-link\/page\.tsx$/;
const CONFIRM_IMPORT = "@/components/auth/sign-in-link-confirm";
const SOURCE_FILE = /\.(ts|tsx)$/;

async function readsAsAny(
  ctx: Ctx,
  path: string,
  current: string,
  candidates: readonly string[],
): Promise<boolean> {
  for (const candidate of candidates) {
    if (current === ctx.laidOut(path, candidate)) return true;
    const match = await matchGenerated(ctx, path, current, candidate);
    if (match.kind === MATCH.generated) return true;
  }
  return false;
}

/** What anbase last wrote at a path: its stored base, else renders from the recorded answers, else from the file's own values. */
export interface Generated {
  readonly recorded: () => readonly string[];
  readonly fromFile: (current: string) => readonly string[];
}

// The stored base is what anbase wrote; with one, anything else is the
// project's edit, even a value the other tiers would render.
async function readsAsGenerated(
  ctx: Ctx,
  path: string,
  current: string,
  generated: Generated,
): Promise<boolean> {
  const base = await readBase(ctx.cwd, path);
  if (base !== null) return readsAsAny(ctx, path, current, [base]);
  if (await readsAsAny(ctx, path, current, generated.recorded())) return true;
  return readsAsAny(ctx, path, current, generated.fromFile(current));
}

/** Deletes a file the answers no longer generate while it is as anbase wrote it; warns otherwise. True when deleted. */
export async function retire(
  ctx: Ctx,
  path: string,
  generated: Generated,
  whyItMatters: string,
): Promise<boolean> {
  if (!(await ctx.exists(path))) return false;
  const current = await ctx.read(path);
  if (await readsAsGenerated(ctx, path, current, generated)) {
    await ctx.deleteFile(path);
    return true;
  }
  warn(
    ctx,
    MODULE_WARNING_CODE.REMOVED_FILE_KEPT,
    `${path} is no longer generated and has local changes, so it was kept; delete it by hand if nothing needs it: ${whyItMatters}.`,
  );
  return false;
}

async function authStillSpreadsSignInEmail(ctx: Ctx): Promise<boolean> {
  if (!(await ctx.exists(AUTH_CONFIG_PATH))) return false;
  const auth = await ctx.read(AUTH_CONFIG_PATH);
  return auth.includes(AUTH_SIGN_IN_EMAIL_FILE.exported);
}

/**
 * With emailDelivery back to separate, the sign-in email file goes, but only
 * once auth.ts stops spreading it (`anbase upgrade` rewrites auth.ts; `add
 * --force` leaves a file it cannot tell from the project's own).
 */
export async function retireSignInEmail(
  ctx: Ctx,
  recorded: EmailSignInPlan,
): Promise<void> {
  if (!(await ctx.exists(AUTH_SIGN_IN_EMAIL_PATH))) return;
  if (await authStillSpreadsSignInEmail(ctx)) {
    warn(
      ctx,
      MODULE_WARNING_CODE.FILE_IN_USE,
      `${AUTH_CONFIG_PATH} still spreads ${AUTH_SIGN_IN_EMAIL_FILE.exported}, so ${AUTH_SIGN_IN_EMAIL_PATH} was kept; run ${upgradeApplyLine(AUTH_MODULE_ID)} to move both to separate delivery.`,
      `Run ${upgradeApplyLine(AUTH_MODULE_ID)} to move both to separate delivery.`,
    );
    return;
  }
  const fromAnswers = signInEmailSource({
    appName: ctx.appName,
    expiresInSeconds: recorded.expiresInSeconds,
    codeInSubject: recorded.codeInSubject,
    darkMode: recorded.darkMode,
    text: recorded.text,
    locale: recorded.locale,
    codeLength: recorded.codeLength,
  });
  await retire(
    ctx,
    AUTH_SIGN_IN_EMAIL_PATH,
    { recorded: () => [fromAnswers], fromFile: signInEmailCandidates },
    "it imports deliverAuthEmail, which auth-email.ts no longer exports",
  );
}

async function clientSourceFiles(ctx: Ctx): Promise<string[]> {
  if (!(await ctx.exists(CLIENT_SRC))) return [];
  const entries = await readdir(ctx.resolve(CLIENT_SRC), { recursive: true });
  return entries
    .filter((entry) => SOURCE_FILE.test(entry))
    .map((entry) => posix.join(CLIENT_SRC, entry.split("\\").join("/")));
}

// Any published prefix: a page left at a prefix the answers moved away from
// is found too.
function signInLinkPages(files: readonly string[], prefix: string): string[] {
  const found = files.filter(
    (file) => file.startsWith(`${CLIENT_APP}/`) && SIGN_IN_LINK_PAGE.test(file),
  );
  return [...new Set([signInLinkPagePath(prefix), ...found])];
}

async function componentStillImported(
  ctx: Ctx,
  files: readonly string[],
): Promise<string | undefined> {
  for (const file of files) {
    if (file === SIGN_IN_LINK_CONFIRM_PATH || !(await ctx.exists(file))) {
      continue;
    }
    if ((await ctx.read(file)).includes(CONFIRM_IMPORT)) return file;
  }
  return undefined;
}

/**
 * With emailLinkMode direct (or no published links), the confirm pages go,
 * and the form they render once none of them, nor anything else, imports it.
 */
export async function retireSignInLinkConfirm(
  ctx: Ctx,
  prefix: string,
): Promise<void> {
  const files = await clientSourceFiles(ctx);
  const page = signInLinkPageSource(ctx.scope);
  let deleted = false;
  for (const path of signInLinkPages(files, prefix)) {
    const retired = await retire(
      ctx,
      path,
      { recorded: () => [page], fromFile: () => [] },
      "it shadows the emailed link's route and reads SENT_LINKS.magicLinkConfirm",
    );
    deleted = deleted || retired;
  }
  if (!deleted || !(await ctx.exists(SIGN_IN_LINK_CONFIRM_PATH))) return;
  const importer = await componentStillImported(ctx, files);
  if (importer !== undefined) {
    warn(
      ctx,
      MODULE_WARNING_CODE.FILE_IN_USE,
      `${SIGN_IN_LINK_CONFIRM_PATH} was kept: ${importer} still imports it.`,
    );
    return;
  }
  await retire(
    ctx,
    SIGN_IN_LINK_CONFIRM_PATH,
    { recorded: () => [SIGN_IN_LINK_CONFIRM], fromFile: () => [] },
    "no generated page renders it any more",
  );
}

export interface Retiring {
  readonly signInEmail: boolean;
  readonly invitationEmail: boolean;
  /** The confirm page's path when the answers no longer generate it. */
  readonly confirmPage: string | null;
}

/** Which of the files above the answers no longer generate. */
export function retiring(
  project: Pick<ProjectView, "manifest">,
  answers: EmailSignInAnswers,
  methods: EnabledMethods,
  prefix: string,
  invitations: boolean,
): Retiring {
  const plan = resolveEmailSignIn(answers, methods);
  const confirms =
    usesSameOriginApiProxy(project) &&
    methods.has(AUTH_METHOD.emailLink) &&
    confirmsLinks(plan);
  return {
    signInEmail: !isCombined(plan),
    invitationEmail: !invitations,
    confirmPage: confirms ? null : signInLinkPagePath(prefix),
  };
}

/**
 * Deletes, while unedited, the files earlier answers generated that these do
 * not. `recorded` is the plan of the answers the manifest holds, which
 * rendered the file when no base was stored.
 */
export async function retireUnusedFiles(
  ctx: Ctx,
  plan: Retiring,
  prefix: string,
  recorded: EmailSignInPlan,
  recordedInvitation: InvitationEmailSourceOptions,
): Promise<void> {
  if (plan.signInEmail) await retireSignInEmail(ctx, recorded);
  if (plan.invitationEmail)
    await retireInvitationEmail(ctx, recordedInvitation);
  if (plan.confirmPage !== null) await retireSignInLinkConfirm(ctx, prefix);
}

/** What `anbase upgrade` lists under its after-apply steps for the files above. */
export async function retiredFileSteps(
  project: ProjectView,
  retiring: Retiring,
): Promise<string[]> {
  const steps: string[] = [];
  const signIn = await project.exists(AUTH_SIGN_IN_EMAIL_PATH);
  if (
    retiring.invitationEmail &&
    (await project.exists(AUTH_INVITATION_EMAIL_PATH))
  ) {
    steps.push(
      `deletes ${AUTH_INVITATION_EMAIL_PATH} while it is as generated`,
    );
  }
  if (retiring.signInEmail && signIn) {
    steps.push(`deletes ${AUTH_SIGN_IN_EMAIL_PATH} while it is as generated`);
  }
  if (retiring.confirmPage !== null) {
    steps.push(
      `deletes any sign-in-link confirm page under ${CLIENT_APP} while it is as generated, then ${SIGN_IN_LINK_CONFIRM_PATH} once nothing imports it`,
    );
  }
  return steps;
}
