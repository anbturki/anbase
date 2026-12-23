import { redactIfUrl } from "./redact-url";

const RULE_WIDTH = 64;
const COLUMN_GAP = 2;

export type BannerEntry = {
  label: string;
  /**
   * `undefined` renders no row at all, never a labelled blank - so an
   * optional row costs one entry, not a ternary around the entries array.
   */
  value: string | undefined;
};

/**
 * Renders the block; the caller decides which entries to pass - ports,
 * service names and URLs are the caller's vocabulary, not this function's -
 * but never whether a row is redacted or an absent value renders: both are
 * built in, not left to each call site to remember.
 */
export function renderBanner(
  title: string,
  entries: readonly BannerEntry[],
): string {
  const rows = entries
    .filter(
      (entry): entry is { label: string; value: string } =>
        entry.value !== undefined,
    )
    .map((entry) => ({ label: entry.label, value: redactIfUrl(entry.value) }));

  const labelWidth =
    Math.max(0, ...rows.map((row) => row.label.length)) + COLUMN_GAP;
  const rule = "-".repeat(RULE_WIDTH);
  const lines = rows.map(
    (row) => `  ${row.label.padEnd(labelWidth)}${row.value}`,
  );

  return ["", `  ${title}`, rule, ...lines, ""].join("\n");
}

/**
 * The thin writer half - `renderBanner` stays pure and assertable;
 * `write` defaults to `console.log` but is injectable so a caller (or this
 * package's own tests) never needs a real stdout to prove the block was
 * produced correctly.
 */
export function printBanner(
  title: string,
  entries: readonly BannerEntry[],
  write: (output: string) => void = console.log,
): void {
  write(renderBanner(title, entries));
}
