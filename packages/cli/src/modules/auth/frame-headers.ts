import type { Ctx } from "@anbase/scaffold";
import { CLIENT_DIR, CLIENT_NEXT_CONFIG } from "../paths";
import { MODULE_WARNING_CODE, type ModuleWarningCode } from "../warnings";
import { installedVersion } from "./better-auth-lockstep";

const NEXT_PACKAGE = "@anbase/next";
/** The @anbase/next release whose withPreset first sent frame headers. */
export const FRAMING_RELEASE = "0.6.0";

const PRESET_CALL = "withPreset(";
const DEPENDENCY_FIELDS = ["dependencies", "devDependencies"] as const;
const RANGE_FLOOR = /^[\^~]?(\d+\.\d+\.\d+)/;
const OWN_CSP = /content-security-policy/i;
const FRAME_ANCESTORS = /frame-ancestors/i;
const FRAMING_KEY = /\bframing\s*:/;
const FRAMING_OFF = /\bframing\s*:\s*false\b/;
const BLOCK_COMMENT = /\/\*[\s\S]*?\*\//g;
// A `//` at a line start or after whitespace or `;`: never the `//` of a URL in a string.
const LINE_COMMENT = /(^|[\s;])\/\/.*$/gm;

function withoutComments(source: string): string {
  return source.replace(BLOCK_COMMENT, "").replace(LINE_COMMENT, "$1");
}

function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// The installed version, else the lowest the workspace declares (`^0.6.0`
// reads as 0.6.0); null when neither can be read, as in a render.
async function nextVersion(ctx: Ctx): Promise<string | null> {
  const installed = await installedVersion(ctx, CLIENT_DIR, NEXT_PACKAGE);
  if (installed !== null) return installed;
  const manifest = `${CLIENT_DIR}/package.json`;
  if (!(await ctx.exists(manifest))) return null;
  const parsed = parsedJson(await ctx.read(manifest));
  for (const field of DEPENDENCY_FIELDS) {
    const declared = Reflect.get(
      Object(Reflect.get(Object(parsed), field)),
      NEXT_PACKAGE,
    );
    const floor =
      typeof declared === "string"
        ? RANGE_FLOOR.exec(declared)?.[1]
        : undefined;
    if (floor !== undefined) return floor;
  }
  return null;
}

function framingAdvice(paths: string): string {
  return `send X-Frame-Options: DENY and Content-Security-Policy: frame-ancestors 'none' for ${paths} from its headers() (see the anbase-next skill, "Frame headers")`;
}

/** Why the frame headers might not cover some paths: the warning's code, the reason, and the fix. */
export interface FramingGap {
  readonly code: ModuleWarningCode;
  readonly reason: string;
  readonly hint: string;
}

/** Why the frame headers might not cover `paths`, or null when withPreset's default covers them. */
export async function frameHeadersGap(
  ctx: Ctx,
  paths: string,
): Promise<FramingGap | null> {
  const exists = await ctx.exists(CLIENT_NEXT_CONFIG);
  const source = exists
    ? withoutComments(await ctx.read(CLIENT_NEXT_CONFIG))
    : "";
  const callsPreset = source.includes(PRESET_CALL);
  if (!callsPreset || FRAMING_OFF.test(source)) {
    return {
      code: MODULE_WARNING_CODE.FRAMING_HEADERS_REQUIRED,
      reason: `${CLIENT_NEXT_CONFIG} does not call ${NEXT_PACKAGE}'s withPreset with framing on, so nothing sends frame headers: call withPreset(nextConfig), or ${framingAdvice(paths)}`,
      hint: `Call withPreset(nextConfig) in ${CLIENT_NEXT_CONFIG} with framing on, or ${framingAdvice(paths)}.`,
    };
  }
  const version = await nextVersion(ctx);
  if (version !== null && Bun.semver.order(version, FRAMING_RELEASE) < 0) {
    return {
      code: MODULE_WARNING_CODE.FRAMING_PACKAGE_OUTDATED,
      reason: `${CLIENT_DIR} has ${NEXT_PACKAGE} ${version}, whose withPreset sends no frame headers; run bun add ${NEXT_PACKAGE}@^${FRAMING_RELEASE} in ${CLIENT_DIR}, or ${framingAdvice(paths)}`,
      hint: `Run bun add ${NEXT_PACKAGE}@^${FRAMING_RELEASE} in ${CLIENT_DIR}.`,
    };
  }
  if (OWN_CSP.test(source) && !FRAME_ANCESTORS.test(source)) {
    return {
      code: MODULE_WARNING_CODE.FRAMING_OWN_CSP,
      reason: `${CLIENT_NEXT_CONFIG} sets its own Content-Security-Policy, which replaces withPreset's on the paths it covers; add frame-ancestors 'none' to it for ${paths}`,
      hint: `Add frame-ancestors 'none' to the Content-Security-Policy ${CLIENT_NEXT_CONFIG} sets for ${paths}.`,
    };
  }
  if (FRAMING_KEY.test(source)) {
    return {
      code: MODULE_WARNING_CODE.FRAMING_SETTINGS_REVIEW,
      reason: `${CLIENT_NEXT_CONFIG} passes its own framing settings to withPreset; check they still deny framing for ${paths}`,
      hint: `Check that the framing settings ${CLIENT_NEXT_CONFIG} passes to withPreset still deny framing for ${paths}.`,
    };
  }
  return null;
}
