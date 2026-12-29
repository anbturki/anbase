const color = (scope: string[], name: string) => ({
  scope,
  settings: { foreground: `var(--code-${name})` },
});

/** Every colour is a variable of the site's theme, so one set serves light and dark. */
export const CODE_THEME = {
  name: "anbase",
  type: "light" as const,
  colors: {
    "editor.foreground": "var(--code-text)",
    "editor.background": "transparent",
  },
  settings: [
    { settings: { foreground: "var(--code-text)" } },
    color(["comment", "punctuation.definition.comment"], "comment"),
    color(["string", "punctuation.definition.string"], "string"),
    color(["keyword", "storage", "storage.type"], "keyword"),
    color(["entity.name.function", "support.function"], "function"),
    color(["constant.numeric", "constant.language"], "number"),
    color(["entity.name.type", "support.class", "entity.name.tag"], "type"),
    color(["punctuation", "keyword.operator", "meta.brace"], "punctuation"),
  ],
};
