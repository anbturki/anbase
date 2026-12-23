"use client";

import {
  FIELD_VARIANT_CLASSES,
  type FieldVariant,
  roundedClassName,
} from "@anbase/components";
import { cn } from "@anbase/ui";
import { EditorContent, useEditor } from "@tiptap/react";
import { useEffect } from "react";
import type { BlockEditorProps } from "./block-editor-props";
import { DEFAULT_BLOCK_EDITOR_OPTIONS } from "./constants";
import { MentionRenderContext } from "./mention-chip";
import { NODE_TYPE } from "./normalize";
import { SuggestionPortal } from "./suggestion-portal";
import type { EditorDocument } from "./types";
import { useBlockEditorSetup } from "./use-block-editor-setup";
import { useCarriedDocument } from "./use-carried-document";
import { useDocumentSync } from "./use-document-sync";
import { useMentionContext } from "./use-mention-context";

const EMPTY_DOCUMENT: EditorDocument = { type: NODE_TYPE.doc, content: [] };

const ROOT_CLASSES =
  "flex h-full min-h-0 w-full flex-col text-foreground transition-colors focus-within:border-ring focus-within:ring-(length:--ring-width) focus-within:ring-ring";

// FIELD_VARIANT_CLASSES keys its focus state on focus-visible, which never
// matches this root: focus sits on the contenteditable inside it. These carry
// each variant's focus look over to focus-within, so a surface being typed in
// looks like a focused Textarea of the same variant. Tailwind emits hover
// after focus-within, so ghost also needs focus-within:hover to beat it.
export const BLOCK_EDITOR_VARIANT_FOCUS_CLASSES: Record<FieldVariant, string> =
  {
    outline: "",
    filled: "",
    ghost:
      "focus-within:bg-transparent focus-within:hover:bg-transparent focus-within:border-input",
  };

const SCROLLER_CLASSES = "min-h-0 flex-1 overflow-auto";

export function BlockEditor({
  value,
  defaultValue,
  onChange,
  changeDebounceMs = DEFAULT_BLOCK_EDITOR_OPTIONS.changeDebounceMs,
  autoFocus = DEFAULT_BLOCK_EDITOR_OPTIONS.autoFocus,
  onReady,
  renderSuggestionItem,
  suggestionClassName,
  suggestionClassNames,
  suggestionLayerClassName = DEFAULT_BLOCK_EDITOR_OPTIONS.suggestionLayerClassName,
  renderMention,
  mentionClassName,
  variant = DEFAULT_BLOCK_EDITOR_OPTIONS.variant,
  rounded = DEFAULT_BLOCK_EDITOR_OPTIONS.rounded,
  className,
  scrollerClassName,
  ...options
}: BlockEditorProps) {
  const setup = useBlockEditorSetup(options);
  const { readOnly, normalize, suggestionState } = setup;
  const carry = useCarriedDocument(() =>
    normalize(value ?? defaultValue ?? EMPTY_DOCUMENT),
  );

  const editor = useEditor(
    {
      extensions: setup.editorExtensions,
      editable: !readOnly,
      autofocus: autoFocus,
      immediatelyRender: false,
      onBeforeCreate: carry.onBeforeCreate,
      onCreate: ({ editor: created }) => {
        carry.carryOnDestroy(created);
        onReady?.(created);
      },
    },
    [setup.editorExtensions],
  );

  useDocumentSync({ editor, value, onChange, changeDebounceMs, normalize });

  useEffect(() => {
    if (editor === null || editor.isEditable === !readOnly) return;
    editor.setEditable(!readOnly, false);
  }, [editor, readOnly]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: attributesKey is the serialised attributes the plugin reads through its getter.
  useEffect(() => {
    if (editor === null || editor.isDestroyed) return;
    editor.view.updateState(editor.state);
  }, [editor, setup.attributesKey, setup.dir]);

  const rootClasses = cn(
    ROOT_CLASSES,
    FIELD_VARIANT_CLASSES[variant],
    BLOCK_EDITOR_VARIANT_FOCUS_CLASSES[variant],
    roundedClassName(rounded),
  );
  const scrollerClasses = cn(SCROLLER_CLASSES, scrollerClassName);
  const mentionContext = useMentionContext({
    sources: setup.sourcesByKind,
    labels: setup.labels,
    renderMention,
    className: mentionClassName,
  });

  return (
    <MentionRenderContext.Provider value={mentionContext}>
      <div
        data-slot="block-editor"
        data-readonly={readOnly ? "" : undefined}
        className={cn(rootClasses, className)}
        {...setup.rootProps}
      >
        <EditorContent editor={editor} className={scrollerClasses} />
      </div>
      <SuggestionPortal
        {...suggestionState}
        labels={setup.labels}
        dir={setup.dir}
        renderItem={renderSuggestionItem}
        className={suggestionClassName}
        classNames={suggestionClassNames}
        layerClassName={suggestionLayerClassName}
      />
    </MentionRenderContext.Provider>
  );
}
