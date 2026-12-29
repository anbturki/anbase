import { CodeTabs } from "@/components/code/code-tabs";
import { toPanel } from "@/components/code/package-block";
import { AGENT_SNIPPETS } from "@/lib/agents";
import { AgentPlan } from "./agent-plan";

const FACTS = [
  ["Plan first", "Each change has a plan tool that writes nothing."],
  ["Docs in the package", "Every package ships docs for its own version."],
  ["Clear errors", "A failure names the command to run next."],
  [
    "Project rules",
    "New projects get an AGENTS.md that lists what is installed.",
  ],
] as const;

export function Agents() {
  return (
    <section className="grid gap-5 rounded-block bg-hue p-5 text-white md:grid-cols-2 md:p-6">
      <div className="flex flex-col gap-5">
        <h2 className="text-3xl font-extrabold tracking-tight text-balance">
          Your AI agent can do the wiring
        </h2>
        <dl className="grid gap-x-6 gap-y-3.5 sm:grid-cols-2">
          {FACTS.map(([name, text]) => (
            <div key={name}>
              <dt className="font-bold">{name}</dt>
              <dd className="text-[15px] leading-snug">{text}</dd>
            </div>
          ))}
        </dl>
      </div>
      <CodeTabs
        panels={[
          { label: "Preview", kind: "preview", node: <AgentPlan /> },
          ...AGENT_SNIPPETS.map(toPanel),
        ]}
      />
    </section>
  );
}
