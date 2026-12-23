---
name: anbase-block-editor
description: Use `@anbase/block-editor` for a block editor in React - `BlockEditor` on Tiptap with a slash menu for blocks (paragraph, headings 1-3, bullet and numbered lists, quote, code, divider), typed inline mentions from any number of sources (each with its own trigger, async search and a live `resolve` that shows missing or loading references), links held to the same protocol policy as the Markdown renderer, RTL-safe typography shared with `@anbase/components/markdown` through `[data-prose]`, and pure `toMarkdown`/`fromMarkdown` conversions with a consumer-defined mention token format that no text, code, link href, link title or code block language in the document can forge through a round trip. Load when a project needs rich text instead of a textarea (agent instructions that mention tools, CMS content, notes), a slash command menu, @-mentions, or a Markdown bridge for editor JSON - import it, never hand-roll a Tiptap setup, a suggestion popup or a mention serializer in a project.
---

# @anbase/block-editor

A block editor with a slash menu and typed mentions, on Tiptap 3. The stored
value is the editor's JSON document (`EditorDocument`); Markdown is a separate,
pure conversion (`toMarkdown`/`fromMarkdown`) with a mention token format you
choose. Typography is not the editor's own: it sets `data-prose` on the
editable element, so text reads exactly as the same content rendered by
`@anbase/components/markdown`.

See the `anbase` skill for how to install it and how to propose changes.

## When to use it

- A field where people write structured text: headings, lists, quotes,
  code, dividers, links, and references to things in your app (tools,
  documents, people) that must stay connected by id.
- Not for rendering untrusted text (a chat reply): use `Markdown` from
  `@anbase/components/markdown`, which sanitises. Not for a one-line input:
  use `Input`/`Textarea`.
- Out of scope: real-time collaboration, comments, version history, AI
  writing assist, DOCX/PDF export, a formatting toolbar. Formatting comes from
  Markdown shortcuts (`**bold**`, `# ` at line start, `- `, `> `, three
  backticks) and the usual keyboard shortcuts (Mod-B, Mod-I, Mod-E for code).

## Install

```sh
bun add @anbase/block-editor
```

The Tiptap packages come with it, pinned to one exact version (every
`@tiptap/*` package requires the others at exactly its own version, so a
second copy at another version breaks the editor at runtime). Do not add
`@tiptap/*` to your own `package.json` unless it is the same exact version
`@anbase/block-editor` pins. `react`, `react-dom` and `lucide-react` are peers.

Add the package to your global stylesheet next to the other anbase packages,
or every editor class compiles to nothing (Tailwind v4 does not scan
`node_modules`):

```css
@import "tailwindcss";
@import "@anbase/ui/tokens.css";

@source "../../node_modules/@anbase/components/dist";
@source "../../node_modules/@anbase/block-editor/dist";
```

The path is relative to the stylesheet: adjust `../..` to where your
stylesheet sits, and keep it a real relative path, never a bare package name.

## Usage

```tsx
"use client";
import {
  BlockEditor,
  type EditorDocument,
  type MentionSource,
} from "@anbase/block-editor";

const toolSource: MentionSource = {
  kind: "tool",
  trigger: "@",
  search: async (query, { signal }) => {
    const res = await fetch(`/tools?q=${encodeURIComponent(query)}`, { signal });
    return (await res.json()) as { id: string; label: string }[];
  },
  // undefined = the referenced tool no longer exists (a "missing" chip)
  resolve: (id) => toolsById.get(id),
  // false while the catalogue loads: unknown ids show "loading", not "missing"
  ready: toolsLoaded,
};

export function InstructionsField({ value, onChange }: {
  value: EditorDocument;
  onChange: (doc: EditorDocument) => void;
}) {
  return (
    <div className="flex h-full min-h-0 flex-col">
      <BlockEditor
        value={value}
        onChange={onChange}
        mentionSources={[toolSource]}
        labels={{ editor: "Instructions" }}
      />
    </div>
  );
}
```

Converting for storage or for an LLM prompt, on the server or the client:

```ts
import { fromMarkdown, toMarkdown } from "@anbase/block-editor";

toMarkdown(doc);                 // 'Use [tool id="search"] first'
fromMarkdown('Use [tool id="search"] first'); // the same EditorDocument
```

Both run without a DOM. Pass the same `blocks`/`marks` you give the editor as
the third argument so a document is narrowed to the same schema.

## `BlockEditor` props

Every default lives in `DEFAULT_BLOCK_EDITOR_OPTIONS` and
`DEFAULT_BLOCK_EDITOR_LABELS`.

| Prop | Type | Default | Effect |
|---|---|---|---|
| `value` | `EditorDocument` | - | Controlled document. A `value` equal (by content, so a clone or a server copy counts) to any document the editor emitted that you have not passed back yet is an echo and never replaces the content, even when it is older than the latest typing. Any other document replaces the content, keeping the cursor where it was, unless a local change is still waiting for `changeDebounceMs`: then the local change wins and is emitted as usual |
| `defaultValue` | `EditorDocument` | empty | Uncontrolled starting document |
| `onChange` | `(doc: EditorDocument) => void` | - | Called with the whole document after typing settles |
| `changeDebounceMs` | `number` | `150` | Delay before `onChange`; a pending change is flushed on blur, on unmount and when the editor is recreated (a changed `blocks`, `marks`, link option, `extensions` or suggestion wiring). `0` emits on every change |
| `readOnly` | `boolean` | `false` | Not editable, no menus; toggling it keeps the same editor instance |
| `autoFocus` | `boolean` | `false` | Focus on mount |
| `dir` | `TextDirection` (`"auto" \| "ltr" \| "rtl"`) | `"auto"` | `auto` gives every block its own direction from its text (Arabic and English paragraphs in one document), like the Markdown renderer. Never written into the document. Code blocks and inline code stay LTR in every mode (the shared `[data-prose]` rules; `--prose-pre-direction` / `--prose-code-direction` change it) |
| `blocks` | `readonly BlockKind[]` (`BLOCK_KINDS`) | all nine | Block kinds in the schema and the slash menu. A kind left out is not in the schema at all. `paragraph` is always in the schema; leaving it out only drops its slash item |
| `marks` | `readonly InlineMark[]` (`INLINE_MARKS`: bold, italic, strike, code, link) | all | Inline marks in the schema. Underline is never offered: Markdown cannot write it |
| `slash` | `boolean` | `true` | The slash menu |
| `slashTrigger` | `string` | `"/"` | What opens it (after a space or at the start of a line) |
| `slashItems` | `SlashItemsProp`: `readonly SlashItem[]` or `(defaults: SlashItem[]) => readonly SlashItem[]` | one per block in `blocks` | Replace or extend the menu. The function form receives the default items |
| `mentionSources` | `readonly MentionSource[]` | `[]` | One entry per mention kind. Pass a new source object (or new `resolve`) when its data changes: chips re-render from it |
| `mentionDebounceMs` / `mentionMinQueryLength` | `number` | `0` / `0` | Defaults for every source's `debounceMs` / `minQueryLength` |
| `suggestionPlacement` | `SuggestionPlacement` (`SUGGESTION_PLACEMENTS`) | `"bottom-start"` | Where the menu opens relative to the caret; flips when there is no room |
| `suggestionOffset` | `number` (px) | `4` | Gap between caret and menu |
| `suggestionContainer` | `HTMLElement \| string` | `document.body` | Where the menu is mounted; pass the dialog element when the editor sits in a modal |
| `suggestionMiddleware` | Floating UI `Middleware[]` | - | Extra positioning middleware (`size`, `shift`). Memoize it: a new array recreates the editor |
| `suggestionClassName` | `string` | - | Merged onto the menu surface |
| `suggestionClassNames` | `{ item?, groupLabel?, status? }` (`SuggestionMenuClassNames`) | - | Merged through `cn` onto each option (`data-slot="suggestion-item"`), each group heading (`suggestion-group-label`) and the loading/empty/error line (`suggestion-status`) |
| `suggestionLayerClassName` | `string` | `"z-50"` (`DEFAULT_BLOCK_EDITOR_OPTIONS.suggestionLayerClassName`) | Replaces the class on the floating layer the menu is mounted in: its stacking level. Raise it (`"z-[60]"`) when the editor sits in something above `z-50`. The layer also takes the editor's resolved `dir`, so `-start`/`-end` placements follow an RTL editor on an LTR page |
| `renderSuggestionItem` | `(item: SuggestionMenuItem, state: { active, index }) => ReactNode` | label + description | Draw each option yourself. `item.type` is `"slash"` (with the `SlashItem`) or `"mention"` (with `kind` and the `MentionItem`) |
| `renderMention` | `(props: MentionRenderProps) => ReactNode` | trigger + label + hidden status | Draw each chip's content yourself; `props` carries `kind`, `id`, `label`, `state` and `trigger` |
| `mentionClassName` | `string \| (props: MentionRenderProps) => string` (`MentionClassName`) | - | Merged onto every chip; the function form gets the chip's `kind`, `id`, `label`, `state` and `trigger`. A source's own `className` is merged after it |
| `linkProtocols` | `readonly string[]` | `["http", "https", "mailto"]` (the Markdown renderer's) | Link schemes kept. Anything else - `javascript:`, `data:`, `vbscript:`, and also `ftp:`, `tel:`, `sms:` that Tiptap's own check allows - loses its link on paste, on load and in `fromMarkdown` |
| `relativeLinks` | `boolean` | `false` | Keep same-origin `/path`, `./path` and `../path` links. A path a browser resolves to another host (`/\evil.test`, `/<tab>/evil.test`, leading spaces) is dropped even when this is on |
| `linkRel` / `linkTarget` | `string` | `"noopener noreferrer nofollow"` / `"_blank"` | Attributes on every link. `linkRel` also sets the window features of a link opened by click: `noopener` unless it says `opener`, and an explicit `noopener` or `noreferrer` wins over `opener` (`"opener noopener"` still opens with `noopener`) |
| `openLinksOnClick` | `boolean` | `false` | A primary click on a link opens it through `onOpenLink`, while editing and in `readOnly` (where it replaces the browser following the anchor). Only hrefs allowed by `linkProtocols`/`relativeLinks` open; any other click on a link is swallowed. Off: the editor does nothing with the click |
| `onOpenLink` | `(url: string, target: string) => void` (`BlockEditorOpenLink`) | `window.open(url, target, windowFeatures(linkRel))` | How a clicked link opens when `openLinksOnClick` is on; `target` is `linkTarget`. Route it through your router or a confirm dialog. Same shape as the Markdown renderer's `onOpenLink` |
| `maxDepth` | `number` | `100` (`DEFAULT_BLOCK_EDITOR_OPTIONS.maxDepth`) | Deepest nesting kept when a document is loaded. Anything below it (a quote in a quote in a quote ...) becomes plain text in its parent, so a hostile or corrupt document cannot overflow the stack. Keep it modest: normalization recurses once per level |
| `extensions` | Tiptap `Extensions` | - | Appended after anbase's. Memoize it: a new array recreates the editor. Their node and mark types survive `value`/`defaultValue` and every reload: the editor normalizes against its own schema, so a type your extension defines is kept (with its attributes) and one nothing defines becomes its text |
| `onReady` | `(editor: Editor) => void` | - | The Tiptap editor once it exists |
| `labels` | `BlockEditorLabelsInput` | `DEFAULT_BLOCK_EDITOR_LABELS` | Every string, each key falling back separately (see below) |
| `variant` | `FieldVariant` (`outline` / `filled` / `ghost`) | `"outline"` | The same field look as `Textarea`; `ghost` for a borderless panel. Focus is shown with `focus-within` on the root (focus sits on the editable inside it): `outline`/`filled` recolour the border to `--ring` and draw a `--ring-width` ring (0 by default); `ghost` shows the `--input` border and stays transparent, so hovering an editor that is being typed in never tints it with `--accent` (hover still tints an idle `ghost` editor, like `Textarea`). The per-variant focus classes are exported as `BLOCK_EDITOR_VARIANT_FOCUS_CLASSES` |
| `rounded` | `Rounded` | `"lg"` | Corner radius on the shared scale |
| `className`, `...props` | `ComponentProps<"div">` | - | The root; it fills its parent (`h-full flex-col`) and the content scrolls inside |
| `contentClassName` | `string` | - | Merged onto the editable element |
| `contentProps` | `BlockEditorContentProps` | - | Attributes on the editable (`role="textbox"`) element: `id`, `lang`, `title`, `spellcheck`, `data-*` and every `aria-*` except the ones the editor owns (`BLOCK_EDITOR_OWNED_ARIA`: `aria-activedescendant`, `aria-autocomplete`, `aria-controls`, `aria-haspopup`, `aria-label`, `aria-multiline`, `aria-readonly`). Use it to wire a form field: `aria-labelledby`, `aria-describedby`, `aria-invalid`, `aria-required`. `aria-labelledby` replaces the default `aria-label`; `role`, `dir`, `class` and `data-prose` are always the editor's |
| `scrollerClassName` | `string` | - | Merged through `cn` onto the scrolling wrapper around the editable (default `min-h-0 flex-1 overflow-auto`), e.g. `overflow-visible` to let the page scroll instead |

Naming the editor from a form label:

```tsx
<label id="notes-label">Notes</label>
<BlockEditor
  value={doc}
  onChange={setDoc}
  contentProps={{
    "aria-labelledby": "notes-label",
    "aria-describedby": "notes-help",
    "aria-invalid": Boolean(error),
  }}
/>
<p id="notes-help">Type / for blocks</p>
```

### Labels

| Key | Default |
|---|---|
| `editor` | `"Editor"` (the editable element's accessible name) |
| `placeholder(slashTrigger)` | `"Write something, or type / for blocks"`; `"Write something"` with the slash menu off |
| `blocks.<kind>.title` / `.description` | `Text`, `Heading 1`...`Heading 3`, `Bulleted list`, `Numbered list`, `Quote`, `Code`, `Divider`, each with a short description; override one field of one kind |
| `slashMenu` | `"Blocks"` (the slash listbox's name) |
| `mentionMenu(kind)` | `"Mention <kind>"` |
| `noResults` / `loading` | `"No results"` / `"Loading"` |
| `suggestionError` | `"Could not load results"`, shown instead of `noResults` when a source's `search` throws or rejects; the status line gets `data-error` |
| `missingMention({ kind, id, label })` / `pendingMention({ kind, id, label })` | `" (missing)"` / `" (loading)"`: the whole visually hidden text read after the chip, separator and brackets included. `label` is what the chip shows (resolved or stored label, else the id). Return e.g. `"، مفقود"` or `" - deleted"`; nothing is added around it |

## Mentions

```ts
interface MentionSource {
  kind: string;          // your vocabulary: "tool", "document", "person"
  trigger: string;       // "@", "#", ...; unique, never the slash trigger
  search(query, { signal }): MentionItem[] | Promise<MentionItem[]>;
  resolve?(id): { label: string } | undefined;
  ready?: boolean;       // default true
  minQueryLength?: number;
  debounceMs?: number;
  className?: string;    // this kind's chips, merged after mentionClassName
}
```

A mention is stored as `{ type: "mention", attrs: { kind, id, label,
mentionSuggestionChar } }`; `label` is the label at insert time. Each chip
shows one of three states (`data-state`, `MENTION_STATES`):

| State | When | Looks |
|---|---|---|
| `resolved` | `resolve(id)` returned a label (shown instead of the stored one), or the source has no `resolve` (stored label shown) | tinted chip |
| `missing` | `resolve(id)` returned `undefined` while `ready` is not `false`, or no source has that kind | dashed border, struck through, hidden "(missing)" |
| `pending` | `resolve(id)` returned `undefined` while `ready` is `false` | muted, pulsing (not under `prefers-reduced-motion`), hidden "(loading)" |

Chips are `span[data-slot="mention"][data-kind][data-state][dir="auto"]`.
`dir="auto"` gives each chip the direction of its own label and isolates it
from the surrounding text (the browser's default style gives every
`[dir=auto]` element `unicode-bidi: isolate`), so the trigger always sits at
the start of the label: `@Web search` inside an RTL paragraph, never
`Web search@`, and an Arabic label reads `@` then the label from the right.
It is on the chip element, so it applies to `renderMention` output too.

A chip's trigger comes from the live source for its kind, so a mention
loaded from Markdown (which stores only `kind` and `id`) shows `#FAQ` for a
`"#"` source. The stored `mentionSuggestionChar` is used only when no source
has that kind; Tiptap fills it with `"@"` for any mention loaded without one.

A `search` that throws or rejects shows `labels.suggestionError` in the
menu instead of `noResults` until the next query starts loading. An aborted
search (the user kept typing) is not an error.

Pasted HTML (`span[data-type="mention"][data-kind]`, what another editor
copies) becomes a mention only when its kind has a source in
`mentionSources`; any other kind stays text. `fromMarkdown` creates mentions
only from the token format, never from HTML in the Markdown.

A mention's HTML (what `editor.getHTML()` returns and what a copy puts on
the clipboard) is `<span data-type="mention" data-kind="..." dir="auto">`,
bidi-isolated like the chip, so the trigger stays in front of the label in
right-to-left text.

## Markdown and the mention format

`toMarkdown(doc, mentions?, options?)` and `fromMarkdown(markdown, mentions?,
options?)`, `options` (`MarkdownConversionOptions`) = `{ blocks?, marks?,
linkProtocols?, relativeLinks?, mentionKinds?, maxDepth?, maxMarkdownLength?,
maxMarkdownNesting?, maxMarkdownInlineCost?, maxMarkdownListItemCost?,
maxMarkdownBlocks?, maxMarkdownTableCells? }`. `blocks`, `marks`, `linkProtocols` and
`relativeLinks` default to the `BlockEditor` props' defaults. Every
`maxMarkdown*` default resolves through `DEFAULT_BLOCK_EDITOR_OPTIONS`. All
but `maxMarkdownBlocks` are read there from `DEFAULT_MARKDOWN_LIMITS`
(`@anbase/components`), the one table the `Markdown` renderer's `limits` also
defaults to. `maxMarkdownBlocks` is `Number.POSITIVE_INFINITY`: `fromMarkdown`
builds 66,000 paragraphs in about 0.15 s, so the editor sets no block limit.

| Option | Type | Default | Effect |
|---|---|---|---|
| `mentionKinds` | `readonly string[]` | unset = every kind `read` returns | `fromMarkdown` only: a token whose kind is not listed stays Markdown text. Pass your sources' kinds (`sources.map((s) => s.kind)`) |
| `maxDepth` | `number` | `100` (`DEFAULT_BLOCK_EDITOR_OPTIONS.maxDepth`) | As the `BlockEditor` prop: nesting below it becomes text in its parent |
| `maxMarkdownLength` | `number` (characters) | `200_000` (`DEFAULT_BLOCK_EDITOR_OPTIONS.maxMarkdownLength` = `DEFAULT_MARKDOWN_LIMITS.maxLength`) | `fromMarkdown` only: longer input is not parsed and comes back as literal text (below). `Number.POSITIVE_INFINITY` turns the check off |
| `maxMarkdownNesting` | `number` | `64` (`DEFAULT_BLOCK_EDITOR_OPTIONS.maxMarkdownNesting` = `DEFAULT_MARKDOWN_LIMITS.maxNesting`) | `fromMarkdown` only: input is kept literal when one line opens more containers than this (each `>`, each list marker, each two columns of indentation) or one paragraph could have more emphasis spans open at once. Each `*`, `_` or `~` of a run that can open counts one level (a run can open if not followed by whitespace or the line end, and, if followed by punctuation other than another delimiter, preceded by whitespace or punctuation; `_` never inside a word; tilde runs of three or more never, except past the point below, where they count two), a run that can only close takes its characters back, and a run that can do both is never taken back. From the first `[`, `<`, `\`, `$`, `@`, `www.` or `http(s):`/`ftp:` of a paragraph to its end, nothing is taken back; a code span is skipped, and counting resumes after it, only when it opens and closes on one line with no pipe inside, closed by a backtick run of the same length with none of those characters or another backtick run inside; any other code span stops the taking back like them. Attributes of an inline HTML tag whose name is letters, digits and `-` only are not counted. List items, headings, blank lines, code fences, table rows and HTML blocks start a new count; nothing inside a code fence that starts at column 0 is counted. Raising it lets deeper lists reach marked, which builds nested lists in superlinear time (measured in Bun: 400 levels take about 0.2 s; at 600 the parser overflows its stack and the input comes back literal) |
| `maxMarkdownInlineCost` | `number` | `100_000_000` (`DEFAULT_BLOCK_EDITOR_OPTIONS.maxMarkdownInlineCost` = `DEFAULT_MARKDOWN_LIMITS.maxInlineCost`) | `fromMarkdown` only: input is kept literal when the sum over paragraphs of inline syntax characters (`\ < ! [ `` ` `` * ~ _ @`, `http`, `ftp:`, `www.`, a two-space hard break) times the paragraph's length passes this. Table rows count row by row, HTML blocks and code fences not at all. `Number.POSITIVE_INFINITY` turns it off |
| `maxMarkdownListItemCost` | `number` | `10_000_000` (`DEFAULT_BLOCK_EDITOR_OPTIONS.maxMarkdownListItemCost` = `DEFAULT_MARKDOWN_LIMITS.maxListItemCost`) | `fromMarkdown` only: input is kept literal when, summed over the document, each line of a paragraph inside a list item adds that paragraph's length so far (ten times over past 8,000 characters), and each line with fewer `>` than the line before it and no blank line between adds the open quote's length times its deepest level. A blank line, a new list item, a heading, a rule or a code fence ends the paragraph; lines inside an item's code fence are not counted. marked re-reads an item's paragraph on every line: 20,000 characters of one item's lazy lines took 17 s. `Number.POSITIVE_INFINITY` turns it off |
| `maxMarkdownBlocks` | `number` | `Number.POSITIVE_INFINITY` (`DEFAULT_BLOCK_EDITOR_OPTIONS.maxMarkdownBlocks`) | `fromMarkdown` only: input is kept literal past this many blocks (paragraphs, headings, rules, code blocks, HTML blocks, tables and table rows, list items, each quote or list a line opens). Off by default: the editor builds even 66,000 blocks in about 0.15 s. `Markdown` defaults it to 5,000 because rendering is the slow part |
| `maxMarkdownTableCells` | `number` | `25_000` (`DEFAULT_BLOCK_EDITOR_OPTIONS.maxMarkdownTableCells` = `DEFAULT_MARKDOWN_LIMITS.maxTableCells`) | `fromMarkdown` only: input is kept literal when every table's header cells plus, per row, the header's cell count (marked pads each row to it, however few cells the row writes) pass this, summed over the document, tables in quotes and list items included. On by default even with `maxMarkdownBlocks` off: a 20,000-column header over 4,900 rows (95 KB) took 47 s to parse. Parsing costs about 0.5 to 2.5 µs per cell. `Number.POSITIVE_INFINITY` turns it off |

A mention flattened to text by the conversion (below `maxDepth`, in a code
block, or in a block the schema rejects) is written as the token of the
`MarkdownMentions` you passed, so it reads back as the same mention.

Parsing time grows with length times nesting, and marked's own inline rules
backtrack on some flat shapes too (199,000 characters of `![a](` took 23 s,
`[](` 19 s, `a_a_a` 12 s, `http` 6 s, `` `a `` 2 s; one paragraph of about
87,000 or more single-character lines hangs Safari's regex engine). So
`fromMarkdown` checks the input in one linear pass before parsing, the same
scan `@anbase/components`' `Markdown` runs (`exceedsMarkdownLimits`). Input
over any limit is not parsed: it comes back as literal text, one paragraph
per blank-line-separated block (a single line ending inside a block becomes
a hard break), every other character kept, with no marks, links or mentions
read from it. It is the same result as input nested deeper than the
JavaScript stack, which is also kept literal instead of throwing (a
`RangeError` in Chrome/Safari/Bun, `InternalError` in Firefox). With the
defaults, the slowest Markdown measured that still parses takes under 0.4 s
(a list item's lazy lines at the `maxMarkdownListItemCost` edge: 0.29 s).

The whole document goes literal, not only the deep part, so a legitimate
document that trips a limit loses its formatting. Raise the limit for input
you trust:

```ts
fromMarkdown(stored, mentions, { maxMarkdownLength: 1_000_000, maxMarkdownNesting: 128, maxMarkdownInlineCost: Infinity, maxMarkdownListItemCost: Infinity });
```

The emphasis count takes closers back only where nothing can hide them, so a
paragraph of hundreds of `**term**,` or `*word*` spans parses normally. It
also follows CommonMark's "multiple of 3" rule for a `*` run right after
another `*`, `_` or `~`, which a later closer may be unable to close. From
the first `[`, `<`, `\`, `$`, `@` or bare URL start of a paragraph on,
closers stop counting: such a paragraph with more than 64 opening delimiter
characters (32 `**bold**` phrases) is kept literal at the default. Inline
code that opens and closes on one line with no `|` inside does not do this
(``**term** `code` `` repeated parses); a code span that is unclosed, spans
lines, or holds a `|`, an uneven backtick run or one of those characters
does. Table rows are counted one line at a time, and a
row may start with bold or inline code.
A code fence on the last line with no line break after it does not interrupt
a paragraph in marked, so it is counted as paragraph text until its line
ends. A paragraph past 50,000 lines is always
kept literal, whatever the limits say (Safari's regex engine gives up on
marked's paragraph rule near 87,000).
Sub-list items indented 4 or more spaces are counted with the paragraph
above them. After a line that starts with `<` or `[` (raw HTML, a link
reference definition), code fences no longer hide their content from the
count and a numbered item other than `1.` no longer starts a new one.

Markdown the editor has no block for keeps its content:

| Markdown | `fromMarkdown` gives | `toMarkdown` writes it back as |
|---|---|---|
| A soft line break (`a` newline `b` inside one paragraph) | One space: `a b`, as CommonMark renders it. A hard break (two trailing spaces or a trailing `\`) stays a line break | `a b` |
| A GFM table | One paragraph per row, header row first, cells joined by ` \| `. Links, marks and mentions inside a cell are kept, and cell text goes through the same checks as any other text, so a cell cannot forge a mention | Plain paragraphs (`A \| B`), not a table |
| A task item (`- [x] a`, `- [ ] b`) | A list item whose text starts with `[x] ` or `[ ] ` (`[X]` reads as checked), followed by the item's parsed inline content | `- \[x\] a`: the brackets are escaped, so it reads back as the same text, never as a task or a link |

Stored JSON with a line ending inside a text node is not changed; only
`fromMarkdown` joins soft breaks.

The Markdown holds only kind and id: the trigger is not written, and
`fromMarkdown` stores `{ kind, id }` only, so a chip shows the trigger of
the source for that kind (see Mentions).

The conversions use their own marked instance: they never register
tokenizers on marked's global instance, so another library in the app that
uses `marked` parses exactly as before.

The default `MarkdownMentions` (`DEFAULT_MARKDOWN_MENTIONS`) writes
`[<kind> id="<percent-encoded id>"]` and no label (the label comes from
`resolve` when shown). Kinds must match `MENTION_KIND_PATTERN`
(`/^[A-Za-z][\w-]*$/`): a stored mention whose kind does not is turned into
its text (trigger plus label, else id) when the document is loaded or
written, never thrown on. Your own format:

```ts
const wiki: MarkdownMentions = {
  pattern: /\[\[(\w+):([\w-]+)\]\]/,              // finds tokens in Markdown
  write: (kind, id) => `[[${kind}:${id}]]`,
  read: (token) => {                                // inverse of write
    const m = /^\[\[(\w+):([\w-]+)\]\]$/.exec(token);
    return m?.[1] && m[2] ? { kind: m[1], id: m[2] } : undefined;
  },
};
toMarkdown(doc, wiki);
```

**The pattern must start with `[` or `<`**, or both functions throw. What is
guaranteed, and tested:

- Typed text never becomes a mention after `toMarkdown` then `fromMarkdown`:
  written text escapes `[`/`]` and encodes `<`, so a token starting with
  either cannot come from typing. A pattern like `/@\w+:\w+/` would let a
  user type a reference to anything.
- Link text never becomes a mention: not a link label (inline or
  reference-style, with or without emphasis inside), not text inside a raw
  `<a>...</a>`, not an image's alt text. So a pasted link whose text reads
  `[user id="x"]` stays a link after a round trip. The one exception is a
  link whose whole label reads as a token once the link's own `[` is put in
  front of it (label `user id="x"` with the default format): `toMarkdown`
  writes that text without its link, since the link cannot be written
  without forging a mention.
- Nothing inside a container leaks out of it after `toMarkdown` then
  `fromMarkdown`, so none of these can end it early and add a mention (or any
  other Markdown):
  - Code blocks: the fence is one backtick longer than the longest backtick
    run in the code (at least three), so code holding ```` ``` ````,
    ```` ```` ```` or `~~~` lines stays one block with the same text.
  - Code block language: only `CODE_LANGUAGE_PATTERN` (`/^[\w+#.-]*$/`,
    e.g. `ts`, `c++`, `c#`, `objective-c`) is kept; anything else (a newline,
    a backtick, a space) is dropped to `null` on normalize and never written.
  - Inline code: the delimiter is one backtick longer than the longest run
    inside, padded with a space when the code starts or ends with a backtick
    or space, so `` a`b ``, ```` `` ```` and `" a "` come back exactly. Line
    endings inside inline code come back as spaces (a blank line would
    otherwise end the paragraph).
  - Link href: written bare when it has no whitespace, control character,
    parenthesis, `<`, `>` or `\`; otherwise inside `<...>` with `<`, `>`
    and `\` backslash-escaped and control characters (newline, tab)
    percent-encoded. The href comes back exactly, except control characters,
    which come back percent-encoded (`\n` as `%0A`).
  - Link title: `"` and `\` are backslash-escaped; line endings come back as
    spaces.
- Text that starts like a block stays text after `toMarkdown` then
  `fromMarkdown`, and the block keeps its type: a paragraph, list item,
  quote or line after a hard break that reads `- a`, `+ a`, `* a`, `1. a`,
  `1) a`, `# a`, `> a`, `---`, `***`, `===`, a fence (```` ``` ````, `~~~`)
  or a table delimiter row (`|---|---|`) is written with its first
  character (or the number's `.`/`)`) escaped, the same start-of-line
  escaping prosemirror-markdown does. A heading whose text ends in ` #` or
  is `#` keeps it (the closing `#` run is escaped). Text that does not start
  like a block is written unchanged.
- Leading spaces and tabs at the start of a line of text are dropped when
  written: no escape for a leading space reads back as one (up to three are
  ignored when read, four or a tab would turn the text into a code block),
  so `    code` comes back as the paragraph `code`, never a code block.
- Only CommonMark list markers make a list: `1.` or `1)` with up to nine
  digits. A sentence like `Mr. Smith arrived`, `Hi. there`, `a. b` or
  `IV. four` is a paragraph; letter and Roman-numeral markers are not read
  as lists.
- Your pattern is the only way in: Tiptap's own mention shortcode
  (`[@ id="x" kind="user"]`) is not read, so it cannot bypass `read` or
  `mentionKinds`.
- Parsing stays linear in the input size, including input made of many
  unmatched `[` or many short blocks (200,000 characters of `a` and blank
  lines, or of `#` lines, lex about as fast as marked alone).

What is not guaranteed: hand-written Markdown that contains your token
syntax outside a link becomes a mention (that is the format working), and
`read` decides which tokens count. Reject anything you did not write:
return `undefined` for an unknown kind, or pass `mentionKinds`.

A document is narrowed to the schema on the way in and out. Given the
editor's schema, what comes out always passes the schema's own check
(`schema.nodeFromJSON(doc).check()`), so Tiptap never replaces an invalid
document with an empty one:

- A disabled block becomes its closest allowed shape (a heading level you
  left out becomes the nearest enabled one, a code block becomes lines of
  text, a list you left out becomes its paragraphs). A disabled mark keeps
  its text; a link outside `linkProtocols` keeps its text without the link.
- Links are checked on every node that carries marks (text, mentions, hard
  breaks, your own inline nodes). A link keeps only `href` and `title`: a
  stored `rel`, `target` or `class` is dropped, so `linkRel`/`linkTarget`
  always apply, and so is any other attribute (`onclick`, `style`).
- A code block's `language` outside `CODE_LANGUAGE_PATTERN` becomes `null`.
- Inline content where blocks belong (an image's alt text, a task item) is
  wrapped in a paragraph; a list item always starts with a paragraph.
- An ordered list's `start` is a whole number from 1 to 999999999 (the
  longest marker CommonMark reads): a larger one becomes 999999999 and
  anything else (`"abc"`, `0`, `-2`, `1.5`) becomes 1, so `toMarkdown` never
  writes `NaN. a`. A list without `start` keeps its attributes as they are.
- A code block holds plain text only: marks are dropped and a mention becomes
  its Markdown token (`[user id="u1"]` by default, or your `mentionText`), so
  nothing is lost when it is written into the fence.
- A code mark cannot share text with another mark in Tiptap. Next to a link
  the link is kept and the code styling dropped (the URL is data); next to
  bold or italic the code mark is kept.
- Anything that is not a node (`null`, a number, an object without a string
  `type`) is skipped; `content` or `marks` that is not an array counts as
  empty; a mention without an id or with a kind failing
  `MENTION_KIND_PATTERN` becomes its text; nesting deeper than `maxDepth`
  becomes text.

`normalizeDocument(doc: unknown, config: NormalizeConfig)` is exported for
the same job on stored JSON; the editor applies it to `value` and
`defaultValue`. `config`:

| Field | Type | Default | Effect |
|---|---|---|---|
| `blocks` / `marks` | `readonly BlockKind[]` / `readonly InlineMark[]` | required | The anbase kinds to keep |
| `links` | `{ protocols, relativeLinks }` (`LinkPolicy`) | required | The link policy (see `isAllowedHref`) |
| `schema` | ProseMirror `Schema`: the editor's own, `editor.schema` (from `onReady`) | unset | Node and mark types the schema defines beyond anbase's are kept, and any block the schema still rejects becomes its text. Unset: only anbase's own kinds survive and anything else gives up its text |
| `maxDepth` | `number` | `100` | As the prop |
| `mentionText` | `(mention: { kind, id }) => string` (`MentionText`) | the default Markdown token | The text a mention leaves inside a code block, below `maxDepth` or in a block the schema rejects; pass your `MarkdownMentions.write` when you use your own format |
| `sources` | `ReadonlyMap<kind, { trigger }>` (`MentionTriggers`) | unset | Live trigger per kind for a mention that becomes its label text (an invalid kind or missing id): `#FAQ` for a `"#"` source. Unset: the trigger stored on the node |

```ts
import { normalizeDocument } from "@anbase/block-editor";

const clean = normalizeDocument(untrustedJson, {
  blocks,
  marks,
  links: { protocols: ["https"], relativeLinks: false },
  schema: editor.schema,
});
```

## Accessibility

- The editable element is `role="textbox"` with `aria-multiline`,
  `aria-label` (`labels.editor`, dropped when `contentProps` sets
  `aria-labelledby`), `aria-readonly`, and `aria-haspopup="listbox"` plus
  `aria-autocomplete="list"` when a menu can open (WAI-ARIA 1.2 allows
  `aria-autocomplete` on `textbox`). `contentProps` cannot override any of
  these.
- While a menu is open, focus stays in the text: the element gets
  `aria-controls` (the listbox) and `aria-activedescendant` (the active
  option), the WAI-ARIA combobox pattern. `aria-expanded` is deliberately
  absent: WAI-ARIA 1.2 does not allow it on `textbox`.
- Arrow Up/Down move (wrapping), Enter or Tab choose, Escape closes and keeps
  the typed text. Enter during IME composition is left to the IME. Options
  are also clickable; pressing one does not take focus from the text.
- Missing and loading chips carry hidden text, not only a colour.

## Tokens

None is declared in `tokens.css`; each falls back to a theme token where it
is used, so set one only to override it.

| Token | Fallback | Controls |
|---|---|---|
| `--block-editor-padding` | `calc(var(--spacing) * 3)` | padding inside the editable area |
| `--block-editor-caret-color` | `currentColor` | caret |
| `--block-editor-placeholder-color` | `var(--muted-foreground)` | placeholder text |
| `--block-editor-suggestion-width` / `--block-editor-suggestion-max-height` | `16rem` / `20rem` | menu size; it scrolls past the height |
| `--block-editor-suggestion-item-active-bg` | `var(--accent)` | active option fill |
| `--block-editor-suggestion-item-active-fg` | `var(--accent-foreground)` | active option text |
| `--block-editor-mention-bg` / `--block-editor-mention-fg` | `var(--muted)` / `var(--primary-text)` | resolved chip (the fill is also the loading chip's) |
| `--block-editor-mention-radius` / `--block-editor-mention-padding-x` | `calc(var(--radius) * 0.6)` / `0.25em` | chip shape |
| `--block-editor-mention-missing-fg` / `--block-editor-mention-missing-border` | `var(--destructive)` | missing chip |
| `--block-editor-mention-pending-fg` | `var(--muted-foreground)` | loading chip |

Typography (headings, lists, quotes, code, links, the gap cursor) is the
`[data-prose]` scope and `--prose-*` tokens of `@anbase/ui` (see
`anbase-ui`), shared with the Markdown renderer.

## Other exports

`SuggestionMenu` (the presentational `role="listbox"` the editor renders,
for your own triggers; takes `classNames`, `error` and `errorLabel` besides
its required props), `createBlockSlashItems(blocks, labels.blocks)`,
`filterSlashItems(items, query)`, `resolveMention(source, id, label)`,
`isAllowedHref(href, { protocols, relativeLinks })` and
`protocolSet(protocols)` (re-exported from `@anbase/components`, the same
functions `Markdown` uses), `NODE_TYPE` (the node type names the editor
owns, e.g. `NODE_TYPE.mention`), `resolveLabels`,
`assertSafeMentionPattern`, `BLOCK_EDITOR_OWNED_ARIA`, the class constants
`BLOCK_EDITOR_CONTENT_CLASSES`/`SUGGESTION_MENU_CLASSES`/`MENTION_CHIP_CLASSES`,
`CODE_LANGUAGE_PATTERN` (the code block languages kept), the closed sets
`BLOCK_KINDS`, `INLINE_MARKS`, `HEADING_KINDS`,
`MENTION_STATES`, `SUGGESTION_TYPES`, `SUGGESTION_PLACEMENTS` and their
by-name maps `BLOCK_KIND`, `INLINE_MARK`, `HEADING_LEVELS`, `MENTION_STATE`,
`SUGGESTION_TYPE`, `AUTO_DIRECTION` (`TEXT_DIRECTION.auto`), the types
`BlockEditorContentProps`, `BlockEditorOpenLink`, `SuggestionMenuClassNames`,
`MentionClassName`, `NormalizeConfig`, `MentionText`, `MentionTriggers`,
`MarkdownConversionOptions`, `LinkPolicy`, `BlockEditorProps`,
`SlashItemsProp`, `BlockEditorOptions`, `BlockEditorLabels`, `BlockLabel`,
`HeadingKind`, `HeadingLevel`, `MentionLabelArgs`, `MentionState`,
`SuggestionType`, `MentionRef`, `MentionSearchContext`,
`SlashCommandContext`, `RenderSuggestionItem`, `SuggestionItemState`,
`SuggestionMenuProps`, and the Tiptap `Editor`/`Extensions` types.

## Adopting it in an existing project

1. `bun add @anbase/block-editor` and add its `@source` line (above).
2. Replace the textarea with `BlockEditor`, keeping the stored field as JSON.
   If the field holds Markdown today, convert once on read
   (`fromMarkdown(stored, yourMentions)`) and write JSON back, or keep
   Markdown and convert on both sides with `toMarkdown`/`fromMarkdown`.
3. Map each kind of reference to a `MentionSource`, and pick a
   `MarkdownMentions` if something reads the Markdown (a prompt, a
   renderer).

No env var, secret or migration is involved.

## Common mistakes

| Mistake | Fix |
|---|---|
| Editor renders as plain unstyled text, menus have no surface | Add `@source ".../node_modules/@anbase/block-editor/dist"`; the typography needs `@anbase/ui/tokens.css` imported after `tailwindcss` |
| A mention pattern such as `/@(\w+)/` | Start it with `[` or `<`; anything else lets typed text turn into a mention after a Markdown round trip, and both conversions throw |
| An angle-bracket pattern such as `/<(\w+):([^>]+)>/` | Autolinks match it too: `<https://a.b>` reads as kind `https`. Make `read` return `undefined` for kinds you do not have, or pass `mentionKinds` to `fromMarkdown` |
| Passing inline `extensions` or `suggestionMiddleware` arrays | Memoize them: a new array recreates the editor (content survives, cursor and undo history do not) |
| Mutating the data behind `resolve` and expecting chips to update | Pass a new source object (or a new `resolve`); chips re-render when `mentionSources` changes |
| Adding `@tiptap/*` at another version for an extra extension | Use the exact version `@anbase/block-editor` pins; mixed versions load two ProseMirror copies and fail at runtime |
| Using the same trigger for the slash menu and a mention source | Throws at render; set `slashTrigger` or the source's `trigger` to something else (the slash trigger is free when `slash={false}`) |
| Expecting raw HTML in Markdown to parse the same on server and client | `fromMarkdown` turns inline HTML into schema nodes only where a DOM exists; on the server it stays literal text. Keep stored Markdown free of HTML, or convert where you render |
| Adding your own length check or try/catch around `fromMarkdown` for hostile Markdown | Built in: `maxMarkdownLength` (200,000 characters), `maxMarkdownNesting` (64), `maxMarkdownInlineCost` (100,000,000), `maxMarkdownListItemCost` (10,000,000) and `maxMarkdownTableCells` (25,000) keep oversized, deeply nested or parser-costly input as literal text. Tune them per call instead of wrapping |
| Stored Markdown suddenly loads as plain text with visible `**` and `#` | It tripped a limit (for example a paragraph with a link or inline code and more than 32 bold phrases, a table wider than the cell limit allows, or one very long paragraph dense with `[`, `` ` `` or `_`). Raise that limit for the conversion |
| Expecting a Markdown table or task list to come back as one | The editor has no table or task block: a table becomes one paragraph per row (` \| ` between cells) and a task keeps its state as `[x] `/`[ ] ` text. Store the editor's JSON if the structure matters |
| Storing a code block language such as `js title="a.ts"` or `c++ 17` | Only `CODE_LANGUAGE_PATTERN` (`/^[\w+#.-]*$/`) survives normalize and `toMarkdown`; keep extra metadata in your own attribute |
| Rendering untrusted chat text through a read-only `BlockEditor` | Use `Markdown` from `@anbase/components/markdown`; the editor is for authoring |
| Expecting a code block to scroll sideways like the Markdown renderer's | The editor wraps long code lines (Tiptap sets `white-space: pre-wrap` on `pre` while editing) |
| Loading a document that uses your own node or mark types through a plain `normalizeDocument` call | Pass `schema` (`editor.schema`); without it anything anbase does not define is reduced to its text |
| Trusting a consumer node's attributes because the editor keeps it | Normalization keeps an extension's attributes as stored; validate URLs or HTML-bearing attributes in that extension's own `parseHTML`/`renderHTML` |
| Wrapping the editor in a `<label>` or setting `aria-label` on the root to name it | Pass `contentProps={{ "aria-labelledby": "<label id>" }}`; the root `div` is not the textbox |
| Turning on `openLinksOnClick` and relying on Tiptap's own opener | `BlockEditor` opens links itself with `noopener` (from `linkRel`); pass `onOpenLink` to change how, never `Link.configure({ openOnClick })` through `extensions` |
| Feeding a server copy of an older save back into `value` while the user keeps typing | Safe: an unacknowledged emitted document (compared by content) is treated as an echo. Only a document the editor never emitted replaces the content |
| Styling the active menu option or the "No results" line with `[&_[role=option]]:...` selectors | `suggestionClassNames={{ item, groupLabel, status }}` and the `--block-editor-suggestion-item-active-*` tokens |
| A menu opened inside a dialog renders behind it | `suggestionLayerClassName="z-[60]"` (above the dialog's layer), or `suggestionContainer` pointing at the dialog |
| Writing `missingMention: () => "missing"` and getting `FAQmissing` | The label is the whole hidden suffix; include the separator: `() => " (missing)"` |
| Wrapping chips in your own `<bdi>` or `[dir]` span, or `unicode-bidi` CSS, to stop RTL text flipping the trigger to the end | Remove it. Every chip already carries `dir="auto"` |
| Overriding `ghost`'s hover with `className="hover:bg-transparent"` because the whole editor turns accent while typing | Remove it. The root keys its focus look on `focus-within`, so a focused `ghost` editor stays transparent under the pointer |

## Don't hand-roll this

Don't wire Tiptap's `Suggestion`, a mention node view, a floating popup and
a Markdown serializer per project: the pieces interact (escaping, triggers,
focus, positioning, schema narrowing) and getting one wrong turns typed text
into a live reference or loses content silently. Extend `BlockEditor` through
its props and slots, or request a new option.
