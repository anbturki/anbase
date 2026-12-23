import { describe, expect, test } from "bun:test";
import { createApiKeyFormat, DEFAULT_API_KEY_FORMAT } from "../src/index";

const ALPHABET =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

function base62(value: number, width: number): string {
  let rest = value;
  let out = "";
  for (let i = 0; i < width; i++) {
    out = ALPHABET[rest % 62] + out;
    rest = Math.floor(rest / 62);
  }
  return out;
}

describe("createApiKeyFormat", () => {
  const format = createApiKeyFormat({ prefix: "demo_" });

  test("generates prefix + entropy + a six-character CRC32 checksum", () => {
    const token = format.generate();
    expect(token).toHaveLength(5 + DEFAULT_API_KEY_FORMAT.entropyLength + 6);
    expect(format.length).toBe(token.length);
    expect(token.startsWith("demo_")).toBe(true);
    const entropy = token.slice(5, 5 + DEFAULT_API_KEY_FORMAT.entropyLength);
    expect(entropy).toMatch(/^[0-9A-Za-z]+$/);
    expect(token.slice(-6)).toBe(base62(Bun.hash.crc32(`demo_${entropy}`), 6));
    expect(format.isWellFormed(token)).toBe(true);
  });

  test("two keys differ", () => {
    expect(format.generate()).not.toBe(format.generate());
  });

  test("a typo, a truncation or another prefix is refused", () => {
    const token = format.generate();
    const swapped = token[10] === "a" ? "b" : "a";
    expect(
      format.isWellFormed(`${token.slice(0, 10)}${swapped}${token.slice(11)}`),
    ).toBe(false);
    expect(format.isWellFormed(token.slice(0, -1))).toBe(false);
    expect(format.isWellFormed(`${token}x`)).toBe(false);
    expect(format.isWellFormed(`other${token.slice(5)}`)).toBe(false);
    expect(format.isWellFormed(`${token.slice(0, 7)}!${token.slice(8)}`)).toBe(
      false,
    );
    expect(format.isWellFormed("")).toBe(false);
  });

  test("a key checksummed under another prefix is refused", () => {
    const other = createApiKeyFormat({ prefix: "acme_" }).generate();
    expect(format.isWellFormed(`demo_${other.slice(5)}`)).toBe(false);
  });

  test("entropyLength changes the length", () => {
    const short = createApiKeyFormat({ prefix: "k_", entropyLength: 22 });
    const token = short.generate();
    expect(token).toHaveLength(2 + 22 + 6);
    expect(short.isWellFormed(token)).toBe(true);
    expect(format.isWellFormed(token)).toBe(false);
  });

  test("rejects a bad prefix or entropy length", () => {
    expect(() => createApiKeyFormat({ prefix: "" })).toThrow("1 to 32");
    expect(() => createApiKeyFormat({ prefix: "has space_" })).toThrow(
      "1 to 32",
    );
    expect(() =>
      createApiKeyFormat({ prefix: "k_", entropyLength: 21 }),
    ).toThrow("from 22 to 128");
    expect(() =>
      createApiKeyFormat({ prefix: "k_", entropyLength: 1.5 }),
    ).toThrow("from 22 to 128");
  });
});
