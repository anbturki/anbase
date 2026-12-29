import type { ComponentProps, ReactNode } from "react";
import { CodeFrame } from "./code-frame";

const TALL = 14;

function textOf(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (node && typeof node === "object" && "props" in node) {
    return textOf((node.props as { children?: ReactNode }).children);
  }
  return "";
}

type Props = ComponentProps<"pre"> & { title?: string; icon?: ReactNode };

/** A fenced block of a generated page. A tall one starts folded. */
export function DocCode({ title, icon: _, className, style, children }: Props) {
  const code = textOf(children);
  const lines = code.trimEnd().split("\n").length;
  return (
    <CodeFrame title={title} code={code} lines={lines} tall={lines > TALL}>
      <pre className={className} style={style}>
        {children}
      </pre>
    </CodeFrame>
  );
}
