import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createCtx, createLogger } from "@anbase/scaffold";
import { retireInvitationEmail } from "../src/modules/auth/invitation-email-retire";
import {
  invitationEmailCandidates,
  invitationEmailSource,
} from "../src/modules/auth/invitation-email-source";
import { createProject, type Project } from "./auth-schema-project";

const INVITATION = "apps/backend/src/lib/auth-invitation-email.ts";
const ORGANIZATION = "apps/backend/src/lib/auth-organization.ts";

let project: Project;

beforeEach(() => {
  project = createProject();
  spyOn(console, "log").mockImplementation(() => {});
  spyOn(console, "warn").mockImplementation(() => {});
  spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  project.cleanup();
  mock.restore();
});

test("the retire step deletes the unedited file once auth-organization.ts stops importing it", async () => {
  const ctx = await createCtx({
    cwd: project.dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    log: createLogger({ quiet: true }),
  });
  const recorded = {
    locale: "en",
    noun: "organization",
    nounAr: "مؤسسة",
    nameMaxLength: 100,
    darkMode: true,
  } as const;
  await ctx.write(INVITATION, invitationEmailSource(recorded));
  await ctx.write(
    ORGANIZATION,
    'import { sendInvitation } from "./auth-invitation-email";\n',
  );
  await retireInvitationEmail(ctx, recorded);
  expect(existsSync(join(project.dir, INVITATION))).toBe(true);
  await ctx.write(ORGANIZATION, "export {};\n", { overwrite: true });
  await retireInvitationEmail(ctx, recorded);
  expect(existsSync(join(project.dir, INVITATION))).toBe(false);
});

test("the default (dark enabled) renders no colorSchemes text, matching every file auth wrote before 0.19.0", () => {
  const rendered = invitationEmailSource({
    locale: "en",
    noun: "organization",
    nounAr: "مؤسسة",
    nameMaxLength: 100,
    darkMode: true,
  });
  expect(rendered).not.toContain("colorSchemes");
  expect(invitationEmailCandidates(rendered)).toContain(rendered);
});

test("emailDarkMode=false renders light-only into the invitation email, and back again", async () => {
  await project.init();
  expect(await project.upgrade(["auth.organizations=true"], true)).toBe(0);
  expect(project.read(INVITATION)).not.toContain("colorSchemes");
  expect(await project.upgrade(["auth.emailDarkMode=false"], true)).toBe(0);
  expect(project.read(INVITATION)).toContain('colorSchemes: ["light"]');
  expect(await project.upgrade(["auth.emailDarkMode=true"], true)).toBe(0);
  expect(project.read(INVITATION)).not.toContain("colorSchemes");
});

test("turning invitations off deletes the unedited invitation email, and keeps an edited one", async () => {
  await project.init();
  expect(await project.upgrade(["auth.organizations=true"], true)).toBe(0);
  expect(project.read(INVITATION)).toContain(
    'subject: "You\'re invited to join an organization"',
  );
  expect(await project.upgrade(["auth.invitations=false"], true)).toBe(0);
  expect(existsSync(join(project.dir, INVITATION))).toBe(false);

  expect(await project.upgrade(["auth.invitations=true"], true)).toBe(0);
  const edited = `${project.read(INVITATION)}// ours\n`;
  writeFileSync(join(project.dir, INVITATION), edited);
  expect(await project.upgrade(["auth.invitations=false"], true)).toBe(0);
  expect(project.read(INVITATION)).toBe(edited);
});

test("a custom Arabic noun renders into the ar copy, and later changes still fast-forward it", async () => {
  await project.init();
  expect(await project.upgrade(["auth.organizations=true"], true)).toBe(0);
  expect(project.read(INVITATION)).toContain(
    'subject: "دعوة للانضمام إلى مؤسسة"',
  );
  expect(await project.upgrade(["auth.organizationNounAr=شركة"], true)).toBe(0);
  expect(project.read(INVITATION)).toContain(
    'subject: "دعوة للانضمام إلى شركة"',
  );
});

test("invitationEmailCandidates recognises its own render of a custom Arabic noun, for both locales", () => {
  for (const locale of ["en", "ar"] as const) {
    const options = {
      locale,
      noun: "organization",
      nounAr: "شركة",
      nameMaxLength: 100,
      darkMode: true,
    } as const;
    const src = invitationEmailSource(options);
    expect(invitationEmailCandidates(src)).toContain(src);
  }
});

test("the retire step keeps a file edited outside the noun, even with a custom noun on disk", async () => {
  const ctx = await createCtx({
    cwd: project.dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    log: createLogger({ quiet: true }),
  });
  const onDisk = {
    locale: "ar",
    noun: "organization",
    nounAr: "شركة",
    nameMaxLength: 100,
    darkMode: true,
  } as const;
  // Editing the preheader (fixed text no answer parameterises) is what no
  // candidate the generator could produce will ever match, so this edits
  // text outside the noun's own capture.
  const edited = invitationEmailSource(onDisk).replace("دعاك", "دعاك // ours");
  await ctx.write(INVITATION, edited);
  await ctx.write(ORGANIZATION, "export {};\n");
  await retireInvitationEmail(ctx, {
    locale: "ar",
    noun: "organization",
    nounAr: "مؤسسة",
    nameMaxLength: 100,
    darkMode: true,
  });
  expect(existsSync(join(project.dir, INVITATION))).toBe(true);
  expect(project.read(INVITATION)).toBe(edited);
});

test("the retire step keeps a file hand-edited inside the Arabic noun itself", async () => {
  const ctx = await createCtx({
    cwd: project.dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    log: createLogger({ quiet: true }),
  });
  const onDisk = {
    locale: "ar",
    noun: "organization",
    nounAr: "شركة",
    nameMaxLength: 100,
    darkMode: true,
  } as const;
  // A value with a { is something no answer could have produced (the
  // validator refuses it), so this proves the extraction regex rejects it
  // too, instead of capturing it as if it were an ordinary custom noun.
  const edited = invitationEmailSource(onDisk).replace(
    "شركة",
    "{organization}",
  );
  await ctx.write(INVITATION, edited);
  await ctx.write(ORGANIZATION, "export {};\n");
  await retireInvitationEmail(ctx, {
    locale: "ar",
    noun: "organization",
    nounAr: "مؤسسة",
    nameMaxLength: 100,
    darkMode: true,
  });
  expect(existsSync(join(project.dir, INVITATION))).toBe(true);
  expect(project.read(INVITATION)).toBe(edited);
});

test("the retire step deletes a file rendered with an older custom Arabic noun, by recognising it from content", async () => {
  const ctx = await createCtx({
    cwd: project.dir,
    scope: "@demo",
    appName: "demo",
    preset: "full",
    log: createLogger({ quiet: true }),
  });
  // The file on disk was last rendered with a custom noun; the manifest's
  // recorded answers (what retireInvitationEmail is called with) have since
  // moved on, so only invitationEmailCandidates's regex extraction from the
  // file's own content can recognise it as still unedited.
  const onDisk = {
    locale: "ar",
    noun: "organization",
    nounAr: "شركة",
    nameMaxLength: 100,
    darkMode: true,
  } as const;
  const recorded = {
    locale: "ar",
    noun: "organization",
    nounAr: "مؤسسة",
    nameMaxLength: 100,
    darkMode: true,
  } as const;
  await ctx.write(INVITATION, invitationEmailSource(onDisk));
  await ctx.write(ORGANIZATION, "export {};\n");
  await retireInvitationEmail(ctx, recorded);
  expect(existsSync(join(project.dir, INVITATION))).toBe(false);
});
