import { splitEntry } from "../workers";

/** Address lists per wrangler target: bare entries, and each environment's own. */
export interface AddressLists {
  readonly topLevel: readonly string[];
  readonly environments: ReadonlyMap<string, readonly string[]>;
}

export function parseAddressLists(
  label: string,
  raw: unknown,
  pattern: RegExp,
  format: string,
): AddressLists {
  const value = raw ?? "";
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new Error(`${label} must be ${format}, not "${String(raw)}".`);
  }
  const topLevel: string[] = [];
  const environments = new Map<string, string[]>();
  const entries = value === "" ? [] : value.split(",");
  for (const entry of entries) {
    const [environment, address] = splitEntry(entry);
    if (environment === undefined) {
      topLevel.push(address);
      continue;
    }
    const list = environments.get(environment) ?? [];
    list.push(address);
    environments.set(environment, list);
  }
  return { topLevel, environments };
}

export function isNone(lists: AddressLists): boolean {
  return !lists.topLevel.length && !lists.environments.size;
}

/** A target's own entries, else the bare ones; undefined leaves the binding unrestricted. */
export function addressesFor(
  lists: AddressLists,
  environment: string | undefined,
): readonly string[] | undefined {
  const own =
    environment === undefined ? undefined : lists.environments.get(environment);
  const addresses = own ?? lists.topLevel;
  return addresses.length ? addresses : undefined;
}
