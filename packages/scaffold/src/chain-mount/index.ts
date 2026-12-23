import { locate, usesOutsideImports } from "./ast";
import {
  CHAIN_EDIT_REFUSAL,
  type ChainEditResult,
  type ChainMount,
  type ChainMountSettings,
  settingsOf,
} from "./options";
import {
  applySplices,
  callSplice,
  importRemoval,
  importSplice,
  mountedCalls,
  type Splice,
} from "./splices";

const CHAIN_EDIT_FAILED: ChainEditResult = {
  ok: false,
  reason: CHAIN_EDIT_REFUSAL.unparseable,
};

export {
  CHAIN_EDIT_REFUSAL,
  CHAIN_EDIT_REFUSALS,
  CHAIN_POSITION,
  CHAIN_POSITIONS,
  type ChainEditRefusal,
  type ChainEditResult,
  type ChainMount,
  type ChainPosition,
  DEFAULT_CHAIN_MOUNT,
  IMPORT_POSITION,
  IMPORT_POSITIONS,
  type ImportPosition,
} from "./options";

function unchanged(source: string): ChainEditResult {
  return { ok: true, source, changed: false };
}

function checked(
  source: string,
  next: string,
  settings: ChainMountSettings,
  expectMounted: boolean,
): ChainEditResult {
  const located = locate(next, settings);
  if (typeof located === "string") return CHAIN_EDIT_FAILED;
  const callCount = mountedCalls(located.chain, settings).length;
  const holdsEdit = expectMounted
    ? callCount > 0 && located.binding !== null
    : callCount === 0;
  if (!holdsEdit) return CHAIN_EDIT_FAILED;
  return { ok: true, source: next, changed: next !== source };
}

/**
 * Adds `.use(identifier)` to the exported chain and its named import, each
 * only when missing, so running it again changes nothing. A binding the file
 * already imports and uses elsewhere (a nested or grouped mount) counts as
 * mounted. Edits are text splices at parsed offsets: everything else in the
 * file stays byte for byte.
 */
export function mountInChain(
  source: string,
  mount: ChainMount,
): ChainEditResult {
  const settings = settingsOf(mount);
  const located = locate(source, settings);
  if (typeof located === "string") return { ok: false, reason: located };
  const calls = mountedCalls(located.chain, settings);
  const otherUses =
    usesOutsideImports(located.program, settings.identifier) - calls.length;
  const mountedElsewhere = located.binding !== null && otherUses > 0;
  if (mountedElsewhere) return unchanged(source);
  const splices: Splice[] = [];
  if (located.binding === null) {
    splices.push(importSplice(source, located.program, settings));
  }
  if (!calls.length) {
    splices.push(callSplice(located.chain, settings));
  }
  if (!splices.length) return unchanged(source);
  return checked(source, applySplices(source, splices), settings, true);
}

/**
 * Removes every `.use(identifier)` call from the exported chain, then its
 * import once nothing else in the file names it. A chain without the call is
 * left as it is.
 */
export function unmountFromChain(
  source: string,
  mount: ChainMount,
): ChainEditResult {
  const settings = settingsOf(mount);
  const located = locate(source, settings);
  if (typeof located === "string") return { ok: false, reason: located };
  const calls = mountedCalls(located.chain, settings);
  if (!calls.length) return unchanged(source);
  const splices: Splice[] = calls.map((call) => ({
    start: call.from,
    end: call.end,
    text: "",
  }));
  const { binding } = located;
  const otherUses =
    usesOutsideImports(located.program, settings.identifier) - calls.length;
  if (binding !== null && otherUses === 0) {
    const removal = importRemoval(source, binding);
    if (removal !== null) splices.push(removal);
  }
  return checked(source, applySplices(source, splices), settings, false);
}
