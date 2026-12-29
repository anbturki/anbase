"use client";
import { Check, Copy } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
export type Panel = {
  label: string;
  node: ReactNode;
  code?: string;
  kind?: "preview" | "output";
};
export function CopyBtn({
  text,
  className,
}: {
  text: string;
  className?: string;
}) {
  const [ok, setOk] = useState(false);
  return (
    <button
      type="button"
      className={className ?? "code-copy"}
      aria-label={ok ? "Copied" : "Copy"}
      onClick={() => {
        navigator.clipboard.writeText(text);
        setOk(true);
        setTimeout(() => setOk(false), 1400);
      }}
    >
      {ok ? <Check size={14} /> : <Copy size={14} />}
    </button>
  );
}
export function CodeTabs({ items }: { items: Panel[] }) {
  const [i, setI] = useState(0);
  const id = useId();
  const on = Math.min(i, items.length - 1);
  const copy = items[on]?.code ?? items.find((x) => x.code)?.code;
  return (
    <div className="code">
      <div className="code-bar">
        <div role="tablist" className="code-tabs">
          {items.map((x, n) => (
            <button
              key={x.label}
              type="button"
              role="tab"
              id={`${id}t${n}`}
              aria-controls={`${id}p${n}`}
              aria-selected={n === on}
              tabIndex={n === on ? 0 : -1}
              onClick={() => setI(n)}
              onKeyDown={(e) => {
                const d =
                  e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
                if (d) {
                  const m = (on + d + items.length) % items.length;
                  setI(m);
                  document.getElementById(`${id}t${m}`)?.focus();
                }
              }}
            >
              {x.label}
            </button>
          ))}
        </div>
        {copy ? <CopyBtn text={copy} /> : null}
      </div>
      <div className="code-stack">
        {items.map((x, n) => (
          <div
            key={x.label}
            role="tabpanel"
            id={`${id}p${n}`}
            aria-labelledby={`${id}t${n}`}
            data-kind={x.kind}
            inert={n !== on}
            data-on={n === on}
          >
            {x.node}
          </div>
        ))}
      </div>
    </div>
  );
}
