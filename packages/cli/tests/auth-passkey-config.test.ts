import { afterEach, describe, expect, test } from "bun:test";
import {
  APP_ORIGIN,
  call,
  Jar,
  passwordUser,
  RP_ID_ENV,
  register,
  signInWithPasskey,
  start,
  stopPasskeyRuntime,
  text,
  verifyEmail,
} from "./support/passkey-runtime";
import { SoftAuthenticator } from "./webauthn-soft-authenticator";

afterEach(stopPasskeyRuntime);

const DAY_MS = 86_400_000;

async function verifiedUser(
  email: string,
  rt: Awaited<ReturnType<typeof start>>,
) {
  const jar = await passwordUser(rt, email);
  verifyEmail(rt, email);
  return jar;
}

describe("the relying party from TRUSTED_ORIGINS and AUTH_PASSKEY_RP_ID", () => {
  test("an app scheme or extension entry in TRUSTED_ORIGINS is skipped, not fatal", async () => {
    const rt = await start({}, [
      "myapp://callback",
      "chrome-extension://abc",
      APP_ORIGIN,
    ]);
    const jar = await verifiedUser("s@example.com", rt);
    expect((await register(rt, jar, new SoftAuthenticator())).status).toBe(200);
  });

  test("the RP ID is lowercased, and a ceremony on a subdomain works under it", async () => {
    process.env[RP_ID_ENV] = "LocalHost";
    const rt = await start({});
    const options = await call(rt, "/passkey/generate-authenticate-options", {
      jar: new Jar(),
    });
    expect(text(options.body, "rpId")).toBe("localhost");
    const jar = await verifiedUser("r@example.com", rt);
    const device = new SoftAuthenticator();
    expect((await register(rt, jar, device)).status).toBe(200);
    expect(
      text((await signInWithPasskey(rt, device)).body, "user", "email"),
    ).toBe("r@example.com");
  });

  test("an IP address is refused at startup", async () => {
    process.env[RP_ID_ENV] = "127.0.0.1";
    await expect(start({})).rejects.toThrow(
      "an IP address cannot be a passkey RP ID",
    );
  });

  test("an IP address first in TRUSTED_ORIGINS is refused at startup, as the variable is", async () => {
    await expect(start({}, ["http://127.0.0.1:3001"])).rejects.toThrow(
      "TRUSTED_ORIGINS starts with http://127.0.0.1:3001: an IP address cannot be a passkey RP ID; set AUTH_PASSKEY_RP_ID.",
    );
  });

  test("a single-label RP ID other than localhost, or one with a port, is refused", async () => {
    process.env[RP_ID_ENV] = "intranet";
    await expect(start({})).rejects.toThrow(
      "a single-label host name other than localhost cannot be a passkey RP ID",
    );
    stopPasskeyRuntime();
    process.env[RP_ID_ENV] = "example.com:443";
    await expect(start({})).rejects.toThrow(
      "a passkey RP ID is a lowercase host name (punycode for an internationalised domain), with no port or trailing dot",
    );
  });

  test("an RP ID that covers no trusted origin fails at startup", async () => {
    process.env[RP_ID_ENV] = "example.com";
    await expect(start({})).rejects.toThrow(
      `AUTH_PASSKEY_RP_ID example.com covers none of TRUSTED_ORIGINS (${APP_ORIGIN})`,
    );
  });
});

describe("the passkey policy's answers", () => {
  test("userVerification=required asks for it when signing in, not only when registering", async () => {
    const rt = await start({ passkeyUserVerification: "required" });
    const options = await call(rt, "/passkey/generate-authenticate-options", {
      jar: new Jar(),
    });
    expect(text(options.body, "userVerification")).toBe("required");
    const preferred = await start({});
    const defaults = await call(
      preferred,
      "/passkey/generate-authenticate-options",
      { jar: new Jar() },
    );
    expect(text(defaults.body, "userVerification")).toBe("preferred");
  });

  test("passkeyRequireVerifiedEmail=false lets an unproven address add a passkey", async () => {
    const rt = await start({ passkeyRequireVerifiedEmail: false });
    const jar = await passwordUser(rt, "n@example.com");
    expect((await register(rt, jar, new SoftAuthenticator())).status).toBe(200);
  });

  test("a stale session cannot add a passkey", async () => {
    const rt = await start({});
    const jar = await verifiedUser("f@example.com", rt);
    for (const session of rt.rows("session")) {
      session.createdAt = new Date(Date.now() - 2 * DAY_MS);
    }
    const stale = await register(rt, jar, new SoftAuthenticator());
    expect({ status: stale.status, code: stale.body.code }).toEqual({
      status: 403,
      code: "SESSION_NOT_FRESH",
    });
  });

  test("a user cannot delete another user's passkey", async () => {
    const rt = await start({});
    const owner = await verifiedUser("owner@example.com", rt);
    expect((await register(rt, owner, new SoftAuthenticator())).status).toBe(
      200,
    );
    const id = String(rt.rows("passkey")[0]?.id);
    const other = await verifiedUser("other@example.com", rt);
    const refused = await call(rt, "/passkey/delete-passkey", {
      jar: other,
      body: { id },
    });
    // @better-auth/passkey answers a foreign passkey with 401 (forbiddenStatus).
    expect(refused.status).toBe(401);
    expect(rt.rows("passkey").map((row) => row.id)).toEqual([id]);
    const own = await call(rt, "/passkey/delete-passkey", {
      jar: owner,
      body: { id },
    });
    expect({ status: own.status, left: rt.rows("passkey") }).toEqual({
      status: 200,
      left: [],
    });
  });
});
