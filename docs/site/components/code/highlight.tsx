import { highlight } from "fumadocs-core/highlight";
import type { ComponentProps } from "react";
import { CODE_THEME } from "@/lib/code-theme";

const PRE_CLASS = "overflow-x-auto font-mono leading-[1.65]";

function Pre({ style: _, ...props }: ComponentProps<"pre">) {
  return <pre {...props} className={PRE_CLASS} />;
}

export function highlightCode(code: string, lang: string) {
  return highlight(code, { lang, theme: CODE_THEME, components: { pre: Pre } });
}
