import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { DocPageKind } from "@anbase/docs-mcp/doc-page-kind";
import { splitFrontMatter } from "@anbase/docs-mcp/front-matter";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const CONTENT_DIR = join(SCRIPT_DIR, "..", "content", "docs");

// Read from this repo, never from the Claude Code plugin loader's own copy
// under `~/.claude/plugins/`, which is stale until the plugin is updated.
// `~/.claude/skills` is a fallback for a skill that is not plugin-distributed.
const ANBASE_KIT_SKILLS_DIR =
  process.env.ANBASE_KIT_SKILLS_DIR ??
  join(SCRIPT_DIR, "..", "..", "..", "plugins", "anbase-kit", "skills");
const FLAT_SKILLS_DIR = join(homedir(), ".claude", "skills");
const SKILL_SEARCH_DIRS = [ANBASE_KIT_SKILLS_DIR, FLAT_SKILLS_DIR];

function resolveSkillDir(skillName: string): string {
  const found = SKILL_SEARCH_DIRS.find((dir) =>
    existsSync(join(dir, skillName, "SKILL.md")),
  );
  if (found !== undefined) return found;

  const tried = SKILL_SEARCH_DIRS.map((dir) =>
    join(dir, skillName, "SKILL.md"),
  );
  throw new Error(
    `Could not find SKILL.md for "${skillName}". Tried:\n${tried
      .map((path) => `  - ${path}`)
      .join("\n")}\nSet ANBASE_KIT_SKILLS_DIR if the skills live elsewhere.`,
  );
}

const AREAS = [
  {
    folder: "foundation",
    title: "Foundation",
    packages: [
      "config",
      "logger",
      "errors",
      "env",
      "slug",
      "extend",
      "banner",
      "analytics",
      "reverse-proxy",
      "tool-provider",
    ],
    kind: "package",
  },
  {
    folder: "http-service",
    title: "HTTP service (Elysia/Bun)",
    packages: ["elysia", "rate-limit", "version-gate", "mcp"],
    kind: "package",
  },
  {
    folder: "data",
    title: "Data",
    packages: ["db", "audit", "resource", "cache", "storage"],
    kind: "package",
  },
  {
    folder: "security",
    title: "Security",
    packages: ["auth", "sent-links", "crypto", "egress"],
    kind: "package",
  },
  {
    folder: "background-work",
    title: "Background work",
    packages: ["durable", "supervision", "email"],
    kind: "package",
  },
  {
    folder: "frontend",
    title: "Frontend",
    packages: [
      "ui",
      "next",
      "primitives",
      "hooks",
      "query",
      "components",
      "table",
      "block-editor",
      "forms",
      "auth-ui",
    ],
    kind: "package",
  },
  {
    folder: "tooling",
    title: "Tooling",
    packages: ["scaffold", "cli"],
    kind: "package",
  },
] as const satisfies readonly {
  folder: string;
  title: string;
  packages: readonly string[];
  kind: DocPageKind;
}[];

// Not packages: the anbase-setup skill (wiring a consumer project, the site's
// "how do I start" page) and the CLI modules documented as skills of their
// own (anbase-terraform, anbase-github-actions, anbase-openapi, anbase-dev-mcp), each rendered as its own nav
// area. The site is for
// consumers, so the repo-internal skills in .claude/skills are never rendered.
// Kept separate from AREAS so index.mdx's "N packages" count stays accurate
// without filtering it back out. `kind: "guide"` is how consumers like the docs
// MCP server (docs/mcp-server) tell this apart from a real @anbase/* package
// page without hardcoding the folder name "getting-started".
const GUIDES = [
  {
    folder: "getting-started",
    title: "Getting started",
    packages: ["setup"],
    kind: "guide",
  },
  {
    folder: "cli-modules",
    title: "CLI modules",
    packages: ["terraform", "github-actions", "openapi", "dev-mcp"],
    kind: "guide",
  },
] as const satisfies readonly {
  folder: string;
  title: string;
  packages: readonly string[];
  kind: DocPageKind;
}[];

const ALL_AREAS = [...GUIDES, ...AREAS];

const INDEX_SKILL_NAME = "anbase";

const ANBASE_SKILL_REFERENCE = "the `anbase` skill";
const ANBASE_DOCS_LINK = "[anbase docs](/docs)";

type Section = { heading: string; body: string };
type ParsedSkill = { title: string; intro: string; sections: Section[] };

function yamlSingleQuoted(value: string): string {
  return `'${value.replaceAll("'", "''")}'`;
}

function firstSentence(paragraph: string): string {
  const flat = paragraph.replace(/\s+/g, " ").trim();
  const match = flat.match(/^.*?\.["'’”]?(?=\s+[A-Z0-9`*_]|$)/);
  return match ? match[0] : flat;
}

function rewriteCrossReferences(text: string): string {
  return text.replaceAll(ANBASE_SKILL_REFERENCE, ANBASE_DOCS_LINK);
}

function parseSkillBody(body: string): ParsedSkill {
  const titleMatch = body.match(/^# (.+)$/m);
  if (!titleMatch || titleMatch.index === undefined) {
    throw new Error("skill body is missing an H1 title");
  }
  const title = titleMatch[1].trim();
  const afterTitle = body.slice(titleMatch.index + titleMatch[0].length);

  const headingMatches = [...afterTitle.matchAll(/^## (.+)$/gm)];
  const introEnd = headingMatches[0]?.index ?? afterTitle.length;
  const intro = afterTitle.slice(0, introEnd).trim();

  const sections: Section[] = headingMatches.map((current, index) => {
    const heading = current[1].trim();
    const bodyStart = (current.index ?? 0) + current[0].length;
    const bodyEnd = headingMatches[index + 1]?.index ?? afterTitle.length;
    return { heading, body: afterTitle.slice(bodyStart, bodyEnd).trim() };
  });

  return { title, intro, sections };
}

type GeneratedPage = { title: string; description: string; mdx: string };

async function readSkill(skillName: string): Promise<ParsedSkill> {
  const dir = resolveSkillDir(skillName);
  const raw = await readFile(join(dir, skillName, "SKILL.md"), "utf8");
  // Frontmatter is Claude-Code-specific and dropped per spec, so it is never
  // parsed: a "word: word" mid-sentence in a description cannot fail it.
  const { body } = splitFrontMatter(raw);
  return parseSkillBody(body);
}

async function generatePage(
  skillName: string,
  kind: DocPageKind,
): Promise<GeneratedPage> {
  const { title, intro, sections } = await readSkill(skillName);

  const rewrittenIntro = rewriteCrossReferences(intro);
  const rewrittenSections = sections.map((section) => ({
    heading: section.heading,
    body: rewriteCrossReferences(section.body),
  }));

  const description = firstSentence(rewrittenIntro);

  const frontmatter = [
    "---",
    `title: ${yamlSingleQuoted(title)}`,
    `description: ${yamlSingleQuoted(description)}`,
    `kind: ${kind}`,
    "---",
    "",
  ].join("\n");

  const sectionsText = rewrittenSections
    .map((section) => `## ${section.heading}\n\n${section.body}`)
    .join("\n\n");

  const mdx = `${frontmatter}\n${rewrittenIntro}\n\n${sectionsText}\n`;
  return { title, description, mdx };
}

function areaLinksTable(
  areas: readonly { folder: string; title: string }[],
  pagesByFolder: ReadonlyMap<
    string,
    readonly { slug: string; title: string }[]
  >,
): string {
  const rows = areas.map((area) => {
    const pages = pagesByFolder.get(area.folder) ?? [];
    const firstSlug = pages[0]?.slug ?? "";
    const areaLink = `[${area.title}](/docs/${area.folder}/${firstSlug})`;
    const pageLinks = pages
      .map((page) => `[${page.title}](/docs/${area.folder}/${page.slug})`)
      .join(", ");
    return `| ${areaLink} | ${pageLinks} |`;
  });

  return ["| Area | Contents |", "|---|---|", ...rows].join("\n");
}

async function generateIndexPage(
  packageCount: number,
  areas: readonly { folder: string; title: string }[],
  pagesByFolder: ReadonlyMap<
    string,
    readonly { slug: string; title: string }[]
  >,
): Promise<string> {
  const { title, intro } = await readSkill(INDEX_SKILL_NAME);
  const rewrittenIntro = rewriteCrossReferences(intro);

  const frontmatter = [
    "---",
    `title: ${yamlSingleQuoted(title)}`,
    `description: ${yamlSingleQuoted(`Reference index for the anbase framework's ${packageCount} packages`)}`,
    `kind: index`,
    "---",
    "",
  ].join("\n");

  const table = areaLinksTable(areas, pagesByFolder);

  return `${frontmatter}\n${rewrittenIntro}\n\n${table}\n`;
}

function writeMetaJson(dir: string, meta: Record<string, unknown>): void {
  writeFileSync(join(dir, "meta.json"), `${JSON.stringify(meta, null, 2)}\n`);
}

async function main(): Promise<void> {
  const staleTestPage = join(CONTENT_DIR, "test.mdx");
  if (existsSync(staleTestPage)) {
    rmSync(staleTestPage);
  }

  const pagesByFolder = new Map<string, { slug: string; title: string }[]>();

  for (const area of ALL_AREAS) {
    const areaDir = join(CONTENT_DIR, area.folder);
    mkdirSync(areaDir, { recursive: true });

    const areaPages: { slug: string; title: string }[] = [];
    for (const packageName of area.packages) {
      const { title, mdx } = await generatePage(
        `anbase-${packageName}`,
        area.kind,
      );
      writeFileSync(join(areaDir, `${packageName}.mdx`), mdx);
      areaPages.push({ slug: packageName, title });
    }
    pagesByFolder.set(area.folder, areaPages);

    writeMetaJson(areaDir, {
      title: area.title,
      pages: [...area.packages],
    });

    // Prune pages no longer declared for this area (e.g. after a skill
    // rename) - nothing else ever deletes them, and a stale page keeps
    // passing the drift check because it hashes identically on both sides.
    const expected = new Set([
      ...area.packages.map((packageName) => `${packageName}.mdx`),
      "meta.json",
    ]);
    for (const entry of readdirSync(areaDir)) {
      if (!expected.has(entry)) {
        rmSync(join(areaDir, entry), { recursive: true });
      }
    }
  }

  const packageCount = AREAS.flatMap((area) => area.packages).length;
  const indexMdx = await generateIndexPage(
    packageCount,
    ALL_AREAS,
    pagesByFolder,
  );
  writeFileSync(join(CONTENT_DIR, "index.mdx"), indexMdx);

  writeMetaJson(CONTENT_DIR, {
    pages: ALL_AREAS.map((area) => area.folder),
  });

  // Format immediately: the drift-check gate hashes this directory, so its
  // on-disk state must already match what `bun run format` would produce -
  // otherwise every generate/format cycle drifts against the other.
  spawnSync("bunx", ["biome", "check", "--write", CONTENT_DIR], {
    stdio: "inherit",
  });
}

await main();
