"use client";

import { useState } from "react";
import { isRecord } from "./guards";
import { opaqueValuesOf } from "./plugin-identity";

function jsonOf(value: unknown): string | undefined {
  try {
    return JSON.stringify(value);
  } catch {
    return undefined;
  }
}

function sameOpaqueValues(a: unknown, b: unknown): boolean {
  const left = opaqueValuesOf(a);
  const right = opaqueValuesOf(b);
  return (
    left.length === right.length &&
    left.every((value, i) => Object.is(value, right[i]))
  );
}

// Plain data compares as JSON, the way streamdown keys its processor cache;
// functions and non-plain objects, which JSON cannot see, by identity.
function sameOptions(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!isRecord(a) || !isRecord(b)) return false;
  const json = jsonOf(a);
  const sameData = json !== undefined && json === jsonOf(b);
  return sameData && sameOpaqueValues(a, b);
}

function sameEntry(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
    return false;
  }
  return a.every((item, i) => sameOptions(item, b[i]));
}

function shallowEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, i) => sameEntry(item, b[i]));
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((key) => Object.is(a[key], b[key]));
}

// Keeps the previous identity while a prop is shallowly equal, so an inline
// `components={{ ... }}` or `rehypePlugins={[[plugin, { a: 1 }]]}` does not
// rebuild the pipeline on every render.
export function useShallowStable<T>(value: T): T {
  const [box, setBox] = useState(() => ({ value }));
  if (shallowEqual(box.value, value)) return box.value;
  setBox({ value });
  return value;
}

export function useChangeCount(value: unknown): number {
  const [state, setState] = useState(() => ({ value, count: 0 }));
  if (Object.is(state.value, value)) return state.count;
  const next = { value, count: state.count + 1 };
  setState(next);
  return next.count;
}
