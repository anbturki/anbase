import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  BORDER_WIDTH_CLASSES,
  BUTTON_PADDING_CLASSES,
  CONTROL_FONT_CLASSES,
  CONTROL_GAP_CLASS,
  CONTROL_HEIGHT_CLASSES,
  CONTROL_SQUARE_CLASSES,
  cn,
  DENSITY_LEVELS,
  type DensityLevel,
  DISABLED_OPACITY_CLASSES,
  FIELD_PADDING_CLASSES,
  FOCUS_BORDER_CLASSES,
  FOCUS_OUTLINE_CLASS,
  FOCUS_TRIGGERS,
  LAYOUT_CLASSES,
  LAYOUT_SLOTS,
  layout,
  RADIUS_CLASSES,
  RADIUS_MULTIPLIERS,
  RADIUS_SCALE,
  RING_OFFSET_CLASS,
  RING_WIDTH_CLASSES,
  radiusClassName,
  SEPARATOR_THICKNESS_CLASSES,
  SHADOW_SCALE,
} from "../src/index";

describe("cn", () => {
  test("drops falsy values", () => {
    expect(cn("a", false, undefined, "b")).toBe("a b");
  });

  test("the later utility wins a tailwind conflict", () => {
    expect(cn("p-2", "p-4")).toBe("p-4");
  });
});

describe("layout", () => {
  test("every slot has a class string", () => {
    for (const slot of LAYOUT_SLOTS) {
      expect(layout(slot).length).toBeGreaterThan(0);
    }
  });

  test("no slot anchors a height to the viewport", () => {
    for (const classes of Object.values(LAYOUT_CLASSES)) {
      expect(classes).not.toInclude("vh");
    }
  });

  // `h-full` resolves against the containing block and ignores the element's
  // own margins, while flex stretch subtracts them - so a margined element
  // carrying a height-asserting slot overflows its parent by exactly the
  // margin. Only the fill family may assert one; the rest compose it.
  test("only fill and scrollFill assert a height", () => {
    const asserting = LAYOUT_SLOTS.filter((slot) =>
      layout(slot).split(" ").includes("h-full"),
    );
    expect(asserting).toEqual(["fill", "scrollFill"]);
  });

  test("scrollFill is fill plus its own overflow scroll", () => {
    const scrollFill = layout("scrollFill").split(" ").sort();
    const composed = cn(layout("fill"), "overflow-auto").split(" ").sort();
    expect(scrollFill).toEqual(composed);
  });

  test("fill composes with column to give a full-height column", () => {
    const composed = cn(layout("fill"), layout("column")).split(" ").sort();
    expect(composed).toEqual(["flex", "flex-col", "h-full", "min-h-0"]);
  });
});

describe("radius tokens", () => {
  test("every scale step has a class name and a multiplier", () => {
    for (const step of RADIUS_SCALE) {
      expect(radiusClassName(step)).toBe(`rounded-${step}`);
      expect(RADIUS_MULTIPLIERS[step]).toBeGreaterThan(0);
    }
  });

  test("the multiplier scale is strictly increasing", () => {
    const multipliers = RADIUS_SCALE.map((step) => RADIUS_MULTIPLIERS[step]);
    for (let i = 1; i < multipliers.length; i++) {
      expect(multipliers[i]).toBeGreaterThan(multipliers[i - 1] ?? 0);
    }
  });
});

const TOKENS_CSS_RAW = readFileSync(
  new URL("../tokens.css", import.meta.url),
  "utf8",
).replace(/\/\*[\s\S]*?\*\//g, "");

/** @source inline() patterns carry `{a,b}` braces that would derail block parsing. */
const TOKENS_CSS = TOKENS_CSS_RAW.replace(/@source[^;]*;/g, "");

const TOKENS_TS = readFileSync(
  new URL("../src/tokens.ts", import.meta.url),
  "utf8",
);

type CssBlock = { selector: string; body: string };

function cssBlocks(): CssBlock[] {
  return [...TOKENS_CSS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((match) => ({
    selector: (match[1] ?? "").replace(/\s+/g, " ").trim(),
    body: match[2] ?? "",
  }));
}

function declaredTokens(matches: (selector: string) => boolean): Set<string> {
  const names = new Set<string>();
  for (const block of cssBlocks()) {
    if (!matches(block.selector)) {
      continue;
    }
    for (const declaration of block.body.matchAll(/(--[\w-]+)\s*:/g)) {
      names.add(declaration[1] ?? "");
    }
  }
  return names;
}

function densityTokens(level: DensityLevel): Set<string> {
  return declaredTokens((selector) =>
    selector.includes(`[data-density="${level}"]`),
  );
}

function expandBraces(pattern: string): string[] {
  const match = /\{([^}]*)\}/.exec(pattern);
  if (!match) {
    return [pattern];
  }
  const [group, options] = [match[0], (match[1] ?? "").split(",")];
  return options.flatMap((option) =>
    expandBraces(pattern.replace(group, option)),
  );
}

const SAFELISTED = new Set(
  [...TOKENS_CSS_RAW.matchAll(/@source\s+inline\("([^"]+)"\)/g)].flatMap(
    (match) => expandBraces(match[1] ?? ""),
  ),
);

const CONTROL_CLASS_STRINGS = [
  ...Object.values(CONTROL_HEIGHT_CLASSES),
  ...Object.values(CONTROL_FONT_CLASSES),
  ...Object.values(CONTROL_SQUARE_CLASSES),
  ...Object.values(BUTTON_PADDING_CLASSES),
  ...Object.values(FIELD_PADDING_CLASSES),
  ...Object.values(RADIUS_CLASSES),
  CONTROL_GAP_CLASS,
];

describe("theme token contract", () => {
  test("every token a class string references is declared in tokens.css", () => {
    const declared = declaredTokens(() => true);
    const missing = CONTROL_CLASS_STRINGS.flatMap((classString) =>
      [...classString.matchAll(/(--[\w-]+)/g)]
        .map((match) => match[1] ?? "")
        .filter((name) => !declared.has(name)),
    );
    expect(missing).toEqual([]);
  });

  test("every density level declares the identical token set", () => {
    const normal = [...densityTokens("normal")].sort();
    expect(normal.length).toBeGreaterThan(0);
    for (const level of DENSITY_LEVELS) {
      expect([...densityTokens(level)].sort()).toEqual(normal);
    }
  });

  test("the default density is the one that ships on :root", () => {
    const rootBlock = cssBlocks().find(
      (block) =>
        block.selector.includes(":root") &&
        block.selector.includes('[data-density="normal"]'),
    );
    expect(rootBlock).toBeDefined();
  });
});

function declaredValue(selector: string, token: string): string | undefined {
  for (const block of cssBlocks()) {
    if (block.selector !== selector) {
      continue;
    }
    const match = new RegExp(`${token}\\s*:\\s*([^;]+);`).exec(block.body);
    if (match) {
      return match[1]?.trim();
    }
  }
  return undefined;
}

describe("button and tabs surface tokens", () => {
  const ROOT_DEFAULTS: Record<string, string> = {
    "--button-sheen": "none",
    "--button-shadow": "0 0 #0000",
    "--button-outline-bg": "var(--background)",
    "--button-outline-border": "var(--input)",
    "--tabs-list-bg": "var(--muted)",
    "--tabs-active-bg": "var(--background)",
    "--tabs-list-height": "2.25rem",
    "--tabs-list-padding": "0.25rem",
    "--tabs-trigger-padding-x": "0.75rem",
    "--tabs-trigger-padding-y": "0.25rem",
    "--section-tabs-line-height": "2.5rem",
    "--section-tabs-line-bg": "var(--sidebar)",
    "--section-tabs-line-padding-x": "0.75rem",
    "--section-tabs-line-padding-x-md": "1rem",
    "--section-tabs-indicator-color": "var(--primary)",
    "--section-tabs-indicator-height": "0.125rem",
    "--section-tabs-indicator-inset": "0.75rem",
    "--dialog-padding": "1.5rem",
    "--sheet-padding": "1.5rem",
    "--section-tabs-item-padding-x": "0.75rem",
    "--section-tabs-indicator-radius": "calc(infinity * 1px)",
    "--dialog-close-offset": "1rem",
    "--sheet-close-offset": "1rem",
    "--sheet-section-padding": "1rem",
  };

  test("each ships on :root with the value that reproduces today's look", () => {
    for (const [token, value] of Object.entries(ROOT_DEFAULTS)) {
      expect([token, declaredValue(":root", token)]).toEqual([token, value]);
    }
  });

  test("the var()-backed ones are redeclared under .dark", () => {
    const varBacked = Object.entries(ROOT_DEFAULTS).filter(([, value]) =>
      value.startsWith("var("),
    );
    for (const [token, value] of varBacked) {
      expect([token, declaredValue(".dark", token)]).toEqual([token, value]);
    }
  });

  test("the button shadow default is never none, which would drop the focus ring", () => {
    expect(declaredValue(":root", "--button-shadow")).not.toBe("none");
  });

  test("the tabs active shadow reproduces @theme's --shadow-sm", () => {
    const normalize = (value: string | undefined) =>
      value?.replace(/\s+/g, " ").trim();
    const themeShadowSm = /--shadow-sm:([^;]+);/.exec(TOKENS_CSS)?.[1];
    expect(themeShadowSm).toBeDefined();
    expect(normalize(declaredValue(":root", "--tabs-active-shadow"))).toBe(
      normalize(themeShadowSm),
    );
  });

  test("per-side and per-part overrides are never declared, so each falls back to its aggregate", () => {
    const fallbackOnly = [
      "--dialog-close-top",
      "--dialog-close-right",
      "--sheet-close-top",
      "--sheet-close-right",
      "--sheet-header-padding",
      "--sheet-footer-padding",
      "--tabs-line-gap",
      "--tabs-line-padding-x",
      "--tabs-line-padding-y",
      "--sheet-header-gap",
      "--sheet-footer-gap",
      "--dialog-close-icon-size",
      "--sheet-close-icon-size",
      "--form-dialog-max-height",
    ];
    for (const block of cssBlocks()) {
      for (const token of fallbackOnly) {
        expect([
          block.selector,
          token,
          block.body.includes(`${token}:`),
        ]).toEqual([block.selector, token, false]);
      }
    }
  });

  test("the sidebar inset and rail tokens ship on :root", () => {
    const sidebarDefaults: Record<string, string> = {
      "--sidebar-inset-radius": "calc(var(--radius) * 1.4)",
      "--sidebar-inset-ring-width": "var(--border-width)",
      "--sidebar-inset-ring-color": "var(--sidebar-border)",
      "--sidebar-inset-start-gap": "0px",
      "--sidebar-inset-border-width": "0px",
      "--sidebar-inset-border-color": "var(--sidebar-border)",
      "--sidebar-inset-divider-width": "0px",
      "--app-shell-inset-gap": "calc(var(--spacing) * 2)",
      "--app-shell-inset-start-gap": "calc(var(--spacing) * 2)",
      "--app-shell-inset-radius": "calc(var(--radius) * 1.4)",
      "--app-shell-inset-shadow": "0 0 #0000",
      "--app-shell-inset-ring-width": "0px",
      "--app-shell-inset-border-width": "var(--border-width)",
      "--app-shell-inset-border-color": "var(--border)",
      "--app-shell-inset-divider-width": "var(--border-width)",
      "--sidebar-rail-label-size": "0.625rem",
      "--sidebar-rail-label-leading": "1.25",
      "--sidebar-rail-icon-tile": "2rem",
    };
    for (const [token, value] of Object.entries(sidebarDefaults)) {
      expect([token, declaredValue(":root", token)]).toEqual([token, value]);
    }
    expect(declaredValue(".dark", "--sidebar-inset-ring-color")).toBe(
      "var(--sidebar-border)",
    );
    expect(declaredValue(".dark", "--sidebar-inset-border-color")).toBe(
      "var(--sidebar-border)",
    );
    expect(declaredValue(".dark", "--app-shell-inset-border-color")).toBe(
      "var(--border)",
    );
  });

  test("the sidebar inset and rail label gaps scale with density, normal on :root", () => {
    const normalSelector = ':root, [data-density="normal"]';
    expect(declaredValue(normalSelector, "--sidebar-inset-gap")).toBe("0.5rem");
    expect(declaredValue(normalSelector, "--sidebar-rail-label-gap")).toBe(
      "0.25rem",
    );
    for (const level of DENSITY_LEVELS) {
      expect(densityTokens(level).has("--sidebar-inset-gap")).toBe(true);
      expect(densityTokens(level).has("--sidebar-rail-label-gap")).toBe(true);
    }
  });

  test("the sidebar inset radius is the rounded-xl step of the radius scale", () => {
    const themeRadiusXl = /--radius-xl:([^;]+);/.exec(TOKENS_CSS)?.[1]?.trim();
    expect(themeRadiusXl).toBeDefined();
    expect(declaredValue(":root", "--sidebar-inset-radius")).toBe(
      themeRadiusXl,
    );
  });

  test("the sidebar inset shadow is shadow-sm routed through --shadow-strength", () => {
    const normalize = (value: string | undefined) =>
      value?.replace(/\s+/g, " ").trim();
    const themeShadowSm = /--shadow-sm:([^;]+);/.exec(TOKENS_CSS)?.[1];
    expect(normalize(declaredValue(":root", "--sidebar-inset-shadow"))).toBe(
      normalize(themeShadowSm),
    );
  });

  test("the tabs icon gap and size are never declared, so a :root override reaches compact subtrees", () => {
    for (const block of cssBlocks()) {
      expect([block.selector, block.body.includes("--tabs-gap:")]).toEqual([
        block.selector,
        false,
      ]);
      expect([
        block.selector,
        block.body.includes("--tabs-icon-size:"),
      ]).toEqual([block.selector, false]);
    }
  });
});

describe("prose typography", () => {
  const LAYER_START = TOKENS_CSS.indexOf("@layer components {");
  const LAYER_END = TOKENS_CSS.indexOf("\n}\n", LAYER_START);
  const LAYER_CSS = TOKENS_CSS.slice(LAYER_START, LAYER_END);
  const GAPCURSOR = "[data-prose] .ProseMirror-gapcursor::after";
  const proseRules = () =>
    cssBlocks().filter(
      (block) =>
        block.selector.startsWith("[data-prose") &&
        block.selector !== GAPCURSOR,
    );
  // Unset on purpose: the property then inherits from the surrounding text.
  const INHERIT_WHEN_UNSET = [
    "--prose-font-family",
    "--prose-heading-font-family",
    "--prose-heading-color",
  ];

  test("every rule sits in the components layer, below utilities", () => {
    expect(LAYER_START).toBeGreaterThan(-1);
    expect(proseRules().length).toBeGreaterThan(10);
    for (const rule of proseRules()) {
      expect([rule.selector, LAYER_CSS.includes(rule.body)]).toEqual([
        rule.selector,
        true,
      ]);
    }
  });

  test("the gapcursor override is unlayered, so it beats the editor's own unlayered rule", () => {
    const rule = cssBlocks().find((block) => block.selector === GAPCURSOR);
    expect(rule?.body).toContain(
      "var(--prose-gapcursor-color, var(--foreground))",
    );
    expect(LAYER_CSS.includes(GAPCURSOR)).toBe(false);
  });

  test("every prose token a rule reads is declared, has a use-site fallback, or inherits when unset", () => {
    const declared = declaredTokens((selector) => selector === ":root");
    const bodies = proseRules()
      .map((rule) => rule.body)
      .join("\n");
    const withFallback = new Set(
      [...bodies.matchAll(/var\((--prose-[\w-]+)\s*,/g)].map((m) => m[1] ?? ""),
    );
    const read = new Set(
      [...bodies.matchAll(/var\((--prose-[\w-]+)/g)].map((m) => m[1] ?? ""),
    );
    const uncovered = [...read].filter(
      (token) =>
        !declared.has(token) &&
        !withFallback.has(token) &&
        !INHERIT_WHEN_UNSET.includes(token),
    );
    expect(uncovered).toEqual([]);
  });

  test("no prose token is declared with a var() value, so each resolves where it is used", () => {
    const blocks = cssBlocks().filter(
      (block) => !block.selector.startsWith("[data-prose"),
    );
    for (const block of blocks) {
      const varBacked = [
        ...block.body.matchAll(/(--prose-[\w-]+)\s*:\s*var\(([^,)]+)/g),
      ]
        .filter(([, , inner]) => inner?.trim() !== "--font-mono")
        .map(([, token]) => token);
      expect([block.selector, varBacked]).toEqual([block.selector, []]);
    }
    expect(
      cssBlocks().find((block) => block.selector === ".dark")?.body,
    ).not.toContain("--prose-");
  });

  test("element rules skip [data-prose-ignore] subtrees (block-level spacing only touches direct children)", () => {
    const elementRules = proseRules().filter(
      (rule) =>
        rule.selector !== "[data-prose]" &&
        !rule.selector.includes("[data-prose-block]"),
    );
    for (const rule of elementRules) {
      expect([
        rule.selector,
        rule.selector.includes("[data-prose-ignore] *"),
      ]).toEqual([rule.selector, true]);
    }
  });

  test("rules use logical properties only, so they hold in RTL", () => {
    const physical =
      /(?:margin|padding|border)-(?:left|right)|text-align:\s*(?:left|right)/;
    for (const rule of proseRules()) {
      expect([rule.selector, physical.test(rule.body)]).toEqual([
        rule.selector,
        false,
      ]);
    }
  });

  test("the scope is not a flex container, so an editable root keeps a normal caret", () => {
    const root = cssBlocks().find((block) => block.selector === "[data-prose]");
    expect(root?.body).not.toMatch(/display\s*:/);
  });

  test("headings read per-level tokens that fall back to the shared heading ones", () => {
    for (const level of [1, 2, 3, 4, 5, 6]) {
      const rule = proseRules().find((block) =>
        block.selector.includes(`:where(h${level})`),
      );
      expect(rule?.body).toContain(
        `var(--prose-h${level}-font-weight, var(--prose-heading-font-weight))`,
      );
      expect(rule?.body).toContain(
        `var(--prose-h${level}-color, var(--prose-heading-color))`,
      );
    }
  });

  const ruleFor = (element: string) =>
    proseRules().find((block) => block.selector.includes(`:where(${element})`));
  const flat = (css: string | undefined) => (css ?? "").replace(/\s+/g, " ");

  test("pre falls back to CodeBlock's look: --border-width border, 16px lines at 12px, no wrapping", () => {
    const body = flat(ruleFor("pre")?.body);
    expect(body).toContain(
      "border: var(--prose-pre-border-width, var(--border-width)) solid",
    );
    expect(body).toContain(
      "line-height: var(--prose-pre-line-height, calc(1 / 0.75))",
    );
    expect(body).toContain("white-space: var(--prose-pre-white-space, pre)");
  });

  test("a pre's block gap is its parent's resolved length, not em of the smaller code font", () => {
    const registration = cssBlocks().find(
      (block) => block.selector === "@property --_prose-block-gap-length",
    );
    expect(flat(registration?.body)).toContain(
      'syntax: "<length-percentage>"; inherits: true; initial-value: 0px;',
    );
    const setter = proseRules().find((block) =>
      block.body.includes("--_prose-block-gap-length:"),
    );
    expect(setter?.selector).toBe(
      "[data-prose], [data-prose] :not(pre, [data-prose-ignore] *)",
    );
    expect(flat(setter?.body)).toContain(
      "--_prose-block-gap-length: var(--prose-block-gap);",
    );
    expect(flat(ruleFor("pre")?.body)).toContain(
      "--prose-block-gap: var(--_prose-block-gap-length);",
    );
  });

  test("code reads left to right in any direction, as an isolated run", () => {
    const pre = flat(ruleFor("pre")?.body);
    expect(pre).toContain(
      "direction: var(--prose-pre-direction, var(--prose-code-direction, ltr));",
    );
    expect(pre).toContain("unicode-bidi: isolate;");
    expect(pre).toContain("text-align: start;");
    const inline = flat(ruleFor("code")?.body);
    expect(inline).toContain("direction: var(--prose-code-direction, ltr);");
    expect(inline).toContain("unicode-bidi: isolate;");
  });

  test("rules and table cells have their own width knobs, table headers their own weight", () => {
    expect(flat(ruleFor("hr")?.body)).toContain(
      "var(--prose-hr-width, var(--border-width)) solid",
    );
    expect(flat(ruleFor("th, td")?.body)).toContain(
      "var(--prose-table-border-width, var(--border-width)) solid",
    );
    expect(flat(ruleFor("th")?.body)).toContain(
      "font-weight: var( --prose-table-header-font-weight, var(--prose-heading-font-weight) )",
    );
  });

  test("a node-selected editor node gets a themeable outline", () => {
    expect(flat(ruleFor(".ProseMirror-selectednode")?.body)).toContain(
      "outline: var( --prose-selection-outline, var(--focus-outline-width) solid var(--ring) )",
    );
  });
});

describe("prose block spacing", () => {
  const spacingSelectors = cssBlocks()
    .filter(
      (block) =>
        block.selector.startsWith("[data-prose") &&
        /margin-block-start:\s*var\(--(?:_prose-gap|prose-block-gap)/.test(
          block.body,
        ),
    )
    .map((block) => block.selector);
  const listSelectors = cssBlocks()
    .filter((block) => block.body.includes("var(--prose-list-item-gap)"))
    .map((block) => block.selector);

  // happy-dom 20 mis-evaluates complex selectors inside :where() and :not()
  // (`:where(a > b)` matches `a`), so each rule is expanded into the plain
  // selectors it is defined to mean before querying.
  function splitTop(list: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let current = "";
    for (const char of list) {
      if (char === "(") depth += 1;
      if (char === ")") depth -= 1;
      if (char === "," && depth === 0) {
        parts.push(current.trim());
        current = "";
      } else {
        current += char;
      }
    }
    return [...parts, current.trim()];
  }

  const TRAILING_NOT = /:not\(((?:[^()]|\([^()]*\))*)\)$/;
  const WHERE = /:where\(((?:[^()]|\([^()]*\))*)\)/;

  function expand(selector: string): { base: string[]; exclude: string[] } {
    let rest = selector;
    let exclude: string[] = [];
    const not = TRAILING_NOT.exec(rest);
    if (not?.[1]?.includes("[data-prose-ignore]")) {
      exclude = splitTop(not[1]);
      rest = rest.slice(0, not.index);
    }
    const where = WHERE.exec(rest);
    if (where === null) return { base: [rest], exclude };
    const before = rest.slice(0, where.index);
    const after = rest.slice(where.index + where[0].length);
    const base = splitTop(where[1] ?? "").map(
      (alt) => `${before}${alt}${after}`,
    );
    return { base, exclude };
  }

  function excluded(element: Element, exclude: string[]): boolean {
    return exclude.some((part) => {
      if (part.endsWith(" *")) {
        return element.parentElement?.closest(part.slice(0, -2)) != null;
      }
      return element.matches(part);
    });
  }

  function spaced(root: Element, selectors: string[]): string[] {
    const hits = new Set<Element>();
    for (const selector of selectors.flatMap(splitTop)) {
      const { base, exclude } = expand(selector);
      for (const plain of base) {
        for (const element of root.querySelectorAll(plain)) {
          if (!excluded(element, exclude)) hits.add(element);
        }
      }
    }
    return [...root.querySelectorAll("[data-id]")]
      .filter((element) => hits.has(element))
      .map((element) => element.getAttribute("data-id") ?? "");
  }

  function mount(html: string): Element {
    const host = document.createElement("div");
    host.innerHTML = html;
    return host;
  }

  test("streamed blocks in transparent wrappers space every block but the first", () => {
    const root = mount(`
      <div data-prose><div class="contents">
        <div data-prose-block><p data-id="p1">a</p></div>
        <div data-prose-block></div>
        <div data-prose-block><h2 data-id="h2">b</h2></div>
        <div data-prose-block><div data-prose-ignore data-id="code"><pre data-id="inner">x</pre></div></div>
        <div data-prose-block><p data-id="p2">c</p><p data-id="p3">d</p></div>
      </div></div>`);
    expect(spaced(root, spacingSelectors)).toEqual(["h2", "code", "p2", "p3"]);
  });

  test("a leading empty wrapper does not space the first real block", () => {
    const root = mount(`
      <div data-prose><div class="contents">
        <div data-prose-block></div>
        <div data-prose-block><p data-id="first">a</p></div>
      </div></div>`);
    expect(spaced(root, spacingSelectors)).toEqual([]);
  });

  test("an editor's plain nested DOM spaces the same way", () => {
    const root = mount(`
      <div data-prose class="ProseMirror" contenteditable="true">
        <p data-id="p1">a</p>
        <h2 data-id="h2">b</h2>
        <ul data-id="ul"><li data-id="li1"><p data-id="lp1">x</p><ul data-id="nested"><li data-id="n1"><p>y</p></li></ul></li><li data-id="li2"><p data-id="lp2">z</p></li></ul>
        <blockquote data-id="bq"><p data-id="q1">q</p><p data-id="q2">r</p></blockquote>
      </div>`);
    expect(spaced(root, spacingSelectors)).toEqual(["h2", "ul", "bq", "q2"]);
    expect(spaced(root, listSelectors)).toEqual(["nested", "li2"]);
  });

  test("each heading level adds its own gap, falling back to --prose-heading-gap", () => {
    for (const level of [1, 2, 3, 4, 5, 6]) {
      const rule = cssBlocks().find(
        (block) =>
          block.selector.includes(`:where(h${level})`) &&
          block.body.includes("--_prose-gap:"),
      );
      expect(rule?.body.replace(/\s+/g, " ")).toContain(
        `calc( var(--prose-block-gap) + var(--prose-h${level}-gap, var(--prose-heading-gap)) )`,
      );
    }
  });

  // Tiptap 3.31 TaskItem: the node view (live editor) renders li[data-checked]
  // without data-type; getHTML() adds data-type="taskItem".
  const TIPTAP_TASKS_LIVE = `
    <div data-prose class="ProseMirror" contenteditable="true">
      <ul data-type="taskList" data-id="list">
        <li data-checked="false" data-id="t1"><label contenteditable="false" data-id="label"><input type="checkbox" data-id="box"><span>Task</span></label><div data-id="body"><p data-id="tp1">one</p><p data-id="tp2">two</p><ul data-type="taskList" data-id="nested"><li data-checked="true" data-id="n1"><label><input type="checkbox"></label><div><p>n</p></div></li></ul></div></li>
        <li data-checked="true" data-id="t2"><label><input type="checkbox"><span></span></label><div><p>three</p></div></li>
      </ul>
    </div>`;
  const TIPTAP_TASKS_HTML = `
    <div data-prose>
      <ul data-type="taskList"><li data-checked="false" data-type="taskItem" data-id="t1"><label data-id="label"><input type="checkbox" data-id="box"><span></span></label><div data-id="body"><p>one</p></div></li></ul>
    </div>`;
  const GFM_TASKS = `
    <div data-prose>
      <ul class="contains-task-list" data-id="list">
        <li class="task-list-item" data-id="g1"><input type="checkbox" disabled data-id="box"> a</li>
        <li class="task-list-item" data-id="g2"><p data-id="gp1"><input type="checkbox" disabled> b</p><p data-id="gp2">c</p></li>
      </ul>
    </div>`;
  const rulesDeclaring = (declaration: RegExp) =>
    cssBlocks()
      .filter(
        (block) =>
          block.selector.startsWith("[data-prose") &&
          declaration.test(block.body),
      )
      .map((block) => block.selector);

  test("an editor task item spaces the blocks inside its body, not the body itself", () => {
    const root = mount(TIPTAP_TASKS_LIVE);
    expect(spaced(root, spacingSelectors)).toEqual(["tp2"]);
    expect(spaced(root, listSelectors)).toEqual(["nested", "t2"]);
  });

  test("an editor task item is a row: checkbox label, then a growing body", () => {
    const row = rulesDeclaring(/display:\s*flex;\s*align-items:\s*flex-start/);
    const label = rulesDeclaring(/block-size:\s*1lh/);
    const body = rulesDeclaring(/flex:\s*auto/);
    for (const html of [TIPTAP_TASKS_LIVE, TIPTAP_TASKS_HTML]) {
      const root = mount(html);
      expect(spaced(root, row)).toContain("t1");
      expect(spaced(root, label)).toEqual(["label"]);
      expect(spaced(root, body)).toEqual(["body"]);
    }
    const gap = cssBlocks().find((block) => row.includes(block.selector));
    expect(gap?.body).toContain("gap: var(--prose-task-gap, 0.5em)");
  });

  test("the checkbox knobs reach both task lists and default to the browser's own", () => {
    const rule = cssBlocks().find((block) =>
      block.body.includes("--prose-task-checkbox-size"),
    );
    expect(rule?.body).toContain(
      "inline-size: var(--prose-task-checkbox-size, auto)",
    );
    expect(rule?.body).toContain(
      "accent-color: var(--prose-task-accent, auto)",
    );
    for (const html of [TIPTAP_TASKS_LIVE, GFM_TASKS]) {
      expect(spaced(mount(html), [rule?.selector ?? ":not(*)"])).toContain(
        "box",
      );
    }
  });

  test("a streamed GFM task list keeps its plain list layout", () => {
    const root = mount(GFM_TASKS);
    const taskOnly = [
      ...rulesDeclaring(/display:\s*flex/),
      ...rulesDeclaring(/block-size:\s*1lh/),
      ...rulesDeclaring(/flex:\s*auto/),
      ...rulesDeclaring(/margin:\s*0;/),
    ];
    expect(spaced(root, taskOnly)).toEqual([]);
    expect(spaced(root, spacingSelectors)).toEqual(["gp2"]);
    expect(spaced(root, listSelectors)).toEqual(["g2"]);
  });

  test("editor and streamed task lists both drop their bullets", () => {
    const rule = cssBlocks().find((block) =>
      block.body.includes("list-style-type: none"),
    );
    const root = mount(`
      <div data-prose>
        <ul data-type="taskList" data-id="tiptap"><li>a</li></ul>
        <ul class="contains-task-list" data-id="gfm"><li>b</li></ul>
        <ul data-id="plain"><li>c</li></ul>
      </div>`);
    expect(spaced(root, [rule?.selector ?? ":not(*)"])).toEqual([
      "tiptap",
      "gfm",
    ]);
  });
});

describe("scanner safety", () => {
  /**
   * Tailwind extracts whole candidates from file text, so a class built at
   * runtime is never generated and silently does nothing. Every class string
   * has to survive into the bundle verbatim.
   */
  test("every class string appears literally in the source", () => {
    const notLiteral = CONTROL_CLASS_STRINGS.filter(
      (classString) => !TOKENS_TS.includes(`"${classString}"`),
    );
    expect(notLiteral).toEqual([]);
  });

  /**
   * These literals live in @anbase/ui/dist, which a consumer's own @source
   * lines do not usually cover. Without an @source inline() entry a control
   * resolves its colours and still renders with no height, padding, font size
   * or radius - silently. Verified: dropping the entry makes every one of
   * them vanish from the compiled CSS.
   */
  test("every class string is safelisted by an @source inline entry", () => {
    const unsafelisted = [
      ...CONTROL_CLASS_STRINGS,
      ...Object.values(BORDER_WIDTH_CLASSES),
      ...Object.values(RING_WIDTH_CLASSES),
      ...Object.values(FOCUS_BORDER_CLASSES),
      FOCUS_OUTLINE_CLASS,
      ...Object.values(SEPARATOR_THICKNESS_CLASSES),
      ...Object.values(DISABLED_OPACITY_CLASSES),
      RING_OFFSET_CLASS,
    ]
      .flatMap((classString) => classString.split(" "))
      .filter((utility) => !SAFELISTED.has(utility));
    expect(unsafelisted).toEqual([]);
  });

  test("font sizing uses the bracket form the shorthand cannot express", () => {
    for (const classString of Object.values(CONTROL_FONT_CLASSES)) {
      expect(classString).toStartWith("text-[length:var(");
    }
  });
});

describe("global theme knobs", () => {
  test("every shadow step routes its alpha through --shadow-strength", () => {
    const theme = cssBlocks().find((block) =>
      block.selector.includes("@theme"),
    );
    expect(theme).toBeDefined();
    for (const step of SHADOW_SCALE) {
      const declaration = new RegExp(`--shadow-${step}:([^;]*);`, "s").exec(
        theme?.body ?? "",
      );
      expect(declaration?.[1]).toInclude("var(--shadow-strength)");
    }
  });

  test("ships flat: shadows, rings and ring offsets all default to 0", () => {
    const root = cssBlocks().find((block) => block.selector === ":root");
    for (const knob of [
      "--shadow-strength",
      "--ring-width",
      "--ring-offset-width",
    ]) {
      const declaration = new RegExp(`${knob}:\\s*([^;]*);`).exec(
        root?.body ?? "",
      );
      expect(declaration?.[1]?.trim()).toBe("0");
    }
  });

  test("--input-bg is declared in both palettes, not inherited", () => {
    // A custom property holding a var() reference is substituted at
    // computed-value time, so a .dark on a wrapper would otherwise inherit
    // the light --background that :root already resolved.
    for (const selector of [":root", ".dark"]) {
      const block = cssBlocks().find((b) => b.selector === selector);
      expect(block?.body ?? "").toInclude("--input-bg:");
    }
  });

  test("--overlay is declared in both palettes, not inherited", () => {
    for (const selector of [":root", ".dark"]) {
      const block = cssBlocks().find((b) => b.selector === selector);
      expect(block?.body ?? "").toInclude("--overlay:");
    }
  });

  test("--overlay is mapped to a Tailwind color", () => {
    const theme = cssBlocks().find((block) =>
      block.selector.includes("@theme"),
    );
    expect(theme?.body ?? "").toInclude("--color-overlay: var(--overlay)");
  });

  test("a zeroed ring still leaves a focus indicator on every trigger", () => {
    for (const trigger of FOCUS_TRIGGERS) {
      expect(FOCUS_BORDER_CLASSES[trigger]).toInclude("border-ring");
    }
  });

  test("every radius step is derived from --radius", () => {
    const theme = cssBlocks().find((block) =>
      block.selector.includes("@theme"),
    );
    for (const step of RADIUS_SCALE) {
      const declaration = new RegExp(`--radius-${step}:([^;]*);`).exec(
        theme?.body ?? "",
      );
      expect(declaration?.[1]).toInclude("var(--radius)");
    }
  });
});

type Rgb = [number, number, number];

/**
 * Ottosson OKLab -> linear sRGB (bottosson.github.io/posts/oklab/), used to
 * compute WCAG relative luminance against what a browser actually paints
 * (gamut-clamped), not the raw OKLCH value.
 */
function oklchToLinearSrgb(l: number, c: number, hDeg: number): Rgb {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const [ll, mm, ss] = [l_ ** 3, m_ ** 3, s_ ** 3];
  return [
    4.0767416621 * ll - 3.3077115913 * mm + 0.2309699292 * ss,
    -1.2684380046 * ll + 2.6097574011 * mm - 0.3413193965 * ss,
    -0.0041960863 * ll - 0.7034186147 * mm + 1.707614701 * ss,
  ];
}

const clampChannel = (channel: number) => Math.min(1, Math.max(0, channel));

/** WCAG relative luminance (w3.org/TR/WCAG22/#dfn-relative-luminance). */
function relativeLuminance([r, g, b]: Rgb): number {
  return (
    0.2126 * clampChannel(r) +
    0.7152 * clampChannel(g) +
    0.0722 * clampChannel(b)
  );
}

function contrastRatio(a: Rgb, b: Rgb): number {
  const [lumA, lumB] = [relativeLuminance(a), relativeLuminance(b)];
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

function lightPaletteTokens(): Record<string, Rgb> {
  const root = cssBlocks().find((block) => block.selector === ":root");
  const tokens: Record<string, Rgb> = {};
  for (const match of (root?.body ?? "").matchAll(
    /(--[\w-]+):\s*oklch\(([\d.]+)\s+([\d.]+)\s+([\d.]+)\)/g,
  )) {
    tokens[match[1] ?? ""] = oklchToLinearSrgb(
      Number(match[2]),
      Number(match[3]),
      Number(match[4]),
    );
  }
  return tokens;
}

const BLACK: Rgb = [0, 0, 0];

describe("WCAG 2.2 contrast (light palette)", () => {
  const tokens = lightPaletteTokens();

  test("--ring meets the 3:1 non-text minimum for a focus indicator (SC 1.4.11)", () => {
    expect(
      contrastRatio(tokens["--ring"] ?? BLACK, tokens["--background"] ?? BLACK),
    ).toBeGreaterThanOrEqual(3);
  });

  test("--primary-text is readable as text on --background (SC 1.4.3)", () => {
    // --primary itself is a fill, not a text colour: the brand green carries
    // dark text at 9.34:1 but is only 2.12:1 against --background. Green text
    // and green icons read from --primary-text instead.
    expect(
      contrastRatio(
        tokens["--primary-text"] ?? BLACK,
        tokens["--background"] ?? BLACK,
      ),
    ).toBeGreaterThanOrEqual(4.5);
  });

  test("--primary-foreground on --primary meets the 4.5:1 text minimum (SC 1.4.3)", () => {
    expect(
      contrastRatio(
        tokens["--primary-foreground"] ?? BLACK,
        tokens["--primary"] ?? BLACK,
      ),
    ).toBeGreaterThanOrEqual(4.5);
  });

  test.each(["destructive", "success", "warning", "info"])(
    "--%s as text on --background meets the 4.5:1 text minimum (SC 1.4.3)",
    (role) => {
      expect(
        contrastRatio(
          tokens[`--${role}`] ?? BLACK,
          tokens["--background"] ?? BLACK,
        ),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );

  test.each(["destructive", "success", "warning", "info"])(
    "--%s-foreground on --%s meets the 4.5:1 text minimum (SC 1.4.3)",
    (role) => {
      expect(
        contrastRatio(
          tokens[`--${role}-foreground`] ?? BLACK,
          tokens[`--${role}`] ?? BLACK,
        ),
      ).toBeGreaterThanOrEqual(4.5);
    },
  );
});
