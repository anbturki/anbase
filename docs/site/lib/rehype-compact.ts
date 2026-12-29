import type { Element, ElementContent, Root, RootContent } from "hast";

const LONG = 170;
const SHORTEST_LEAD = 45;
const INLINE = new Set(["a", "code", "del", "em", "strong", "br"]);
/** The topic that holds the text before the first `##` section. */
export const OVERVIEW = "overview";

/** The page has its own install line above the text. */
const INSTALL_NOTE =
  /^See anbase docs for how to install \w+ and how to propose changes\.\s*$/;

type Cut = { node: number; end: number; next: number };

function el(
  tagName: string,
  className: string,
  children: ElementContent[],
): Element {
  return {
    type: "element",
    tagName,
    properties: { className: className ? className.split(" ") : [] },
    children,
  };
}

function textOf(node: RootContent | Root): string {
  if (node.type === "text") return node.value;
  if ("children" in node) return node.children.map(textOf).join("");
  return "";
}

const isElement = (node: RootContent | undefined, name: string) =>
  node?.type === "element" && node.tagName === name;

const isInline = (node: ElementContent) =>
  node.type === "text" || (node.type === "element" && INLINE.has(node.tagName));

/** Places a long text can stop: after a sentence, or before a dash or semicolon. */
function findCuts(nodes: ElementContent[]) {
  const sentences: (Cut & { at: number })[] = [];
  const clauses: (Cut & { at: number })[] = [];
  let length = 0;
  let depth = 0;
  nodes.forEach((node, index) => {
    if (node.type === "text") {
      for (let i = 0; i < node.value.length; i++) {
        const char = node.value[i] ?? "";
        if (char === "(") depth++;
        if (char === ")") depth--;
        const at = length + i;
        if (depth !== 0 || at < SHORTEST_LEAD) continue;
        const ahead = node.value.slice(i);
        const before = node.value.slice(0, i);
        if (/^\.(\s|$)/.test(ahead) && !/(e\.g|i\.e|\bvs|etc)$/.test(before)) {
          sentences.push({ at, node: index, end: i + 1, next: i + 1 });
        } else if (/^\s-\s/.test(ahead)) {
          clauses.push({ at, node: index, end: i, next: i + 3 });
        } else if (/^;\s/.test(ahead)) {
          clauses.push({ at, node: index, end: i, next: i + 1 });
        }
      }
    }
    length += textOf(node).length;
  });
  return { sentences, clauses };
}

function cutText(nodes: ElementContent[]) {
  const { sentences, clauses } = findCuts(nodes);
  const near = (cut: { at: number }) => cut.at <= LONG;
  const [earliest] = [...sentences, ...clauses].sort((a, b) => a.at - b.at);
  const cut = sentences.find(near) ?? clauses.find(near) ?? earliest;
  const node = cut ? nodes[cut.node] : undefined;
  if (!cut || node?.type !== "text") return null;

  const rest: ElementContent[] = [
    { type: "text", value: node.value.slice(cut.next).trimStart() },
    ...nodes.slice(cut.node + 1),
  ];
  if (rest.map(textOf).join("").trim() === "") return null;
  return {
    lead: [
      ...nodes.slice(0, cut.node),
      { type: "text" as const, value: node.value.slice(0, cut.end) },
    ],
    rest,
  };
}

/** Long text keeps its first sentence; the rest opens on request. */
function shorten(nodes: ElementContent[]): ElementContent[] {
  if (nodes.map(textOf).join("").length <= LONG) return nodes;
  const parts = cutText(nodes);
  if (!parts) return nodes;
  return [
    el("span", "gist", parts.lead),
    el("details", "more", [
      el("summary", "", [{ type: "text", value: "More" }]),
      el("div", "", parts.rest),
    ]),
  ];
}

function capitalise(nodes: ElementContent[]) {
  const [first, ...others] = nodes;
  if (first?.type !== "text") return nodes;
  const value = first.value.trimStart();
  return [
    { ...first, value: value.charAt(0).toUpperCase() + value.slice(1) },
    ...others,
  ];
}

/** Splits "`name` - what it does" into the name and its text. */
function splitName(nodes: ElementContent[]) {
  if (!isElement(nodes[0], "code")) return null;
  for (const [index, node] of nodes.entries()) {
    if (isElement(node, "code")) continue;
    if (node.type !== "text") return null;
    const dash = /\s-\s/.exec(node.value);
    if (!dash) {
      if (node.value.length > 12) return null;
      continue;
    }
    if (dash.index > 24) return null;
    return {
      name: [
        ...nodes.slice(0, index),
        { type: "text" as const, value: node.value.slice(0, dash.index) },
      ],
      text: [
        { type: "text" as const, value: node.value.slice(dash.index + 3) },
        ...nodes.slice(index + 1),
      ],
    };
  }
  return null;
}

function compactItem(item: Element) {
  const first = item.children.find(
    (child) => child.type !== "text" || child.value.trim() !== "",
  );
  if (first?.type === "element" && first.tagName === "p") {
    const at = item.children.indexOf(first);
    item.children.splice(at, 1, ...first.children);
  }
  const start = item.children.findIndex((child) => textOf(child).trim() !== "");
  item.children = item.children.slice(Math.max(start, 0));
  const end = item.children.findIndex((child) => !isInline(child));
  const inline = end === -1 ? item.children : item.children.slice(0, end);
  const blocks = end === -1 ? [] : item.children.slice(end);
  const named = splitName(inline);
  if (!named) {
    item.children = [...shorten(inline), ...blocks];
    return;
  }
  item.properties.className = ["named"];
  item.children = [
    el("span", "name", named.name),
    el("div", "", shorten(capitalise(named.text))),
    ...blocks,
  ];
}

function compact(node: ElementContent) {
  if (node.type !== "element" || node.tagName === "pre") return;
  // Before its children: a paragraph inside would lose the name to its first sentence.
  if (node.tagName === "li") compactItem(node);
  for (const child of node.children) compact(child);
  if (node.tagName === "td") node.children = shorten(node.children);
  if (node.tagName === "p") {
    const parts = shorten(node.children);
    if (parts !== node.children) {
      node.tagName = "div";
      node.properties.className = ["para"];
      node.children = parts;
    }
  }
}

/** "Title - an aside (`src/file.ts`)" shows the title and keeps the rest quiet. */
function splitHeading(heading: Element) {
  const index = heading.children.findIndex(
    (child) => child.type === "text" && /\s(-\s|\()/.test(child.value),
  );
  const node = heading.children[index];
  if (node?.type !== "text") return;
  const at = node.value.search(/\s(-\s|\()/);
  if (index === 0 && at === 0) return;
  heading.children = [
    ...heading.children.slice(0, index),
    { type: "text", value: node.value.slice(0, at) },
    el("span", "aside", [
      { type: "text", value: node.value.slice(at).replace(/^\s-\s/, " ") },
      ...heading.children.slice(index + 1),
    ]),
  ];
}

/** Splits a list of nodes at each heading of one level. */
function sectionsOf(nodes: RootContent[], tag: "h2" | "h3") {
  const before: ElementContent[] = [];
  const sections: { heading: Element; body: ElementContent[] }[] = [];
  for (const node of nodes) {
    if (node.type === "element" && node.tagName === tag) {
      sections.push({ heading: node, body: [] });
    } else {
      (sections.at(-1)?.body ?? before).push(node as ElementContent);
    }
  }
  return { before, sections };
}

function foldParts(nodes: ElementContent[]): ElementContent[] {
  const { before, sections } = sectionsOf(nodes, "h3");
  return [
    ...before,
    ...sections.map(({ heading, body }) => {
      splitHeading(heading);
      return el("details", "section", [
        el("summary", "", [heading]),
        el("div", "section-body", body),
      ]);
    }),
  ];
}

function topicElement(id: unknown, body: ElementContent[]) {
  const topic = el("section", "", foldParts(body));
  topic.properties = { "data-topic": String(id) };
  return topic;
}

/**
 * The reference text is written for agents, which read all of it. A person
 * reads one `##` section at a time, one sentence per item, and opens the rest.
 */
export function rehypeCompact() {
  return (tree: Root) => {
    for (const node of tree.children) {
      if (node.type === "element") compact(node);
    }
    const { before, sections } = sectionsOf(tree.children, "h2");
    const intro = before.filter((node) => !INSTALL_NOTE.test(textOf(node)));
    tree.children = [
      topicElement(OVERVIEW, intro),
      ...sections.map(({ heading, body }) =>
        topicElement(heading.properties.id, body),
      ),
    ];
  };
}
