export const AREA_IDS = [
  "frontend",
  "http",
  "tooling",
  "foundation",
  "security",
  "data",
  "background",
] as const;
export type AreaId = (typeof AREA_IDS)[number];
export type Pkg = {
  id: string;
  area: AreaId;
  text: string;
  version: string;
  uses: string[];
  href: string;
};
const folder: Record<AreaId, string> = {
  frontend: "frontend",
  http: "http-service",
  tooling: "tooling",
  foundation: "foundation",
  security: "security",
  data: "data",
  background: "background-work",
};
export const AREA_NAMES: Record<AreaId, string> = {
  frontend: "Frontend",
  http: "HTTP service",
  tooling: "Tooling",
  foundation: "Foundation",
  security: "Security",
  data: "Data",
  background: "Background work",
};
const p = (
  area: AreaId,
  id: string,
  version: string,
  text: string,
  uses = "",
): Pkg => ({
  id,
  area,
  version,
  text,
  uses: uses ? uses.split(",") : [],
  href: `/docs/${folder[area]}/${id}/`,
});
export const PACKAGES: Pkg[] = [
  p(
    "frontend",
    "ui",
    "0.13.1",
    "Design tokens, class merging and layout helpers for Tailwind v4",
  ),
  p(
    "frontend",
    "hooks",
    "0.4.0",
    "Browser hooks that are safe during server rendering",
  ),
  p(
    "frontend",
    "primitives",
    "0.2.3",
    "Unstyled, accessible parts on Radix UI",
    "ui",
  ),
  p(
    "frontend",
    "components",
    "0.23.1",
    "Styled components driven by tokens",
    "hooks,primitives,ui",
  ),
  p(
    "frontend",
    "forms",
    "0.5.2",
    "Typed forms from a Zod schema",
    "components,primitives,ui",
  ),
  p(
    "frontend",
    "table",
    "0.4.9",
    "Data tables with paging, selection and row actions",
    "components,ui",
  ),
  p(
    "frontend",
    "block-editor",
    "0.1.6",
    "A block editor with a slash menu and Markdown in and out",
    "components,ui",
  ),
  p(
    "frontend",
    "query",
    "0.4.0",
    "Typed query and mutation hooks on TanStack Query",
  ),
  p(
    "frontend",
    "next",
    "0.6.1",
    "Next.js config presets and server component helpers",
  ),
  p(
    "frontend",
    "auth-ui",
    "0.6.2",
    "Sign-in hooks that work with any auth library",
  ),
  p(
    "http",
    "elysia",
    "0.20.2",
    "Elysia plugins for Bun, Docker, Workers and Next.js",
    "analytics,errors,logger,rate-limit,version-gate",
  ),
  p(
    "http",
    "rate-limit",
    "0.5.0",
    "A rate limiter with memory, Postgres and Durable Object stores",
    "extend",
  ),
  p(
    "http",
    "version-gate",
    "0.1.4",
    "Refuse clients older than the version you support",
  ),
  p(
    "http",
    "mcp",
    "0.5.0",
    "Build an MCP server with checked, annotated tools",
    "errors,logger",
  ),
  p(
    "tooling",
    "cli",
    "0.47.0",
    "Creates a project and adds modules to it",
    "errors,mcp,scaffold,slug",
  ),
  p("tooling", "scaffold", "0.21.0", "The module runner behind the CLI"),
  p(
    "foundation",
    "errors",
    "0.3.5",
    "Typed errors with a status code and one response shape",
  ),
  p(
    "foundation",
    "logger",
    "0.7.0",
    "JSON logs with redaction and request ids",
  ),
  p("foundation", "env", "0.4.4", "Check environment variables once, at start"),
  p("foundation", "config", "0.1.6", "Shared TypeScript and Biome settings"),
  p("foundation", "extend", "0.1.1", "Typed hooks, overrides and plugins"),
  p(
    "foundation",
    "analytics",
    "0.5.0",
    "Product analytics behind one interface",
    "extend",
  ),
  p(
    "foundation",
    "reverse-proxy",
    "0.4.0",
    "Forward requests with correct headers and streaming",
    "extend",
  ),
  p("foundation", "slug", "0.1.5", "Turn a name into a DNS-safe slug"),
  p(
    "foundation",
    "tool-provider",
    "0.2.0",
    "One interface for third-party tool catalogs",
    "extend",
  ),
  p(
    "foundation",
    "banner",
    "0.1.5",
    "A readable start message with passwords hidden",
  ),
  p(
    "security",
    "auth",
    "0.5.4",
    "Session guards, API keys and bearer tokens",
    "errors",
  ),
  p(
    "security",
    "crypto",
    "0.2.7",
    "Encrypt secrets, hash keys and sign payloads",
  ),
  p(
    "security",
    "sent-links",
    "0.4.1",
    "Safe public links for email and SMS",
    "reverse-proxy",
  ),
  p("security", "egress", "0.2.4", "Block requests to private addresses"),
  p(
    "data",
    "db",
    "0.9.3",
    "Drizzle helpers, paging and a Postgres client",
    "crypto,logger",
  ),
  p(
    "data",
    "audit",
    "0.5.1",
    "An append-only record of who did what",
    "db,errors,extend",
  ),
  p(
    "data",
    "resource",
    "0.1.1",
    "List, read and write routes from one table",
    "db,elysia,errors,extend",
  ),
  p("data", "storage", "0.6.0", "Files on S3, R2 or a local folder", "extend"),
  p("data", "cache", "0.4.0", "A cache with memory and Redis stores", "extend"),
  p(
    "background",
    "durable",
    "0.7.0",
    "Jobs whose steps survive a restart",
    "extend",
  ),
  p(
    "background",
    "supervision",
    "0.1.7",
    "Restart workers with backoff and stop them cleanly",
  ),
  p(
    "background",
    "email",
    "0.9.1",
    "Send email, with retries that never send twice",
    "extend,logger",
  ),
];
export const BY_ID = Object.fromEntries(
  PACKAGES.map((x) => [x.id, x]),
) as Record<string, Pkg>;
export const inArea = (a: AreaId) => PACKAGES.filter((x) => x.area === a);
export const PRESET_IDS = ["empty", "api", "web", "full"] as const;
export type PresetId = (typeof PRESET_IDS)[number];
export const PRESETS: Record<PresetId, string[]> = {
  empty: ["cli"],
  api: ["cli", "db", "elysia", "env", "errors", "logger"],
  web: ["cli", "components", "forms", "next", "query", "ui"],
  full: [
    "auth-ui",
    "cli",
    "components",
    "db",
    "elysia",
    "env",
    "errors",
    "forms",
    "logger",
    "next",
    "query",
    "rate-limit",
    "ui",
  ],
};
/** Other @anbase packages a package asks its project to install. */
export const PEERS: Record<string, string[]> = {
  cache: ["extend"],
  auth: ["errors"],
  mcp: ["errors"],
  elysia: ["errors"],
  storage: ["extend"],
  audit: ["errors", "extend"],
  durable: ["extend"],
  resource: ["errors", "extend", "elysia"],
  email: ["extend"],
  "tool-provider": ["extend"],
  "rate-limit": ["extend"],
  "reverse-proxy": ["extend"],
  analytics: ["extend"],
};
export const docHref = (dir: string, id: string) =>
  `/preview/${dir}/docs/${id}/`;
