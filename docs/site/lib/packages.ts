import { readFileSync } from "node:fs";
import { join } from "node:path";
import { startCommand } from "./shared";
import { source } from "./source";

const SCOPE = "@anbase/";

/** One plain line per package, shown on the landing page and above its docs. */
const TEXT: Record<string, string> = {
  ui: "Design tokens, class merging and layout helpers for Tailwind v4",
  hooks: "Browser hooks that are safe during server rendering",
  primitives: "Unstyled, accessible parts on Radix UI",
  components: "Styled components driven by tokens",
  forms: "Typed forms from a Zod schema",
  table: "Data tables with paging, selection and row actions",
  "block-editor": "A block editor with a slash menu and Markdown in and out",
  query: "Typed query and mutation hooks on TanStack Query",
  next: "Next.js config presets and server component helpers",
  "auth-ui": "Sign-in hooks that work with any auth library",
  elysia: "Elysia plugins for Bun, Docker, Workers and Next.js",
  "rate-limit":
    "A rate limiter with memory, Postgres and Durable Object stores",
  "version-gate": "Refuse clients older than the version you support",
  mcp: "Build an MCP server with checked, annotated tools",
  cli: "Creates a project and adds modules to it",
  scaffold: "The module runner behind the CLI",
  errors: "Typed errors with a status code and one response shape",
  logger: "JSON logs with redaction and request ids",
  env: "Check environment variables once, at start",
  config: "Shared TypeScript and Biome settings",
  extend: "Typed hooks, overrides and plugins",
  analytics: "Product analytics behind one interface",
  "reverse-proxy": "Forward requests with correct headers and streaming",
  slug: "Turn a name into a DNS-safe slug",
  "tool-provider": "One interface for third-party tool catalogs",
  banner: "A readable start message with passwords hidden",
  auth: "Session guards, API keys and bearer tokens",
  crypto: "Encrypt secrets, hash keys and sign payloads",
  "sent-links": "Safe public links for email and SMS",
  egress: "Block requests to private addresses",
  db: "Drizzle helpers, paging and a Postgres client",
  audit: "An append-only record of who did what",
  resource: "List, read and write routes from one table",
  storage: "Files on S3, R2 or a local folder",
  cache: "A cache with memory and Redis stores",
  durable: "Jobs whose steps survive a restart",
  supervision: "Restart workers with backoff and stop them cleanly",
  email: "Send email, with retries that never send twice",
};

/** Pages set up with the CLI rather than by installing a package. */
export const SETUP_COMMANDS: Record<string, string> = {
  setup: startCommand,
  cli: startCommand,
  terraform: "bunx @anbase/cli add terraform",
  "github-actions": "bunx @anbase/cli add github-actions",
  openapi: "bunx @anbase/cli add openapi",
  "dev-mcp": "bunx @anbase/cli add dev-mcp",
};

const GUIDE_TEXT: Record<string, { name: string; text: string }> = {
  setup: {
    name: "Setup",
    text: "Install packages, wire a project and keep it up to date",
  },
  terraform: {
    name: "terraform",
    text: "A Terraform tree for Cloudflare and Neon",
  },
  "github-actions": {
    name: "github-actions",
    text: "Workflows for checks, plans and deploys",
  },
  openapi: { name: "openapi", text: "An OpenAPI document from your routes" },
  "dev-mcp": {
    name: "dev-mcp",
    text: "An MCP server for the project you are working on",
  },
};

type Manifest = {
  version: string;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

export type Entry = {
  id: string;
  name: string;
  text: string;
  href: string;
  area: string;
};
export type Package = Entry & {
  version: string;
  uses: string[];
  installs: string[];
};
export type Area = { id: string; name: string; entries: Entry[] };

function siblings(ranges: Record<string, string> = {}): string[] {
  return Object.keys(ranges)
    .filter((name) => name.startsWith(SCOPE))
    .map((name) => name.slice(SCOPE.length));
}

function readManifest(id: string): Manifest {
  const path = join(process.cwd(), "../../packages", id, "package.json");
  return JSON.parse(readFileSync(path, "utf8"));
}

function toPackage(id: string, area: string, href: string): Package {
  const text = TEXT[id];
  if (text === undefined) {
    throw new Error(`lib/packages.ts has no line for @anbase/${id}`);
  }
  const manifest = readManifest(id);
  const peers = siblings(manifest.peerDependencies);
  return {
    id,
    name: id,
    text,
    href,
    area,
    version: manifest.version,
    uses: [...new Set([...siblings(manifest.dependencies), ...peers])].sort(),
    installs: [id, ...peers].map((name) => `${SCOPE}${name}`),
  };
}

export const PACKAGES: Package[] = [];
export const AREAS: Area[] = [];

for (const node of source.getPageTree().children) {
  if (node.type !== "folder") continue;
  const entries: Entry[] = [];
  let areaId = "";
  for (const child of node.children) {
    if (child.type !== "page") continue;
    const [, , area = "", id = ""] = child.url.split("/");
    areaId = area;
    const guide = GUIDE_TEXT[id];
    if (guide) {
      entries.push({ id, area, href: child.url, ...guide });
      continue;
    }
    const pkg = toPackage(id, area, child.url);
    PACKAGES.push(pkg);
    entries.push(pkg);
  }
  const name = String(node.name).replace(/ \(.*\)$/, "");
  AREAS.push({ id: areaId, name, entries });
}

export const findPackage = (id: string) => PACKAGES.find((p) => p.id === id);
export const ENTRIES = AREAS.flatMap((area) => area.entries);
