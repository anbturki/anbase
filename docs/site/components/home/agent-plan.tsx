"use client";
import { Badge, ToggleGroup, ToggleGroupItem } from "@anbase/components";
import { useState } from "react";
import { PLANS } from "@/lib/agents";

export function AgentPlan() {
  const [moduleId, setModuleId] = useState(PLANS[0]?.module ?? "");
  const plan = PLANS.find((candidate) => candidate.module === moduleId);
  if (!plan) return null;

  return (
    <div className="flex w-full flex-col gap-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-[13px] font-semibold">plan_add</span>
        <ToggleGroup
          type="single"
          size="sm"
          value={moduleId}
          onValueChange={(value) => value && setModuleId(value)}
          aria-label="Module to add"
        >
          {PLANS.map(({ module }) => (
            <ToggleGroupItem key={module} value={module}>
              {module}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <ul className="flex min-h-24 flex-col gap-1.5">
        {plan.files.map(({ path, change }) => (
          <li key={path} className="flex items-center justify-between gap-3">
            <code className="min-w-0 truncate text-[13px]">{path}</code>
            <Badge
              size="compact"
              variant="secondary"
              tone={change === "create" ? "success" : "warning"}
            >
              {change}
            </Badge>
          </li>
        ))}
      </ul>
      <p className="text-soft">Installs {plan.installs.join(", ")}</p>
    </div>
  );
}
