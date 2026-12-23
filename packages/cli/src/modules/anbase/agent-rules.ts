import { escapeRegExp } from "../../regexp";

/**
 * The AGENTS.md block anbase keeps current, shaped like Next.js's
 * `<!-- BEGIN:nextjs-agent-rules -->` block: only the text between the
 * markers is anbase's, everything around it is the project's.
 */
export const AGENT_RULES_MARKERS = {
  begin: "<!-- BEGIN:anbase-agent-rules -->",
  end: "<!-- END:anbase-agent-rules -->",
} as const;

export const AGENTS_FILE = "AGENTS.md";
export const CLAUDE_FILE = "CLAUDE.md";

/** The import Claude Code expands in CLAUDE.md (code.claude.com/docs/en/memory, "Import additional files"). */
export const AGENTS_IMPORT = `@${AGENTS_FILE}`;

const IMPORT_LINE = new RegExp(
  `^@(?:\\./)?${escapeRegExp(AGENTS_FILE)}[ \\t]*$`,
  "m",
);

export const LEGACY_HEADING = "## anbase";

/** The CLAUDE.md section anbase 0.1.0 wrote; agents-md replaces it with the AGENTS.md block. */
export const LEGACY_CLAUDE_SECTION = `${LEGACY_HEADING}

This project consumes \`@anbase/*\` framework packages. Before hand-rolling logging,
error handling, auth, caching, rate limiting, MCP scaffolding, durable
jobs, object storage, transactional email, worker supervision, or any
frontend UI/forms/tables/data-fetching concern, load the \`anbase\` skill
and check the package index first.

anbase packages must stay product-agnostic - never push this project's
own vocabulary into one. A genuinely cross-project need that anbase
doesn't have yet is a change to propose in the anbase repo itself (see
the \`anbase\` skill), not a workaround built here.
`;

interface BlockSpan {
  readonly start: number;
  readonly end: number;
}

function blockSpan(text: string): BlockSpan | undefined {
  const start = text.indexOf(AGENT_RULES_MARKERS.begin);
  if (start < 0) return undefined;
  const close = text.indexOf(AGENT_RULES_MARKERS.end, start);
  if (close < 0) return undefined;
  return { start, end: close + AGENT_RULES_MARKERS.end.length };
}

export function wrapBlock(body: string): string {
  const { begin, end } = AGENT_RULES_MARKERS;
  return `${begin}\n\n${body.trim()}\n\n${end}`;
}

/** Whether `text` has a begin marker with no end marker after it: anbase leaves such a file alone. */
export function hasBrokenBlock(text: string): boolean {
  return (
    text.includes(AGENT_RULES_MARKERS.begin) && blockSpan(text) === undefined
  );
}

/** `current` with the block replaced, or appended after the project's own text; a new file is the block alone. */
export function upsertBlock(current: string | null, block: string): string {
  if (current === null || current.trim() === "") return `${block}\n`;
  const span = blockSpan(current);
  if (span === undefined) return `${current.trimEnd()}\n\n${block}\n`;
  return `${current.slice(0, span.start)}${block}${current.slice(span.end)}`;
}

/** `current` without the block; null when nothing of the project's own is left (Next.js deletes such a file too). */
export function removeBlock(current: string): string | null {
  const span = blockSpan(current);
  if (span === undefined) return current;
  const before = current.slice(0, span.start).trimEnd();
  const after = current.slice(span.end).trim();
  const rest = [before, after].filter((part) => part !== "").join("\n\n");
  return rest === "" ? null : `${rest}\n`;
}

export function hasAgentsImport(text: string): boolean {
  return IMPORT_LINE.test(text);
}

/** CLAUDE.md with the import first, so Claude reads AGENTS.md before the file's own instructions. */
export function withAgentsImport(current: string | null): string {
  if (current === null || current.trim() === "") return `${AGENTS_IMPORT}\n`;
  if (hasAgentsImport(current)) return current;
  return `${AGENTS_IMPORT}\n\n${current}`;
}

/** CLAUDE.md without the import; null when the import was all it held. */
export function withoutAgentsImport(current: string): string | null {
  if (!hasAgentsImport(current)) return current;
  const rest = current.replace(IMPORT_LINE, "").trim();
  return rest === "" ? null : `${rest}\n`;
}

/** CLAUDE.md without the section anbase 0.1.0 wrote, while it is still exactly as written. */
export function withoutLegacySection(current: string): string {
  if (!current.includes(LEGACY_CLAUDE_SECTION)) return current;
  const rest = current
    .replace(LEGACY_CLAUDE_SECTION, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return rest === "" ? "" : `${rest}\n`;
}

/** CLAUDE.md with the 0.1.0 section appended, the way anbase 0.1.0 wrote it. */
export function withLegacySection(current: string | null): string {
  if (current === null) return LEGACY_CLAUDE_SECTION;
  if (current.includes(LEGACY_HEADING)) return current;
  const separator = current.endsWith("\n") ? "\n" : "\n\n";
  return `${current}${separator}${LEGACY_CLAUDE_SECTION}`;
}
