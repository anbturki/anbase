#!/usr/bin/env bun
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../../", import.meta.url));
const PRIVATE_TERMS_FILE = ".leak-terms";
const BINARY = /\.(?:png|jpe?g|gif|ico|webp|woff2?|ttf|otf|pdf|zip|tgz)$/i;

/** AWS's documented example key: https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_identifiers.html */
const DOCUMENTED_EXAMPLES = ["AKIAIOSFODNN7EXAMPLE"] as const;

/** Addresses anyone can already see on the docs site, though they hold a private term. The pre-push hook reads the same file. */
const PUBLIC_ADDRESSES = readFileSync(
  join(repoRoot, "tools/leaks/public-addresses.txt"),
  "utf8",
)
  .split("\n")
  .filter(Boolean);

const PATTERNS: readonly { readonly kind: string; readonly pattern: RegExp }[] =
  [
    {
      kind: "home path",
      pattern:
        /\/(?:Users|home)\/(?!me\/|you\/|user\/|runner\/|bun\/|node\/)[a-z][\w.-]+\//g,
    },
    {
      kind: "personal email",
      pattern: /[\w.+-]+@(?:gmail|outlook|hotmail|yahoo|icloud|proton)\.\w+/gi,
    },
    {
      kind: "private key",
      pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----\s*[A-Za-z0-9+/=]{40,}/g,
    },
    { kind: "AWS key", pattern: /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g },
    {
      kind: "GitHub token",
      pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_\w{50,})/g,
    },
    { kind: "npm token", pattern: /\bnpm_[A-Za-z0-9]{36}\b/g },
    { kind: "live API key", pattern: /\b[sr]k_live_[A-Za-z0-9]{16,}/g },
    { kind: "Slack token", pattern: /\bxox[abprs]-[A-Za-z0-9-]{20,}/g },
  ];

/** The main checkout's list, so a linked worktree is held to the same words. */
async function privateTerms(): Promise<string[]> {
  const gitDir =
    await Bun.$`git rev-parse --path-format=absolute --git-common-dir`
      .cwd(repoRoot)
      .text();
  const path = join(gitDir.trim(), "..", PRIVATE_TERMS_FILE);
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .map((line) => line.trim().toLowerCase())
    .filter(Boolean);
}

/** Blanks whole addresses only, so private.example.com is not excused by e.example.com. */
function withoutPublicAddresses(text: string): string {
  return PUBLIC_ADDRESSES.reduce((rest, address) => {
    const whole = new RegExp(
      `(?<![\\w.@-])${address.replaceAll(".", "\\.")}(?![\\w-])`,
      "g",
    );
    return rest.replace(whole, " ".repeat(address.length));
  }, text);
}

function findings(text: string, terms: readonly string[]): string[] {
  const secrets = PATTERNS.flatMap(({ kind, pattern }) =>
    [...text.matchAll(pattern)]
      .filter(([hit]) => !DOCUMENTED_EXAMPLES.some((known) => known === hit))
      .map(({ index }) => `${lineOf(text, index)}: ${kind}`),
  );
  const lower = withoutPublicAddresses(text.toLowerCase());
  const words = terms
    .filter((term) => lower.includes(term))
    .map((term) => `${lineOf(text, lower.indexOf(term))}: private term`);
  return [...secrets, ...words];
}

function lineOf(text: string, index: number): number {
  return text.slice(0, index).split("\n").length;
}

const listed = await Bun.$`git ls-files --cached --others --exclude-standard -z`
  .cwd(repoRoot)
  .text();
const files = listed
  .split("\0")
  .filter(
    (path) => path && !BINARY.test(path) && existsSync(join(repoRoot, path)),
  );
const terms = await privateTerms();
const hits = files.flatMap((path) => [
  ...findings(readFileSync(join(repoRoot, path), "utf8"), terms).map(
    (hit) => `${path}:${hit}`,
  ),
  ...terms
    .filter((term) => path.toLowerCase().includes(term))
    .map(() => `${path}: private term in the path`),
]);

for (const hit of hits) console.error(`  ${hit}`);
console.log(
  `leaks: ${files.length} files, ${terms.length} private terms, ${hits.length} hits`,
);
process.exit(hits.length ? 1 : 0);
