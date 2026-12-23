import { describe, expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { createSecretCipher } from "@anbase/crypto";
import { createKeysetCursorCodec } from "../src/index";

const TEST_KEY = randomBytes(32).toString("base64");
const codec = createKeysetCursorCodec(TEST_KEY);

/**
 * `codec.encode` only accepts an already-valid `KeysetCursor`, so exercising
 * `decode`'s payload-shape validation (missing/empty/wrong-typed fields)
 * needs a cursor that's validly *encrypted* but invalidly *shaped* -
 * encrypting arbitrary JSON directly under the same key, bypassing `encode`.
 */
function encryptPayload(json: string): string {
  return createSecretCipher(TEST_KEY).encrypt(json);
}

describe("keyset cursor codec", () => {
  test("round-trips a numeric sort value", () => {
    const encoded = codec.encode({ sortValue: 42, id: "row-1" });
    expect(codec.decode(encoded, Number)).toEqual({
      sortValue: 42,
      id: "row-1",
    });
  });

  test("round-trips a string sort value carrying the ISO shape", () => {
    const encoded = codec.encode({
      sortValue: "2026-01-01T00:00:00.000Z",
      id: "row-2",
    });
    expect(codec.decode(encoded, (raw: string) => raw)).toEqual({
      sortValue: "2026-01-01T00:00:00.000Z",
      id: "row-2",
    });
  });

  test("a tampered cursor decodes to null instead of throwing", () => {
    expect(codec.decode("not-a-cursor!!", Number)).toBeNull();
  });

  test("a cursor encoded under a different key decodes to null", () => {
    const otherCodec = createKeysetCursorCodec(
      randomBytes(32).toString("base64"),
    );
    const encoded = otherCodec.encode({ sortValue: 42, id: "row-1" });
    expect(codec.decode(encoded, Number)).toBeNull();
  });

  test("a legacy (pre-encryption) base64url JSON cursor decodes to null", () => {
    const legacy = Buffer.from('{"s":42,"i":"row-1"}', "utf8").toString(
      "base64url",
    );
    expect(codec.decode(legacy, Number)).toBeNull();
  });

  test("a parseSortValue that throws still yields null", () => {
    const encoded = codec.encode({ sortValue: "abc", id: "row-1" });
    expect(
      codec.decode<number>(encoded, () => {
        throw new Error("bad sort value");
      }),
    ).toBeNull();
  });

  test("a sort value that parses to NaN decodes to null", () => {
    const encoded = codec.encode({ sortValue: "abc", id: "row-1" });
    expect(codec.decode(encoded, Number)).toBeNull();
  });
});

describe("keyset cursor codec rejects a validly-encrypted but malformed payload", () => {
  test.each([
    ["an array", "[1,2]"],
    ["a bare null", "null"],
    ["a bare string", '"just-a-string"'],
    ["a bare number", "7"],
    ["a missing id", '{"s":1}'],
    ["a missing sort value", '{"i":"row-1"}'],
    ["a non-string id", '{"s":1,"i":5}'],
    ["an empty id", '{"s":1,"i":""}'],
    ["an empty string sort value", '{"s":"","i":"row-1"}'],
    ["an object sort value", '{"s":{"nested":true},"i":"row-1"}'],
  ])("%s payload decodes to null", (_label, json) => {
    expect(codec.decode(encryptPayload(json), Number)).toBeNull();
  });
});

const identity = (raw: string): string => raw;

describe("keyset cursor codec round-trips any sort value", () => {
  // `|` is legal in an email local part (RFC 5322 section 3.2.3 `atext`), and a
  // social-login callback takes the address straight from the provider.
  test.each([
    ["a|b@example.com", "usr_abc123"],
    ["x|y|z@example.com", "usr_def456"],
    ["normal@example.com", "usr_abc123"],
    ["trailing|", "usr_1"],
    ["|leading", "usr_2"],
    ["line\nbreak", "usr_3"],
    ["ünïcøde ✓", "usr_4"],
    ['quote"and\\backslash', "usr_5"],
  ])("round-trips sortValue=%p", (sortValue, id) => {
    const decoded = codec.decode(codec.encode({ sortValue, id }), identity);
    expect(decoded).toEqual({ sortValue, id });
  });

  test("round-trips an id containing the old delimiter", () => {
    const cursor = { sortValue: "2026-01-01T00:00:00.000Z", id: "a|b" };
    expect(codec.decode(codec.encode(cursor), identity)).toEqual(cursor);
  });
});
