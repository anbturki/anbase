import { afterEach, describe, expect, test } from "bun:test";
import { PASSKEY_REFUSALS } from "../src/modules/auth/passkey-source";
import {
  APP_RP_ID,
  CLOSED,
  call,
  codeSignIn,
  Jar,
  OTHER_ORIGIN,
  passwordUser,
  RP_ID_ENV,
  register,
  seedVerifiedUser,
  signInWithPasskey,
  start,
  stopPasskeyRuntime,
  text,
  verifyEmail,
} from "./support/passkey-runtime";
import { SoftAuthenticator } from "./webauthn-soft-authenticator";

afterEach(stopPasskeyRuntime);

describe("passkeys at runtime", () => {
  test("a verified user adds a passkey and signs in with it; the relying party is the web app", async () => {
    const rt = await start({});
    const jar = await passwordUser(rt, "a@example.com");
    verifyEmail(rt, "a@example.com");
    const device = new SoftAuthenticator();
    expect((await register(rt, jar, device)).status).toBe(200);
    expect(rt.rows("passkey").map((row) => row.userId)).toEqual([
      rt.rows("user")[0]?.id,
    ]);

    const options = await call(rt, "/passkey/generate-authenticate-options", {
      jar: new Jar(),
    });
    expect(text(options.body, "rpId")).toBe(APP_RP_ID);
    const signedIn = await signInWithPasskey(rt, device);
    expect({
      status: signedIn.status,
      email: text(signedIn.body, "user", "email"),
    }).toEqual({
      status: 200,
      email: "a@example.com",
    });
    expect(rt.rows("user")).toHaveLength(1);
  });

  test("an unverified address cannot add a passkey, and nobody can without a session", async () => {
    const rt = await start({});
    const jar = await passwordUser(rt, "u@example.com");
    const refused = await register(rt, jar, new SoftAuthenticator());
    expect({ status: refused.status, code: refused.body.code }).toEqual({
      status: 403,
      code: PASSKEY_REFUSALS.emailNotVerified.code,
    });
    const anonymous = await register(rt, new Jar(), new SoftAuthenticator());
    expect(anonymous.status).toBe(401);
    expect(rt.rows("passkey")).toEqual([]);
  });

  test("a ceremony run on another origin is refused even when better-auth trusts its Origin header", async () => {
    const rt = await start({});
    const jar = await passwordUser(rt, "o@example.com");
    verifyEmail(rt, "o@example.com");
    const device = new SoftAuthenticator();
    const elsewhere = await register(rt, jar, device, { origin: OTHER_ORIGIN });
    expect(elsewhere.body.code).toBe("FAILED_TO_VERIFY_REGISTRATION");
    expect(rt.rows("passkey")).toEqual([]);

    expect((await register(rt, jar, device)).status).toBe(200);
    const signIn = await signInWithPasskey(rt, device, {
      origin: OTHER_ORIGIN,
    });
    expect(signIn.body.code).toBe("AUTHENTICATION_FAILED");
  });

  test("userVerification=required refuses a passkey the device did not verify", async () => {
    const rt = await start({ passkeyUserVerification: "required" });
    const jar = await passwordUser(rt, "v@example.com");
    verifyEmail(rt, "v@example.com");
    const device = new SoftAuthenticator();
    const unverified = await register(rt, jar, device, { userVerified: false });
    expect({ status: unverified.status, code: unverified.body.code }).toEqual({
      status: 403,
      code: PASSKEY_REFUSALS.userNotVerified.code,
    });
    expect((await register(rt, jar, device)).status).toBe(200);
    const signIn = await signInWithPasskey(rt, device, { userVerified: false });
    expect({ status: signIn.status, code: signIn.body.code }).toEqual({
      status: 401,
      code: PASSKEY_REFUSALS.userNotVerified.code,
    });
    expect((await signInWithPasskey(rt, device)).status).toBe(200);
  });

  test("preferred (the default) accepts a passkey without user verification", async () => {
    const rt = await start({});
    const jar = await passwordUser(rt, "p@example.com");
    verifyEmail(rt, "p@example.com");
    const device = new SoftAuthenticator();
    expect(
      (await register(rt, jar, device, { userVerified: false })).status,
    ).toBe(200);
    expect(
      (await signInWithPasskey(rt, device, { userVerified: false })).status,
    ).toBe(200);
  });

  test("an empty TRUSTED_ORIGINS refuses every ceremony", async () => {
    const rt = await start({}, []);
    const jar = await passwordUser(rt, "e@example.com");
    verifyEmail(rt, "e@example.com");
    const refused = await register(rt, jar, new SoftAuthenticator());
    expect(refused.body.code).toBe("FAILED_TO_VERIFY_REGISTRATION");
    expect(rt.rows("passkey")).toEqual([]);
  });

  test("AUTH_PASSKEY_RP_ID sets the RP ID the web app's origins share", async () => {
    process.env[RP_ID_ENV] = "localhost";
    const rt = await start({});
    const options = await call(rt, "/passkey/generate-authenticate-options", {
      jar: new Jar(),
    });
    expect(text(options.body, "rpId")).toBe("localhost");
  });
});

describe("passkeys under a restricted sign-up", () => {
  for (const signUp of ["closed", "invite"] as const) {
    test(`signUp=${signUp}: a passkey never creates an account`, async () => {
      const rt = await start({ signUp });
      const stranger = await signInWithPasskey(rt, new SoftAuthenticator());
      expect(stranger.status).toBe(401);
      const anonymous = await register(rt, new Jar(), new SoftAuthenticator());
      expect(anonymous.status).toBe(401);
      expect(rt.rows("user")).toEqual([]);
    });
  }

  test("signUp=closed: an existing user adds a passkey after a code sign-in and signs in with it", async () => {
    const rt = await start({ signUp: "closed" });
    const newcomer = await codeSignIn(rt, "new@example.com");
    expect(newcomer.body.message).toBe(CLOSED);

    await seedVerifiedUser(rt, "member@example.com");
    const member = await codeSignIn(rt, "member@example.com");
    expect(member.status).toBe(200);
    const device = new SoftAuthenticator();
    expect((await register(rt, member.jar, device)).status).toBe(200);
    const signedIn = await signInWithPasskey(rt, device);
    expect(text(signedIn.body, "user", "email")).toBe("member@example.com");
    expect(rt.rows("user").map((user) => user.email)).toEqual([
      "member@example.com",
    ]);
  });
});
