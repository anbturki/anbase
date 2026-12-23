import { describe, expect, test } from "bun:test";
import type { NavGroup } from "../src/nav-model";
import { isActiveHref, resolveActiveHref } from "../src/resolve-active-href";

const GROUPS: NavGroup[] = [
  {
    id: "main",
    items: [
      { href: "/projects", label: "Projects" },
      { href: "/projects/settings", label: "Settings" },
    ],
  },
];

describe("resolveActiveHref", () => {
  test("returns null when no activeHref is given", () => {
    expect(resolveActiveHref(GROUPS)).toBeNull();
  });

  test("matches an exact href", () => {
    expect(resolveActiveHref(GROUPS, "/projects")).toBe("/projects");
  });

  test("longest match wins over a shorter prefix", () => {
    expect(resolveActiveHref(GROUPS, "/projects/settings")).toBe(
      "/projects/settings",
    );
  });

  test("a nested path under an item still matches that item", () => {
    expect(resolveActiveHref(GROUPS, "/projects/settings/billing")).toBe(
      "/projects/settings",
    );
  });

  test("no item matches an unrelated path", () => {
    expect(resolveActiveHref(GROUPS, "/other")).toBeNull();
  });

  test("a query string on an item's href does not break the match", () => {
    const groups: NavGroup[] = [
      {
        id: "main",
        items: [{ href: "/projects?tab=active", label: "Projects" }],
      },
    ];
    expect(resolveActiveHref(groups, "/projects")).toBe("/projects");
  });
});

describe("isActiveHref", () => {
  test("agrees with resolveActiveHref's output", () => {
    const resolved = resolveActiveHref(GROUPS, "/projects/settings");
    expect(isActiveHref("/projects/settings", resolved)).toBe(true);
    expect(isActiveHref("/projects", resolved)).toBe(false);
  });

  test("is false for every href when resolved is null", () => {
    expect(isActiveHref("/projects", null)).toBe(false);
  });
});
