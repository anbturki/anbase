import { describe, expect, test } from "bun:test";
import {
  mergeNamedList,
  withoutNamedEntry,
} from "../src/modules/workers/named-lists";
import { bindingPlacement } from "../src/modules/workers/released-binding";

const ODD = { name: 42, destination_address: "ops@example.com" };
const NAMELESS = { destination_address: "ops@example.com" };

describe("named binding lists", () => {
  test("an entry whose name is not a string is kept where it is, never replaced", () => {
    const merged = mergeNamedList(
      [ODD, { name: "EMAIL" }, NAMELESS],
      [{ name: "EMAIL", remote: true }, { name: "MAILER" }],
      "name",
    );
    expect(merged).toEqual([
      ODD,
      { name: "EMAIL", remote: true },
      NAMELESS,
      { name: "MAILER" },
    ]);
  });

  test("removing a name leaves entries without a string name, at the top level and in env blocks", () => {
    const config = {
      send_email: [ODD, { name: "EMAIL" }],
      env: { dev: { send_email: [{ name: "EMAIL" }, NAMELESS] } },
    };

    expect(withoutNamedEntry(config, "send_email", "EMAIL")).toEqual({
      send_email: [ODD],
      env: { dev: { send_email: [NAMELESS] } },
    });
  });
});

describe("binding placement", () => {
  const KEYS = {
    binding: "r2Binding",
    defaultBinding: "BUCKET",
    values: "r2Buckets",
  };

  test("reads a hand-edited recorded answer leniently, so removal is never blocked", () => {
    expect(
      bindingPlacement({ r2Binding: 7, r2Buckets: "Not Valid!" }, KEYS),
    ).toEqual({
      name: "BUCKET",
      topLevel: true,
    });
  });

  test("an environment-only answer leaves the top level out, and none places nothing", () => {
    expect(bindingPlacement({ r2Buckets: "dev:a,prd:b" }, KEYS)).toEqual({
      name: "BUCKET",
      topLevel: false,
    });
    expect(bindingPlacement({ r2Buckets: "" }, KEYS)).toBeUndefined();
    expect(bindingPlacement({ r2Buckets: null }, KEYS)).toBeUndefined();
  });

  test("without values keys, a named binding is placed everywhere and an empty one nowhere", () => {
    const named = { binding: "sendEmailBinding", defaultBinding: "" };
    expect(bindingPlacement({ sendEmailBinding: "EMAIL" }, named)).toEqual({
      name: "EMAIL",
      topLevel: true,
    });
    expect(bindingPlacement({ sendEmailBinding: "" }, named)).toBeUndefined();
    expect(bindingPlacement({ sendEmailBinding: 7 }, named)).toBeUndefined();
  });
});
