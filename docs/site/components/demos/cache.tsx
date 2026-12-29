"use client";
import { memoryCache } from "@anbase/cache";
import { Button } from "@anbase/components";
import { useMemo, useState } from "react";

const READS = [0, 1, 2, 3, 4, 5, 6, 7];
export function CacheDemo() {
  const cache = useMemo(() => memoryCache(), []);
  const [s, setS] = useState({ calls: 0, reads: 0, busy: false });
  async function run() {
    let calls = 0;
    await cache.delete("user:1");
    setS({ calls: 0, reads: 0, busy: true });
    await Promise.all(
      READS.map(() =>
        cache.getOrSet("user:1", 30_000, async () => {
          calls++;
          await new Promise((r) => setTimeout(r, 700));
          return "Mona";
        }),
      ),
    );
    setS({ calls, reads: READS.length, busy: false });
  }
  const doneColor = s.reads ? "bg-success" : "bg-muted";
  const readColor = s.busy ? "bg-primary" : doneColor;
  return (
    <div className="flex w-full max-w-64 flex-col gap-3">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="grid grid-cols-4 gap-1">
          {READS.map((i) => (
            <span key={i} className={`h-5 rounded-sm ${readColor}`} />
          ))}
        </div>
        <span className="text-xs text-muted-foreground">to</span>
        <span
          className={`flex h-11 items-center justify-center rounded-sm text-xs font-medium ${s.busy ? "bg-primary text-primary-foreground" : "bg-muted"}`}
        >
          {s.reads ? `${s.calls} fetch` : "fetch"}
        </span>
      </div>
      <div className="flex items-center justify-between gap-3">
        <Button size="sm" onClick={run} disabled={s.busy}>
          Read 8 times
        </Button>
        <span className="text-xs text-muted-foreground tabular-nums">
          {s.reads ? `${s.reads} reads, ${s.calls} fetch` : "One key, at once"}
        </span>
      </div>
    </div>
  );
}
