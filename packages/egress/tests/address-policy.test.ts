import { describe, expect, test } from "bun:test";
import { isAllowedByPolicy } from "../src/address-policy";
import { ADDRESS_CLASSES } from "../src/classify-address";

describe("isAllowedByPolicy: public_only", () => {
  test("allows a public address", () => {
    expect(isAllowedByPolicy("public", "public_only")).toBe(true);
  });

  test("blocks every non-public class", () => {
    for (const addressClass of ADDRESS_CLASSES) {
      if (addressClass === "public") continue;
      expect(isAllowedByPolicy(addressClass, "public_only")).toBe(false);
    }
  });
});

describe("isAllowedByPolicy: any", () => {
  test("allows every class", () => {
    for (const addressClass of ADDRESS_CLASSES) {
      expect(isAllowedByPolicy(addressClass, "any")).toBe(true);
    }
  });
});
