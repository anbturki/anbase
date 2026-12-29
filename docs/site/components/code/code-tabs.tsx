"use client";
import { type KeyboardEvent, type ReactNode, useId, useState } from "react";
import { cn } from "@/lib/cn";
import { CopyButton } from "./copy-button";

export const PANEL_KINDS = ["preview", "code", "output"] as const;
export type PanelKind = (typeof PANEL_KINDS)[number];
export type Panel = {
  label: string;
  kind: PanelKind;
  node: ReactNode;
  code?: string;
};

const ARROWS: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1 };

const PANEL_CLASS: Record<PanelKind, string> = {
  preview: "flex items-center justify-center p-5",
  code: "",
  output: "bg-ink text-page",
};

export function CodeTabs({ panels }: { panels: Panel[] }) {
  const [active, setActive] = useState(0);
  const id = useId();
  const copyText =
    panels[active]?.code ?? panels.find((panel) => panel.code)?.code;

  function onKeyDown(event: KeyboardEvent) {
    const step = ARROWS[event.key];
    if (step === undefined) return;
    const next = (active + step + panels.length) % panels.length;
    setActive(next);
    document.getElementById(`${id}-tab-${next}`)?.focus();
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-block bg-panel text-[13px] text-ink">
      <div className="flex h-10 items-center justify-between gap-2 bg-bar px-2">
        <div
          role="tablist"
          className="flex min-w-0 gap-0.5 overflow-x-auto p-0.5 [scrollbar-width:none]"
        >
          {panels.map((panel, index) => (
            <button
              key={panel.label}
              id={`${id}-tab-${index}`}
              type="button"
              role="tab"
              aria-selected={index === active}
              aria-controls={`${id}-panel-${index}`}
              tabIndex={index === active ? 0 : -1}
              onClick={() => setActive(index)}
              onKeyDown={onKeyDown}
              className="shrink-0 rounded-md px-2.5 py-1 font-semibold text-soft aria-selected:bg-primary aria-selected:text-primary-foreground"
            >
              {panel.label}
            </button>
          ))}
        </div>
        {copyText === undefined ? null : (
          <CopyButton text={copyText} className="text-soft hover:bg-panel" />
        )}
      </div>
      <div className="grid flex-1">
        {panels.map((panel, index) => (
          <div
            key={panel.label}
            id={`${id}-panel-${index}`}
            role="tabpanel"
            aria-labelledby={`${id}-tab-${index}`}
            inert={index !== active}
            className={cn(
              "col-start-1 row-start-1 min-w-0",
              PANEL_CLASS[panel.kind],
              index !== active && "invisible",
            )}
          >
            {panel.node}
          </div>
        ))}
      </div>
    </div>
  );
}
