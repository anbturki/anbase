import { cn } from "@anbase/ui";
import { useMemo } from "react";
import { type DiffPart, wordDiff } from "./lib/word-diff";

export interface DiffTextProps {
  before: string;
  after: string;
  className?: string;
}

export function DiffText({ before, after, className }: DiffTextProps) {
  const parts = useMemo(() => wordDiff(before, after), [before, after]);
  return (
    <span className={cn("whitespace-pre-wrap", className)}>
      {parts.map((part, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: at most four positional parts, recomputed wholesale on change
        <Part key={index} part={part} />
      ))}
    </span>
  );
}

function Part({ part }: { part: DiffPart }) {
  if (part.type === "del") {
    return (
      <del className="rounded-sm bg-destructive/15 text-destructive line-through">
        {part.text}
      </del>
    );
  }
  if (part.type === "add") {
    return (
      <ins className="rounded-sm bg-success/15 text-success no-underline">
        {part.text}
      </ins>
    );
  }
  return <span>{part.text}</span>;
}
