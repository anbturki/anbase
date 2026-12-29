"use client";
import { Button, Timeline, TimelineItem } from "@anbase/components";
import { inProcessExecutor } from "@anbase/durable";
import { Check, Circle, LoaderCircle } from "lucide-react";
import { useMemo, useState } from "react";

const STEPS = ["Charge card", "Write receipt", "Send email"] as const;
function stepLook(step: number, current: number) {
  if (step < current)
    return { glyph: Check, tone: "bg-success text-success-foreground" };
  if (step === current)
    return { glyph: LoaderCircle, tone: "bg-primary text-primary-foreground" };
  return { glyph: Circle };
}
export function DurableDemo() {
  const exec = useMemo(() => inProcessExecutor(), []);
  const [at, setAt] = useState(-1);
  async function run() {
    await exec.run(
      {
        name: `order-${Date.now()}`,
        handler: async ({ step }) => {
          for (const [i, name] of STEPS.entries()) {
            setAt(i);
            await step.run(
              name,
              () => new Promise<void>((r) => setTimeout(r, 650)),
            );
          }
          setAt(STEPS.length);
        },
      },
      undefined,
    );
  }
  return (
    <div className="flex w-full max-w-60 flex-col gap-3">
      <Timeline>
        {STEPS.map((s, i) => (
          <TimelineItem
            key={s}
            title={s}
            className="pb-2.5"
            spin={i === at}
            {...stepLook(i, at)}
          />
        ))}
      </Timeline>
      <Button
        size="sm"
        className="self-start"
        onClick={run}
        disabled={at >= 0 && at < STEPS.length}
      >
        Run job
      </Button>
    </div>
  );
}
