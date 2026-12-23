import { describe, expect, test } from "bun:test";
import { isValidScope, mentionsScope, rescope } from "../src/scope";

describe("isValidScope", () => {
  test.each(["@globex", "@a", "@my-app", "@a.b_c~d", "@0x"])(
    "accepts %s",
    (s) => {
      expect(isValidScope(s)).toBe(true);
    },
  );
  test.each([
    "globex",
    "@",
    "@Globex",
    "@per sli",
    "@globex/",
    "@.x",
    "@_x",
    "",
  ])("rejects %p", (s) => {
    expect(isValidScope(s)).toBe(false);
  });
});

describe("rescope", () => {
  test("rewrites every scope token in package names and imports", () => {
    const text = [
      'import { db } from "@initech/db";',
      '"name": "@initech/backend",',
      '"@initech/shared": "workspace:*"',
    ].join("\n");
    expect(rescope(text, "@initech", "@globex")).toBe(
      [
        'import { db } from "@globex/db";',
        '"name": "@globex/backend",',
        '"@globex/shared": "workspace:*"',
      ].join("\n"),
    );
  });

  test("leaves the bare scope, longer scopes and embedded matches alone", () => {
    const text = [
      "@initech",
      "@initech-x/db",
      "@xinitech/db",
      "user@initech/db",
      "@a@initech/db",
    ].join("\n");
    expect(rescope(text, "@initech", "@globex")).toBe(text);
  });

  test("a short scope does not match inside another scope", () => {
    expect(rescope("@t/db @at/db @types/node", "@t", "@n")).toBe(
      "@n/db @at/db @types/node",
    );
  });

  test("regex characters in a scope are literal", () => {
    expect(rescope("@a.b/x @axb/x", "@a.b", "@c")).toBe("@c/x @axb/x");
  });

  test("the same scope is the identity", () => {
    expect(rescope("@t/db", "@t", "@t")).toBe("@t/db");
  });
});

describe("mentionsScope", () => {
  test("finds a token and ignores lookalikes", () => {
    expect(mentionsScope('"@initech/db"', "@initech")).toBe(true);
    expect(mentionsScope('"@initech-x/db" @initech', "@initech")).toBe(false);
  });
});
