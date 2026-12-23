import type { CreateMcpHandlerOptions } from "@modelcontextprotocol/server";
import type { ServeStdioOptions } from "@modelcontextprotocol/server/stdio";

/**
 * What a connection that opens with the 2025-era `initialize` handshake
 * gets: `serve` answers it on that protocol, `reject` refuses it, so only
 * clients speaking 2026-07-28 connect.
 */
type SdkLegacyOpening = NonNullable<ServeStdioOptions["legacy"]>;

export const LEGACY_OPENINGS = [
  "serve",
  "reject",
] as const satisfies readonly SdkLegacyOpening[];
export type LegacyOpening = (typeof LEGACY_OPENINGS)[number];
/** Keyed by the SDK's own set too, so an opening the SDK adds fails to compile here. */
export const LEGACY_OPENING = {
  serve: "serve",
  reject: "reject",
} as const satisfies Record<LegacyOpening | SdkLegacyOpening, LegacyOpening>;

type SdkHttpLegacy = NonNullable<CreateMcpHandlerOptions["legacy"]>;

/** The SDK's HTTP name for each opening: serving 2025-era traffic over HTTP is stateless, one request at a time. */
export const HTTP_LEGACY = {
  serve: "stateless",
  reject: "reject",
} as const satisfies Record<LegacyOpening, SdkHttpLegacy>;
