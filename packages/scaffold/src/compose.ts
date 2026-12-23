import { type Document, parseDocument, YAMLMap, YAMLSeq } from "yaml";
import { exists, read, write } from "./files";

export type ComposeService = Record<string, unknown>;

// Start with no services key at all; getServicesMap creates a fresh block-
// style YAMLMap on first add. Avoid `services: {}` because the empty flow
// map there forces all children to flow style on serialization.
const EMPTY_COMPOSE = "";

async function loadDoc(path: string): Promise<Document> {
  const source = (await exists(path)) ? await read(path) : EMPTY_COMPOSE;
  return parseDocument(source);
}

async function saveDoc(path: string, doc: Document): Promise<void> {
  await write(path, doc.toString(), { overwrite: true });
}

function getServicesMap(doc: Document, create: boolean): YAMLMap | null {
  const node = doc.get("services");
  if (node instanceof YAMLMap) {
    // If the user (or an old EMPTY_COMPOSE) gave us a flow map, normalize to
    // block before adding children; otherwise children we add will inherit
    // flow at serialization time.
    node.flow = false;
    return node;
  }
  if (!create) return null;
  const fresh = new YAMLMap();
  fresh.flow = false;
  doc.set("services", fresh);
  return fresh;
}

export async function addService(
  path: string,
  name: string,
  definition: ComposeService,
): Promise<void> {
  const doc = await loadDoc(path);
  const services = getServicesMap(doc, true);
  if (!services) return;
  if (services.has(name)) return; // idempotent
  // Build the node with block style explicitly. Without this, the yaml lib
  // emits flow style (JSON-like braces/brackets) for plain JS objects, which
  // is valid YAML but unreadable for compose files.
  const node = doc.createNode(definition, { flow: false });
  setBlockStyleDeep(node);
  services.set(name, node);
  await saveDoc(path, doc);
}

// `createNode({ flow: false })` only flips the top-level node; nested maps
// and seqs still default to flow style. Walk the tree and force block on
// every map/seq we constructed.
function setBlockStyleDeep(node: unknown): void {
  if (node instanceof YAMLMap || node instanceof YAMLSeq) {
    node.flow = false;
    for (const item of node.items) {
      // YAMLMap items are Pair { key, value }; YAMLSeq items are nodes.
      const child =
        item && typeof item === "object" && "value" in item
          ? (item as { value: unknown }).value
          : item;
      setBlockStyleDeep(child);
    }
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" && value !== null && value.constructor === Object
  );
}

function mergeInto(
  doc: Document,
  target: YAMLMap,
  patch: Record<string, unknown>,
): void {
  for (const [key, value] of Object.entries(patch)) {
    const existing = target.get(key);
    if (existing instanceof YAMLMap && isPlainObject(value)) {
      mergeInto(doc, existing, value);
      continue;
    }
    const node = doc.createNode(value, { flow: false });
    setBlockStyleDeep(node);
    target.set(key, node);
  }
}

function deleteFrom(target: YAMLMap, patch: Record<string, unknown>): void {
  for (const [key, value] of Object.entries(patch)) {
    const existing = target.get(key);
    if (existing instanceof YAMLMap && isPlainObject(value)) {
      deleteFrom(existing, value);
      // A map emptied by this removal was created by the same patch, so it
      // goes too - leaving `environment: {}` behind would be our litter.
      if (existing.items.length === 0) target.delete(key);
      continue;
    }
    target.delete(key);
  }
}

function serviceMap(doc: Document, name: string): YAMLMap | null {
  const services = getServicesMap(doc, false);
  const service = services?.get(name);
  return service instanceof YAMLMap ? service : null;
}

/**
 * Merge `patch` into an existing service, one level deep per nested map, so a
 * module can contribute its own keys (an env var, a `depends_on` entry) to a
 * service another module owns without clobbering what siblings put there.
 * Idempotent, and a no-op when the file or the service is absent.
 */
export async function patchService(
  path: string,
  name: string,
  patch: ComposeService,
): Promise<void> {
  if (!(await exists(path))) return;
  const doc = await loadDoc(path);
  const service = serviceMap(doc, name);
  if (!service) return;
  mergeInto(doc, service, patch);
  await saveDoc(path, doc);
}

/**
 * Reverse of `patchService`: pass the same patch object and the keys it
 * introduced are removed, leaving keys other modules contributed in place.
 */
export async function unpatchService(
  path: string,
  name: string,
  patch: ComposeService,
): Promise<void> {
  if (!(await exists(path))) return;
  const doc = await loadDoc(path);
  const service = serviceMap(doc, name);
  if (!service) return;
  deleteFrom(service, patch);
  await saveDoc(path, doc);
}

export async function removeService(path: string, name: string): Promise<void> {
  if (!(await exists(path))) return;
  const doc = await loadDoc(path);
  const services = getServicesMap(doc, false);
  if (!services?.has(name)) return;
  services.delete(name);
  await saveDoc(path, doc);
}

export async function hasService(path: string, name: string): Promise<boolean> {
  if (!(await exists(path))) return false;
  const doc = await loadDoc(path);
  const services = getServicesMap(doc, false);
  return services?.has(name) ?? false;
}
