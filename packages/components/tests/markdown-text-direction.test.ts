import { describe, expect, test } from "bun:test";
import { detectTextDirection } from "streamdown";
import { detectMarkdownDirection } from "../src/markdown/text-direction";

const ARABIC = "مرحبا";
const HEBREW = "שלום";
const SAMPLES = [
  "",
  "hello",
  ARABIC,
  `hello ${ARABIC}`,
  `${ARABIC} hi there friend`,
  `ab ${HEBREW.slice(0, 2)}`,
  `${HEBREW.slice(0, 2)} ab`,
  "123 456",
  `# ${ARABIC}\n\nhello`,
  `\`\`\`\nlong english code here\n\`\`\`\n${ARABIC}`,
  `~~~\nenglish\n~~~ ${ARABIC}`,
  `\`english code\` ${ARABIC}`,
  `[${ARABIC}](https://example.com/english-path)`,
  `[a]]( [${ARABIC}](x) [b](`,
  `[[[${ARABIC}](english)`,
  `[x](y) [${ARABIC}] (english) [z](`,
  `> - 1. **${ARABIC}** _hi_`,
  "😀 emoji only",
];
const FUZZ_ALPHABET = [
  "[",
  "]",
  "(",
  ")",
  "`",
  "~",
  "#",
  "*",
  "_",
  ">",
  "-",
  "1",
  ".",
  " ",
  "\n",
  "a",
  "b",
  "ب",
  "ש",
];
const FUZZ_CASES = 3000;
const FUZZ_MAX_LENGTH = 40;
const HOSTILE_LENGTH = 1_000_000;
const HOSTILE_BUDGET_MS = 2000;

// Deterministic, so a failure reproduces.
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
}

function fuzzText(random: () => number): string {
  const length = Math.floor(random() * FUZZ_MAX_LENGTH);
  let text = "";
  for (let i = 0; i < length; i += 1) {
    text += FUZZ_ALPHABET[Math.floor(random() * FUZZ_ALPHABET.length)];
  }
  return text;
}

describe("detectMarkdownDirection", () => {
  test("agrees with streamdown's per-block detection on known shapes", () => {
    for (const sample of SAMPLES) {
      expect([sample, detectMarkdownDirection(sample)]).toEqual([
        sample,
        detectTextDirection(sample),
      ]);
    }
  });

  test("agrees with streamdown's per-block detection on fuzzed markdown", () => {
    const random = seededRandom(316);
    for (let i = 0; i < FUZZ_CASES; i += 1) {
      const text = fuzzText(random);
      expect([text, detectMarkdownDirection(text)]).toEqual([
        text,
        detectTextDirection(text),
      ]);
    }
  });

  test("stays linear on unmatched brackets, fences and markers", () => {
    const hostile = [
      "[".repeat(HOSTILE_LENGTH),
      "[a](".repeat(HOSTILE_LENGTH / 4),
      "[a]".repeat(HOSTILE_LENGTH / 3),
      `\`\`\`${"`a".repeat(HOSTILE_LENGTH / 2)}`,
      "```\n~~".repeat(HOSTILE_LENGTH / 6),
      "\n#".repeat(HOSTILE_LENGTH / 2),
      "\n> 1.".repeat(HOSTILE_LENGTH / 5),
    ];
    for (const text of hostile) {
      const started = performance.now();
      expect(detectMarkdownDirection(text)).toBe("ltr");
      expect(performance.now() - started).toBeLessThan(HOSTILE_BUDGET_MS);
    }
  });
});
