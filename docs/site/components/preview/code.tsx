import { highlight } from "fumadocs-core/highlight";
import { CodeTabs, type Panel } from "./code-tabs";
import { PEERS } from "./data";
import { PREVIEWS } from "./demo-of";
import { SNIPPETS } from "./snippets";

const c = (scope: string[], foreground: string, fontStyle?: string) => ({
  scope,
  settings: { foreground, fontStyle },
});
const theme = {
  name: "anbase",
  type: "dark" as const,
  colors: {
    "editor.foreground": "var(--c-fg)",
    "editor.background": "transparent",
  },
  settings: [
    { settings: { foreground: "var(--c-fg)" } },
    c(["comment", "punctuation.definition.comment"], "var(--c-com)"),
    c(
      [
        "string",
        "string.quoted",
        "punctuation.definition.string",
        "constant.other.symbol",
      ],
      "var(--c-str)",
    ),
    c(
      [
        "keyword",
        "storage",
        "storage.type",
        "keyword.control",
        "punctuation.definition.template-expression",
      ],
      "var(--c-key)",
    ),
    c(
      [
        "entity.name.function",
        "support.function",
        "meta.function-call entity.name.function",
      ],
      "var(--c-fn)",
    ),
    c(
      ["constant.numeric", "constant.language", "support.constant"],
      "var(--c-num)",
    ),
    c(
      [
        "entity.name.type",
        "entity.name.class",
        "support.class",
        "support.type",
        "entity.name.tag",
      ],
      "var(--c-type)",
    ),
    c(
      [
        "entity.other.attribute-name",
        "support.type.property-name",
        "meta.object-literal.key",
        "variable.parameter",
      ],
      "var(--c-prop)",
    ),
    c(["punctuation", "keyword.operator", "meta.brace"], "var(--c-pun)"),
  ],
};
export async function hl(code: string, lang: string) {
  return highlight(code, {
    lang,
    theme,
    components: {
      pre: (p) => <pre {...p} style={undefined} className="code-pre" />,
    },
  } as Parameters<typeof highlight>[1]);
}
export async function panels(id: string): Promise<Panel[]> {
  const preview = PREVIEWS[id];
  const files = SNIPPETS[id] ?? [];
  const out: Panel[] = [];
  if (preview) out.push({ label: "Preview", kind: "preview", node: preview });
  for (const f of files) {
    if (f.output)
      out.push({
        label: f.file,
        kind: "output",
        node: <pre className="code-pre">{f.code}</pre>,
        code: f.code,
      });
    else
      out.push({
        label: f.file,
        code: f.code,
        node: await hl(f.code, f.lang ?? "tsx"),
      });
  }
  return out;
}
export async function Block({ id }: { id: string }) {
  const items = await panels(id);
  if (items.length === 0) return <Install id={id} />;
  return <CodeTabs items={items} />;
}
export async function Code({
  files,
  lang = "tsx",
}: {
  files: { file: string; code: string; lang?: string }[];
  lang?: string;
}) {
  return (
    <CodeTabs
      items={
        await Promise.all(
          files.map(async (f) => ({
            label: f.file,
            code: f.code,
            node: await hl(f.code, f.lang ?? lang),
          })),
        )
      }
    />
  );
}
export function Install({ id }: { id: string }) {
  const names = [id, ...(PEERS[id] ?? [])].map((x) => `@anbase/${x}`).join(" ");
  return (
    <Code
      files={[
        { file: "bun", code: `bun add ${names}`, lang: "bash" },
        { file: "npm", code: `npm install ${names}`, lang: "bash" },
      ]}
    />
  );
}
