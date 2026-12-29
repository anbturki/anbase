import { liveSite, startCommand } from "./shared";
import type { Snippet } from "./snippets";

export const AGENT_SNIPPETS: Snippet[] = [
  {
    file: "Claude Code",
    lang: "bash",
    steps: [
      {
        title: "Add the marketplace",
        code: "claude plugin marketplace add anbturki/anbase",
      },
      {
        title: "Install the plugin",
        code: "claude plugin install anbase-kit@anbase",
      },
    ],
  },
  {
    file: "MCP",
    lang: "json",
    steps: [
      {
        title: "Read the docs, with nothing to install",
        code: `{
  "mcpServers": {
    "anbase-docs": { "type": "http", "url": "${liveSite}/mcp" }
  }
}`,
      },
      {
        title: "Add modules too, in a project that has anbase",
        code: `{
  "mcpServers": {
    "anbase": { "command": "bunx", "args": ["anbase", "mcp"] }
  }
}`,
      },
    ],
  },
  {
    file: "Text",
    lang: "bash",
    steps: [
      { title: "List every page", code: `curl ${liveSite}/llms.txt` },
      {
        title: "Read any page: add .md to its address",
        code: `curl ${liveSite}/docs/data/cache.md`,
      },
    ],
  },
];

const CHANGES = ["create", "update"] as const;
type Change = (typeof CHANGES)[number];
export type Plan = {
  module: string;
  files: { path: string; change: Change }[];
  installs: string[];
};

/** What `anbase add <module> --dry-run --json` answers in a project made with `--preset api`. */
export const PLANS: Plan[] = [
  {
    module: "cache",
    files: [
      { path: "apps/backend/src/lib/cache.ts", change: "create" },
      { path: ".env.example", change: "update" },
      { path: "compose.yaml", change: "update" },
    ],
    installs: ["@anbase/cache", "@anbase/env", "zod"],
  },
  {
    module: "rate-limit",
    files: [{ path: "apps/backend/src/lib/rate-limit.ts", change: "create" }],
    installs: ["@anbase/rate-limit", "@anbase/elysia"],
  },
];

export const START_PROMPT = `Set up a new project with anbase, a full-stack TypeScript framework for coding agents.
1. Read ${liveSite}/llms.txt.
2. Ask me what I want to build.
3. Pick a preset and run: ${startCommand}`;

const encoded = encodeURIComponent(START_PROMPT);

/** Links that open an agent with the prompt filled in. None of them sends it. */
export const AGENT_LINKS = [
  // https://support.claude.com/en/articles/14729294-open-claude-desktop-with-a-link
  { id: "claude", name: "Claude Code", href: `claude://code/new?q=${encoded}` },
  // https://developers.openai.com/codex/app/commands
  { id: "codex", name: "Codex", href: `codex://new?prompt=${encoded}` },
  // https://cursor.com/docs/reference/deeplinks
  {
    id: "cursor",
    name: "Cursor",
    href: `cursor://anysphere.cursor-deeplink/prompt?text=${encoded}`,
  },
] as const;
export type AgentLinkId = (typeof AGENT_LINKS)[number]["id"];
