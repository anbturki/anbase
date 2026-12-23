import type { EdgeProvider } from "../constants";
import { cloudflareEdge } from "./cloudflare";
import type { EdgeAdapter } from "./edge-port";
import { noEdge } from "./none";

export type { EdgeAdapter, EdgeRoot } from "./edge-port";

export const EDGE_ADAPTERS: Readonly<Record<EdgeProvider, EdgeAdapter>> = {
  cloudflare: cloudflareEdge,
  none: noEdge,
};
