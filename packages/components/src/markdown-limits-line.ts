const TAB_COLUMNS = 4;
// A nested list item sits at least two columns right of its parent's marker.
const COLUMNS_PER_LEVEL = 2;
const INDENT_COLUMNS: Readonly<Record<string, number>> = {
  " ": 1,
  "\t": TAB_COLUMNS,
};
// The one space after a marker belongs to it, not to the next level.
const CONTAINER_MARKER = /(?:>|(?:[*+-]|\d{1,9}[.)])(?=[ \t]|$)) ?/y;
const OPENING_FENCE = /^(?:`{3,}(?=[^`]*$)|~{3,})/;
const FENCE_INDENT = /^ {0,3}/;
const FENCE_CLOSE_TAIL = /^[~`]* *$/;

interface Depth {
  markers: number;
  columns: number;
}

function levels(depth: Depth): number {
  return depth.markers + Math.floor(depth.columns / COLUMNS_PER_LEVEL);
}

function markerLength(line: string, at: number): number {
  CONTAINER_MARKER.lastIndex = at;
  return CONTAINER_MARKER.exec(line)?.[0].length ?? 0;
}

function lineContainers(line: string, limit: number): Depth {
  const depth: Depth = { markers: 0, columns: 0 };
  let at = 0;
  while (at < line.length && levels(depth) <= limit) {
    const char = line.charAt(at);
    const columns = INDENT_COLUMNS[char];
    if (columns !== undefined) {
      depth.columns += columns;
      at += 1;
      continue;
    }
    const length = markerLength(line, at);
    if (length === 0) break;
    depth.markers += 1;
    at += length;
  }
  return depth;
}

// Upper bound on the containers a line opens: every `>`, every list marker,
// and every two columns of indentation.
export function lineDepth(line: string, limit: number): number {
  return levels(lineContainers(line, limit));
}

export function containerMarkers(line: string): number {
  return lineContainers(line, Number.POSITIVE_INFINITY).markers;
}

// Only a fence at column 0 is recognised: indented ones may belong to a list
// item that ends before the closing fence does.
export function openingFence(line: string): string | null {
  return OPENING_FENCE.exec(line)?.[0] ?? null;
}

export function closesFence(line: string, fence: string): boolean {
  const body = line.replace(FENCE_INDENT, "");
  if (!body.startsWith(fence)) return false;
  return FENCE_CLOSE_TAIL.test(body.slice(fence.length));
}
