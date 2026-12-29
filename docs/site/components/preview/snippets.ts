import { classifyAddress, isAllowedByPolicy } from "@anbase/egress";
export type Snippet = {
  file: string;
  code: string;
  lang?: string;
  output?: boolean;
};
const ADDRESSES = ["8.8.8.8", "127.0.0.1", "169.254.169.254", "10.0.0.4"];
const egressOut = ADDRESSES.map((ip) => {
  const k = classifyAddress(ip);
  return `${ip.padEnd(17)}${k.padEnd(12)}${isAllowedByPolicy(k, "public_only") ? "allowed" : "blocked"}`;
}).join("\n");
export const SNIPPETS: Record<string, Snippet[]> = {
  "rate-limit": [
    {
      file: "limiter.ts",
      code: `import { memoryRateLimiter } from "@anbase/rate-limit";

const limiter = memoryRateLimiter({ limit: 5, windowMs: 10_000 });

const result = await limiter.admit(userId);
if (!result.allowed) retryIn(result.retryAfterMs);`,
    },
  ],
  cache: [
    {
      file: "memory.ts",
      code: `import { memoryCache } from "@anbase/cache";

const cache = memoryCache({ defaultTtlMs: 60_000 });

const user = await cache.getOrSet("user:1", 30_000, fetchUser);`,
    },
    {
      file: "redis.ts",
      code: `import { redisCache } from "@anbase/cache";

const cache = redisCache({ provider: "bun", url: redisUrl });

const user = await cache.getOrSet("user:1", 30_000, fetchUser);`,
    },
  ],
  forms: [
    {
      file: "invite.tsx",
      code: `const form = useZodForm(
  z.object({ email: z.email(), role: z.enum(ROLES) }),
);

<FormInputField control={form.control} name="email" label="Email" />
<FormSelectField control={form.control} name="role" options={roles} />`,
    },
  ],
  table: [
    {
      file: "members.tsx",
      code: `<DataTable
  columns={columns}
  data={members}
  getRowId={(row) => row.id}
  enableRowSelection
  rowSelection={selected}
  onRowSelectionChange={setSelected}
/>`,
    },
  ],
  components: [
    {
      file: "settings.tsx",
      code: `import { Checkbox, Progress, Slider, Switch } from "@anbase/components";

<Switch defaultChecked size="sm" />
<Checkbox defaultChecked />
<Slider value={volume} onValueChange={setVolume} />
<Progress value={volume[0]} />`,
    },
  ],
  ui: [
    {
      file: "globals.css",
      lang: "css",
      code: `@import "tailwindcss";
@import "@anbase/ui/tokens.css";

:root {
  --primary: #0a55e0;
  --radius: 0.375rem;
}`,
    },
  ],
  primitives: [
    {
      file: "tabs.tsx",
      code: `import { TabsContent, TabsList, TabsRoot, TabsTrigger } from "@anbase/primitives";

<TabsRoot defaultValue="members">
  <TabsList>
    <TabsTrigger value="members">Members</TabsTrigger>
  </TabsList>
  <TabsContent value="members">4 people</TabsContent>
</TabsRoot>`,
    },
  ],
  errors: [
    {
      file: "handler.ts",
      code: `import { NotFoundError, statusFor, toErrorBody } from "@anbase/errors";

const error = new NotFoundError("Project not found");

statusFor(error); // 404
toErrorBody(error, requestId);`,
    },
  ],
  "version-gate": [
    {
      file: "gate.ts",
      code: `import { checkVersion } from "@anbase/version-gate";

const result = checkVersion(clientVersion, {
  minimumVersion: "1.3.0",
  recommendedVersion: "1.6.0",
});`,
    },
  ],
  durable: [
    {
      file: "order.ts",
      code: `import { inProcessExecutor } from "@anbase/durable";

await inProcessExecutor().run({
  name: "order",
  handler: async ({ input, step }) => {
    await step.run("Charge card", () => charge(input));
    await step.run("Send email", () => sendReceipt(input));
  },
}, order);`,
    },
  ],
  egress: [
    {
      file: "guard.ts",
      code: `import { classifyAddress, isAllowedByPolicy } from "@anbase/egress";

for (const ip of addresses) {
  const kind = classifyAddress(ip);
  console.log(ip, kind, isAllowedByPolicy(kind, "public_only"));
}`,
    },
    { file: "Output", output: true, code: egressOut },
  ],
  cli: [
    {
      file: "Terminal",
      lang: "bash",
      code: `bunx @anbase/cli init my-app --preset api
bunx anbase add cache
bunx anbase doctor`,
    },
    {
      file: "--json",
      lang: "json",
      code: `{
  "ok": false,
  "command": "add",
  "error": {
    "code": "NOT_A_PROJECT",
    "next": [{ "command": "anbase init <app-name> --preset <id> --yes" }]
  }
}`,
    },
  ],
};
