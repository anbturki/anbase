export interface HastLike {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastLike[];
}

export interface HastTextSource {
  type: string;
  value?: string;
  children?: readonly HastTextSource[];
}

const SCHEME = /^([a-z][a-z\d+.-]*):/i;
const URL_PROPERTIES = ["href", "src"] as const;

export function hastText(node: HastTextSource): string {
  if (node.value !== undefined) return node.value;
  return (node.children ?? []).map(hastText).join("");
}

export function visitElements(
  node: HastLike,
  visit: (element: HastLike) => void,
) {
  if (node.type === "element") visit(node);
  for (const child of node.children ?? []) visitElements(child, visit);
}

// Sanitize compares protocols case-sensitively, so `HTTPS://` would render
// as text; the scheme is case-insensitive (RFC 3986 3.1), the rest is left
// alone.
export function rehypeLowercaseSchemes() {
  return (tree: HastLike) => {
    visitElements(tree, (element) => {
      const properties = element.properties;
      if (properties === undefined) return;
      for (const name of URL_PROPERTIES) {
        const url = properties[name];
        if (typeof url !== "string") continue;
        properties[name] = url.replace(SCHEME, (scheme) =>
          scheme.toLowerCase(),
        );
      }
    });
  };
}

function isBackref(node: HastLike): boolean {
  return node.properties?.dataFootnoteBackref !== undefined;
}

function hasContent(node: HastLike): boolean {
  if (node.type === "text") return (node.value ?? "").trim() !== "";
  if (node.type === "element" && isBackref(node)) return false;
  if (node.type === "element" && !node.children?.length) return true;
  return (node.children ?? []).some(hasContent);
}

function isEmptyItem(node: HastLike): boolean {
  return node.tagName === "li" && !hasContent(node);
}

function fragmentOf(item: HastLike): string | undefined {
  const id = item.properties?.id;
  return typeof id === "string" ? `#${id}` : undefined;
}

function pruneFootnoteList(section: HastLike): string[] {
  const removed: string[] = [];
  for (const list of section.children ?? []) {
    if (list.tagName !== "ol") continue;
    const items = list.children ?? [];
    for (const item of items.filter(isEmptyItem)) {
      const fragment = fragmentOf(item);
      if (fragment !== undefined) removed.push(fragment);
    }
    list.children = items.filter((item) => !isEmptyItem(item));
  }
  return removed;
}

function hasItems(section: HastLike): boolean {
  return (section.children ?? []).some(
    (list) =>
      list.tagName === "ol" &&
      (list.children ?? []).some((item) => item.tagName === "li"),
  );
}

function refersTo(node: HastLike, fragments: ReadonlySet<string>): boolean {
  const properties = node.properties;
  if (properties?.dataFootnoteRef === undefined) return false;
  return typeof properties.href === "string" && fragments.has(properties.href);
}

// The reference's anchor goes (with its href and aria-describedby); its
// number stays, so it becomes a link again in place once the note has text.
function unwrapReferences(node: HastLike, fragments: ReadonlySet<string>) {
  if (node.children === undefined) return;
  node.children = node.children.flatMap((child) =>
    refersTo(child, fragments) ? (child.children ?? []) : [child],
  );
  for (const child of node.children) unwrapReferences(child, fragments);
}

// A footnote definition that has only started streaming (or was left empty)
// renders as an empty item with a lone back-link; drop it, the section once
// it is empty, and every reference that pointed at a dropped item.
export function rehypeDropEmptyFootnotes() {
  return (tree: HastLike) => {
    const removed: string[] = [];
    tree.children = (tree.children ?? []).filter((node) => {
      if (node.properties?.dataFootnotes === undefined) return true;
      removed.push(...pruneFootnoteList(node));
      return hasItems(node);
    });
    if (removed.length) unwrapReferences(tree, new Set(removed));
  };
}
