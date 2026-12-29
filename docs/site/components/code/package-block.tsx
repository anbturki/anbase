import { PREVIEWS } from "@/components/demos";
import { SNIPPETS, type Snippet, type Step } from "@/lib/snippets";
import { CodeTabs, type Panel } from "./code-tabs";
import { highlightCode } from "./highlight";

async function StepView({ step, lang }: { step: Step; lang: string }) {
  return (
    <div className="px-4">
      {step.title ? (
        <p className="mb-1 font-sans text-sm font-semibold">{step.title}</p>
      ) : null}
      {await highlightCode(step.code, lang)}
    </div>
  );
}

export function toPanel({ file, lang, steps, output }: Snippet): Panel {
  return {
    label: file,
    kind: output ? "output" : "code",
    code: steps.map((step) => step.code).join("\n\n"),
    node: (
      <div className="flex flex-col gap-3.5 py-3.5">
        {steps.map((step) => (
          <StepView key={step.code} step={step} lang={lang} />
        ))}
      </div>
    ),
  };
}

export function SnippetBlock({ files }: { files: Snippet[] }) {
  return <CodeTabs panels={files.map(toPanel)} />;
}

export const hasExample = (id: string) => id in PREVIEWS || id in SNIPPETS;

/** The package's live preview and short example, as tabs of one block. */
export function PackageBlock({ id }: { id: string }) {
  const panels = (SNIPPETS[id] ?? []).map(toPanel);
  const preview = PREVIEWS[id];
  if (preview !== undefined) {
    panels.unshift({ label: "Preview", kind: "preview", node: preview });
  }
  return <CodeTabs panels={panels} />;
}
