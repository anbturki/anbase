"use client";
import { Check, Copy } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ClaudeLogo, CursorLogo, OpenAiLogo } from "@/components/logos";
import { AGENT_LINKS, type AgentLinkId, START_PROMPT } from "@/lib/agents";

const COPIED_MS = 1400;
const LOGOS: Record<AgentLinkId, ReactNode> = {
  claude: <ClaudeLogo />,
  codex: <OpenAiLogo />,
  cursor: <CursorLogo />,
};
const BUTTON =
  "flex items-center gap-2 rounded-lg bg-panel px-3.5 py-2 text-[15px] font-semibold hover:bg-tone";

/** Opens the reader's agent with a prompt that sets anbase up. */
export function OpenInAgent() {
  const [copied, setCopied] = useState(false);

  async function copy() {
    await navigator.clipboard.writeText(START_PROMPT);
    setCopied(true);
    setTimeout(() => setCopied(false), COPIED_MS);
  }

  return (
    <ul className="flex flex-wrap items-center justify-center gap-2">
      <li className="w-full text-center text-[15px] text-soft sm:mr-1 sm:w-auto">
        Open in
      </li>
      {AGENT_LINKS.map(({ id, name, href }) => (
        <li key={id}>
          <a href={href} aria-label={`Open in ${name}`} className={BUTTON}>
            {LOGOS[id]}
            {name}
          </a>
        </li>
      ))}
      <li>
        <button type="button" onClick={copy} className={BUTTON}>
          {copied ? <Check size={16} /> : <Copy size={16} />}
          {copied ? "Copied" : "Copy prompt"}
        </button>
      </li>
    </ul>
  );
}
