import {
  type PartOwner,
  type ProviderSpec,
  partBase,
  type RegionTargets,
} from "./adapter";
import { STATE_REGION_TARGET, type StateBackend } from "./constants";
import { DATABASE_ADAPTERS } from "./database";
import { EDGE_ADAPTERS, type EdgeAdapter } from "./edge";
import { STATE_BACKEND_ADAPTERS } from "./state";

const EDGES: readonly EdgeAdapter[] = Object.values(EDGE_ADAPTERS);

const PART_OWNERS: readonly PartOwner[] = [
  ...EDGES,
  ...Object.values(DATABASE_ADAPTERS),
];

/** Throws when two adapters use one id: a part, or a region target, must name one owner. */
export function checkUnique(
  kind: string,
  ids: readonly string[],
): readonly string[] {
  const repeated = ids.find((id, index) => ids.indexOf(id) !== index);
  if (repeated !== undefined) {
    throw new Error(`terraform: two adapters declare the ${kind} ${repeated}.`);
  }
  return ids;
}

/** Every part id an adapter renders; ids are unique across adapters. */
export const ALL_PARTS: readonly string[] = checkUnique(
  "part",
  PART_OWNERS.flatMap((owner) => owner.parts),
);

export function partOwner(part: string): PartOwner | undefined {
  const base = partBase(part);
  return PART_OWNERS.find((owner) => owner.parts.includes(base));
}

/** The edge adapter that renders a part, when one does: it issues the part's credentials. */
export function edgeOwner(part: string): EdgeAdapter | undefined {
  const base = partBase(part);
  return EDGES.find((edge) => edge.parts.includes(base));
}

function collectProviders(): Readonly<Record<string, ProviderSpec>> {
  const sources = [
    ...PART_OWNERS.map((owner) => owner.providers),
    ...Object.values(STATE_BACKEND_ADAPTERS).map((state) => state.providers),
  ];
  const all: Record<string, ProviderSpec> = {};
  for (const specs of sources) {
    for (const [name, spec] of Object.entries(specs)) {
      const known = all[name];
      const disagrees =
        known !== undefined &&
        (known.source !== spec.source || known.version !== spec.version);
      if (disagrees) {
        throw new Error(
          `terraform: two adapters declare provider ${name} differently.`,
        );
      }
      all[name] = spec;
    }
  }
  return all;
}

/** Every provider a generated root can require, with its default source and version. */
export const PROVIDER_DEFAULTS = collectProviders();

export const PROVIDER_NAMES: readonly string[] =
  Object.keys(PROVIDER_DEFAULTS).sort();

function collectRegionTargets(): RegionTargets {
  checkUnique("region target", [
    ...PART_OWNERS.flatMap((owner) => Object.keys(owner.regionTargets)),
    STATE_REGION_TARGET,
  ]);
  const all: Record<string, readonly string[] | undefined> = {};
  for (const owner of PART_OWNERS) {
    for (const [target, values] of Object.entries(owner.regionTargets)) {
      all[target] = values;
    }
  }
  return all;
}

/** Each `region` answer target and the values it takes (undefined: any region id). */
export const REGION_TARGETS = collectRegionTargets();

export const REGION_TARGET_NAMES: readonly string[] = [
  ...Object.keys(REGION_TARGETS),
  STATE_REGION_TARGET,
];

function summaries(
  adapters: Readonly<Record<string, { readonly summary: string }>>,
): string {
  return Object.entries(adapters)
    .map(([id, adapter]) => `${id} (${adapter.summary})`)
    .join(", ");
}

/** One line per choice answer, generated from the adapters behind it. */
export const ADAPTER_SUMMARIES = {
  stateBackend: summaries(STATE_BACKEND_ADAPTERS),
  edge: summaries(EDGE_ADAPTERS),
  database: summaries(DATABASE_ADAPTERS),
} as const;

/** Every token job some edge adapter issues. */
export const TOKEN_JOBS: readonly string[] = [
  ...new Set(EDGES.flatMap((edge) => edge.tokenJobs)),
];

/** The values a backend's state bucket region takes (undefined: any region id). */
export function stateRegionValues(
  backend: StateBackend,
): readonly string[] | undefined {
  return STATE_BACKEND_ADAPTERS[backend].regionValues;
}
