"use client";
import { Button } from "@anbase/components";
import {
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
  statusFor,
  toErrorBody,
} from "@anbase/errors";
import { useState } from "react";

const ERRS = {
  "Not found": () => new NotFoundError("Project not found"),
  Forbidden: () => new ForbiddenError("Ask an owner"),
  "Rate limited": () => new RateLimitedError(4000),
  "Any other": () => new Error("connection to the database was lost"),
} as const;
type ErrName = keyof typeof ERRS;
export function ErrorsDemo() {
  const [k, setK] = useState<ErrName>("Not found");
  const e = ERRS[k]();
  return (
    <div className="flex w-full max-w-80 flex-col gap-3">
      <div className="flex flex-wrap gap-1.5">
        {(Object.keys(ERRS) as ErrName[]).map((n) => (
          <Button
            key={n}
            size="xs"
            variant={n === k ? "solid" : "secondary"}
            aria-pressed={n === k}
            onClick={() => setK(n)}
          >
            {n}
          </Button>
        ))}
      </div>
      <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs leading-5">
        <b>{statusFor(e)}</b>{" "}
        {JSON.stringify(toErrorBody(e, "req_7f3a"), null, 1)}
      </pre>
    </div>
  );
}
