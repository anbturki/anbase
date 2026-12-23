import { type HastLike, visitElements } from "./hast";

const ANCHOR = "a";
const PATH_PREFIXES = ["/", "./", "../"] as const;

// Keyed by node, so it holds nothing once the tree is dropped.
const originalHrefs = new WeakMap<HastLike, string>();

function isPathShaped(href: string): boolean {
  return PATH_PREFIXES.some((prefix) => href.startsWith(prefix));
}

// rehype-harden 1.1.8 rebuilds every path-shaped href from its parsed URL
// (dist/index.js transformUrl: `pathname + search + hash`), so "./x" becomes
// "/x" and "//evil.test" becomes "/". Recording the href before harden lets
// the url transform judge what the author wrote instead.
export function rehypeRecordPathHrefs() {
  return (tree: HastLike) => {
    visitElements(tree, (element) => {
      const href = element.properties?.href;
      if (element.tagName !== ANCHOR || typeof href !== "string") return;
      if (isPathShaped(href)) originalHrefs.set(element, href);
    });
  };
}

// Runs after harden: an anchor harden kept gets its authored href back, and
// the url transform (isAllowedHref) then decides whether it is same-origin.
export function rehypeRestorePathHrefs() {
  return (tree: HastLike) => {
    visitElements(tree, (element) => {
      const original = originalHrefs.get(element);
      if (original === undefined || element.properties === undefined) return;
      element.properties.href = original;
    });
  };
}
