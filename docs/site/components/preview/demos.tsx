"use client";
import { memoryCache } from "@anbase/cache";
import {
  Avatar,
  AvatarFallback,
  Badge,
  Button,
  Checkbox,
  Label,
  Progress,
  Slider,
  StatusDot,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Timeline,
  TimelineItem,
} from "@anbase/components";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@anbase/components/input-otp";
import { inProcessExecutor } from "@anbase/durable";
import {
  ForbiddenError,
  NotFoundError,
  RateLimitedError,
  statusFor,
  toErrorBody,
} from "@anbase/errors";
import {
  FormInputField,
  FormProvider,
  FormSelectField,
  useZodForm,
} from "@anbase/forms";
import { memoryRateLimiter } from "@anbase/rate-limit";
import { type ColumnDef, DataTable } from "@anbase/table";
import { checkVersion } from "@anbase/version-gate";
import { Check, Circle, LoaderCircle } from "lucide-react";
import { type ComponentType, useMemo, useState } from "react";
import { z } from "zod";

const LIMIT = 5;
export function RateLimitDemo() {
  const limiter = useMemo(
    () => memoryRateLimiter({ limit: LIMIT, windowMs: 10_000 }),
    [],
  );
  const [log, setLog] = useState<{ ok: boolean; ms: number }[]>([]);
  async function send() {
    const r = await limiter.admit("you");
    setLog((l) =>
      [...l, { ok: r.allowed, ms: r.allowed ? 0 : r.retryAfterMs }].slice(-10),
    );
  }
  const last = log.at(-1);
  return (
    <div className="flex w-full max-w-64 flex-col gap-3">
      <div className="flex gap-1">
        {Array.from({ length: 10 }, (_, i) => {
          const e = log[i];
          const bg = !e
            ? "var(--muted)"
            : e.ok
              ? "var(--success)"
              : "var(--destructive)";
          return (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed row of slots.
              key={i}
              className="h-7 flex-1 rounded-sm"
              style={{ background: bg }}
            />
          );
        })}
      </div>
      <div className="flex items-center justify-between gap-3">
        <Button size="sm" onClick={send}>
          Send request
        </Button>
        <span className="text-xs text-muted-foreground tabular-nums">
          {!last
            ? "5 per 10 seconds"
            : last.ok
              ? "Allowed"
              : `Retry in ${Math.ceil(last.ms / 1000)}s`}
        </span>
      </div>
    </div>
  );
}
export function CacheDemo() {
  const cache = useMemo(() => memoryCache(), []);
  const [s, setS] = useState({ calls: 0, reads: 0, busy: false });
  async function run() {
    let calls = 0;
    await cache.delete("user:1");
    setS({ calls: 0, reads: 0, busy: true });
    await Promise.all(
      Array.from({ length: 8 }, () =>
        cache.getOrSet("user:1", 30_000, async () => {
          calls++;
          await new Promise((r) => setTimeout(r, 700));
          return "Mona";
        }),
      ),
    );
    setS({ calls, reads: 8, busy: false });
  }
  return (
    <div className="flex w-full max-w-64 flex-col gap-3">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <div className="grid grid-cols-4 gap-1">
          {Array.from({ length: 8 }, (_, i) => (
            <span
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed row of slots.
              key={i}
              className="h-5 rounded-sm"
              style={{
                background: s.busy
                  ? "var(--primary)"
                  : s.reads
                    ? "var(--success)"
                    : "var(--muted)",
              }}
            />
          ))}
        </div>
        <span className="text-xs text-muted-foreground">to</span>
        <span
          className="flex h-11 items-center justify-center rounded-sm text-xs font-medium"
          style={{
            background: s.busy ? "var(--primary)" : "var(--muted)",
            color: s.busy ? "var(--primary-foreground)" : undefined,
          }}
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
const ROLES = ["owner", "editor", "viewer"] as const;
const invite = z.object({
  email: z.email("Enter an email address"),
  role: z.enum(ROLES),
});
export function FormDemo() {
  const form = useZodForm(invite, {
    defaultValues: { email: "", role: "editor" },
    mode: "onTouched",
  });
  const [sent, setSent] = useState("");
  return (
    <FormProvider {...form}>
      <form
        className="flex w-full max-w-72 flex-col gap-3"
        noValidate
        onSubmit={form.handleSubmit((v) => setSent(v.email))}
      >
        <FormInputField
          control={form.control}
          name="email"
          label="Email"
          placeholder="mona@example.com"
          size="sm"
        />
        <FormSelectField
          control={form.control}
          name="role"
          label="Role"
          size="sm"
          options={ROLES.map((r) => ({
            value: r,
            label: r[0]?.toUpperCase() + r.slice(1),
          }))}
        />
        <div className="flex items-center gap-3">
          <Button size="sm" type="submit">
            Send invite
          </Button>
          {sent ? (
            <span className="truncate text-xs text-muted-foreground">
              Invited {sent}
            </span>
          ) : null}
        </div>
      </form>
    </FormProvider>
  );
}
type Member = { id: string; name: string; role: string; active: boolean };
const MEMBERS: Member[] = [
  { id: "1", name: "Mona Adel", role: "Owner", active: true },
  { id: "2", name: "Tariq Aziz", role: "Editor", active: true },
  { id: "3", name: "Lina Park", role: "Editor", active: false },
  { id: "4", name: "Sam Okoro", role: "Viewer", active: true },
];
const columns: ColumnDef<Member>[] = [
  {
    accessorKey: "name",
    header: "Name",
    cell: ({ row }) => (
      <span className="flex items-center gap-2 font-medium">
        <Avatar className="size-5">
          <AvatarFallback className="text-[9px]">
            {row.original.name
              .split(" ")
              .map((w) => w[0])
              .join("")}
          </AvatarFallback>
        </Avatar>
        {row.original.name}
      </span>
    ),
  },
  { accessorKey: "role", header: "Role" },
  {
    id: "s",
    header: "Status",
    cell: ({ row }) => (
      <Badge
        size="compact"
        variant="secondary"
        tone={row.original.active ? "success" : "neutral"}
      >
        {row.original.active ? "Active" : "Away"}
      </Badge>
    ),
  },
];
export function TableDemo() {
  const [sel, setSel] = useState<Readonly<Record<string, boolean>>>({
    "2": true,
  });
  return (
    <div className="w-full min-w-0">
      <DataTable
        columns={columns}
        data={MEMBERS}
        density="compact"
        getRowId={(r) => r.id}
        enableRowSelection
        rowSelection={sel}
        onRowSelectionChange={setSel}
      />
    </div>
  );
}
export function OtpDemo() {
  const [v, setV] = useState("284");
  return (
    <InputOTP maxLength={6} value={v} onChange={setV} aria-label="Code">
      <InputOTPGroup>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <InputOTPSlot key={i} index={i} />
        ))}
      </InputOTPGroup>
    </InputOTP>
  );
}
export function ButtonsDemo() {
  return (
    <div className="flex flex-wrap items-center justify-center gap-2">
      <Button size="sm">Save</Button>
      <Button size="sm" variant="outline">
        Preview
      </Button>
      <Button size="sm" variant="secondary">
        Copy
      </Button>
      <Button size="sm" variant="destructive">
        Delete
      </Button>
    </div>
  );
}
export function ControlsDemo() {
  const [n, setN] = useState([60]);
  return (
    <div className="flex w-full max-w-64 flex-col gap-3.5">
      <div className="flex items-center justify-between">
        <Label htmlFor="d-sw">Email me</Label>
        <Switch id="d-sw" defaultChecked size="sm" />
      </div>
      <div className="flex items-center gap-2">
        <Checkbox id="d-ck" defaultChecked />
        <Label htmlFor="d-ck">Weekly summary</Label>
      </div>
      <Slider value={n} onValueChange={setN} thumbLabels="Volume" />
      <Progress value={n[0]} aria-label="Progress" />
    </div>
  );
}
export function TabsDemo() {
  return (
    <Tabs defaultValue="a" className="w-full max-w-64">
      <TabsList>
        <TabsTrigger value="a">Members</TabsTrigger>
        <TabsTrigger value="b">Roles</TabsTrigger>
        <TabsTrigger value="c">Keys</TabsTrigger>
      </TabsList>
      <TabsContent value="a" className="text-sm text-muted-foreground">
        4 people
      </TabsContent>
      <TabsContent value="b" className="text-sm text-muted-foreground">
        Owner, editor, viewer
      </TabsContent>
      <TabsContent value="c" className="text-sm text-muted-foreground">
        2 active keys
      </TabsContent>
    </Tabs>
  );
}
const STEPS = ["Charge card", "Write receipt", "Send email"] as const;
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
            glyph={i < at ? Check : i === at ? LoaderCircle : Circle}
            tone={
              i < at
                ? "bg-success text-success-foreground"
                : i === at
                  ? "bg-primary text-primary-foreground"
                  : undefined
            }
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
const ERRS = {
  "Not found": () => new NotFoundError("Project not found"),
  Forbidden: () => new ForbiddenError("Ask an owner"),
  "Rate limited": () => new RateLimitedError(4000),
  "Any other": () => new Error("db password is hunter2"),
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
export function VersionDemo() {
  const [n, setN] = useState([4]);
  const v = `1.${n[0]}.0`;
  const r = checkVersion(v, {
    minimumVersion: "1.3.0",
    recommendedVersion: "1.6.0",
  });
  const tone = r.belowMinimum
    ? "destructive"
    : r.belowRecommended
      ? "warning"
      : "success";
  return (
    <div className="flex w-full max-w-60 flex-col gap-3">
      <div className="flex items-center justify-between text-sm">
        <span className="font-mono">{v}</span>
        <Badge variant="secondary" tone={tone}>
          {r.belowMinimum
            ? "Blocked"
            : r.belowRecommended
              ? "Update soon"
              : "Current"}
        </Badge>
      </div>
      <Slider
        value={n}
        onValueChange={setN}
        max={9}
        thumbLabels="Client version"
      />
    </div>
  );
}
export function StatusDemo() {
  return (
    <div className="flex gap-4 text-sm">
      {[
        ["var(--success)", "Up"],
        ["var(--warning)", "Slow"],
        ["var(--destructive)", "Down"],
      ].map(([t, l]) => (
        <span key={l} className="flex items-center gap-1.5">
          <StatusDot tone={t ?? ""} />
          {l}
        </span>
      ))}
    </div>
  );
}
export const DEMOS: Record<string, ComponentType> = {
  "rate-limit": RateLimitDemo,
  cache: CacheDemo,
  forms: FormDemo,
  table: TableDemo,
  components: ControlsDemo,
  ui: ButtonsDemo,
  durable: DurableDemo,
  errors: ErrorsDemo,
  "version-gate": VersionDemo,
  primitives: TabsDemo,
};
