import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  SIDEBAR_COLLAPSIBLE,
  SIDEBAR_COLLAPSIBLE_MODES,
  SIDEBAR_COOKIE_MAX_AGE_SECONDS,
  SIDEBAR_COOKIE_NAME,
  SIDEBAR_RAIL_LABEL,
  SIDEBAR_RAIL_LABELS,
  SIDEBAR_STATE,
  SIDEBAR_STATES,
  SIDEBAR_VARIANT,
  SIDEBAR_VARIANTS,
} from "../src/sidebar-constants";

describe("sidebar constants", () => {
  test("values match the documented cookie contract", () => {
    expect(SIDEBAR_COOKIE_NAME).toBe("anbase-sidebar-state");
    expect(SIDEBAR_COOKIE_MAX_AGE_SECONDS).toBe(60 * 60 * 24 * 7);
    expect(SIDEBAR_COLLAPSIBLE_MODES).toEqual(["offcanvas", "icon", "none"]);
    expect(SIDEBAR_VARIANTS).toEqual(["sidebar", "inset"]);
    expect(SIDEBAR_STATES).toEqual(["expanded", "collapsed"]);
    expect(SIDEBAR_RAIL_LABELS).toEqual(["hidden", "below"]);
  });

  test("each keyed object maps its as-const set onto itself", () => {
    expect(Object.values(SIDEBAR_COLLAPSIBLE)).toEqual([
      ...SIDEBAR_COLLAPSIBLE_MODES,
    ]);
    expect(Object.values(SIDEBAR_VARIANT)).toEqual([...SIDEBAR_VARIANTS]);
    expect(Object.values(SIDEBAR_STATE)).toEqual([...SIDEBAR_STATES]);
    expect(Object.values(SIDEBAR_RAIL_LABEL)).toEqual([...SIDEBAR_RAIL_LABELS]);
  });

  test("carries no client directive, so a server import resolves to a real value rather than an RSC client reference", () => {
    const source = readFileSync(
      new URL("../src/sidebar-constants.ts", import.meta.url),
      "utf8",
    );
    expect(source.startsWith('"use client"')).toBe(false);
  });
});
