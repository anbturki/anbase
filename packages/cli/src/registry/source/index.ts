import { localRegistrySource } from "./local";
import type { RegistrySource } from "./types";

export type {
  RegistryIndexEntry,
  RegistrySource,
  RegistrySourceItem,
  RegistrySourceKind,
} from "./types";
export { REGISTRY_SOURCE_KINDS } from "./types";

/**
 * The selection edge. One source today; a fetched adapter later becomes a
 * second branch here (or a `.anbase/manifest.json` `registries` field, if
 * more than one source is ever live at once) - `commands/component.ts` never
 * imports an adapter directly.
 */
export function selectRegistrySource(): RegistrySource {
  return localRegistrySource;
}
