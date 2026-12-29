"use client";
import { Button } from "@anbase/components";
import { memoryRateLimiter } from "@anbase/rate-limit";
import { useMemo, useState } from "react";

const LIMIT = 5;
const SLOTS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
type Entry = { ok: boolean; ms: number };
function slotColor(entry: Entry | undefined) {
  if (!entry) return "bg-muted";
  return entry.ok ? "bg-success" : "bg-destructive";
}
function status(last: Entry | undefined) {
  if (!last) return `${LIMIT} per 10 seconds`;
  return last.ok ? "Allowed" : `Retry in ${Math.ceil(last.ms / 1000)}s`;
}
export function RateLimitDemo() {
  const limiter = useMemo(
    () => memoryRateLimiter({ limit: LIMIT, windowMs: 10_000 }),
    [],
  );
  const [log, setLog] = useState<Entry[]>([]);
  async function send() {
    const r = await limiter.admit("you");
    setLog((l) =>
      [...l, { ok: r.allowed, ms: r.allowed ? 0 : r.retryAfterMs }].slice(
        -SLOTS.length,
      ),
    );
  }
  return (
    <div className="flex w-full max-w-64 flex-col gap-3">
      <div className="flex gap-1">
        {SLOTS.map((i) => {
          const e = log[i];
          return (
            <span key={i} className={`h-7 flex-1 rounded-sm ${slotColor(e)}`} />
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-3">
        <Button size="sm" onClick={send}>
          Send request
        </Button>
        <span className="text-xs text-muted-foreground tabular-nums">
          {status(log.at(-1))}
        </span>
      </div>
    </div>
  );
}
