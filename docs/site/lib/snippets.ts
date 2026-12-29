import { classifyAddress, isAllowedByPolicy } from "@anbase/egress";

export const INSTALL = "cd my-app\nbun install\nbun run setup";

/** One idea: a title of a few words and the lines that show it. */
export type Step = { title?: string; code: string };
export type Snippet = {
  file: string;
  lang: string;
  steps: Step[];
  output?: boolean;
};

const ADDRESSES = ["8.8.8.8", "127.0.0.1", "169.254.169.254"];

const egressOutput = ADDRESSES.map((ip) => {
  const kind = classifyAddress(ip);
  const allowed = isAllowedByPolicy(kind, "public_only");
  return `${ip.padEnd(17)}${kind.padEnd(12)}${allowed ? "allowed" : "blocked"}`;
}).join("\n");

/** Short examples, by package. A package without one shows its install command. */
export const SNIPPETS: Record<string, Snippet[]> = {
  "rate-limit": [
    {
      file: "limiter.ts",
      lang: "ts",
      steps: [
        {
          title: "Allow 5 requests per 10 seconds",
          code: "const limiter = memoryRateLimiter({ limit: 5, windowMs: 10_000 });",
        },
        {
          title: "Count one",
          code: `const result = await limiter.admit(userId);
if (!result.allowed) retryIn(result.retryAfterMs);`,
        },
      ],
    },
  ],
  cache: [
    {
      file: "cache.ts",
      lang: "ts",
      steps: [
        {
          title: "Keep values for a minute",
          code: "const cache = memoryCache({ defaultTtlMs: 60_000 });",
        },
        {
          title: "Read, or fetch once and store",
          code: 'const user = await cache.getOrSet("user:1", 30_000, fetchUser);',
        },
      ],
    },
    {
      file: "Redis",
      lang: "ts",
      steps: [
        {
          title: "On a server",
          code: 'redisCache({ provider: "bun", url });',
        },
        {
          title: "On Workers",
          code: 'redisCache({ provider: "upstash", url, token });',
        },
      ],
    },
  ],
  forms: [
    {
      file: "invite.tsx",
      lang: "tsx",
      steps: [
        {
          title: "Describe the values",
          code: "const form = useZodForm(z.object({ email: z.email() }));",
        },
        {
          title: "Add a field",
          code: '<FormInputField control={form.control} name="email" label="Email" />',
        },
      ],
    },
  ],
  table: [
    {
      file: "members.tsx",
      lang: "tsx",
      steps: [
        {
          title: "Show rows",
          code: "<DataTable columns={columns} data={members} />",
        },
        {
          title: "Let people select them",
          code: `<DataTable
  enableRowSelection
  rowSelection={selected}
  onRowSelectionChange={setSelected}
/>`,
        },
      ],
    },
  ],
  components: [
    {
      file: "settings.tsx",
      lang: "tsx",
      steps: [
        {
          title: "Import what you use",
          code: 'import { Slider, Switch } from "@anbase/components";',
        },
        {
          title: "Place it",
          code: `<Switch defaultChecked size="sm" />
<Slider value={volume} onValueChange={setVolume} />`,
        },
      ],
    },
  ],
  ui: [
    {
      file: "globals.css",
      lang: "css",
      steps: [
        {
          title: "Load the tokens",
          code: `@import "tailwindcss";
@import "@anbase/ui/tokens.css";`,
        },
        {
          title: "Set your own",
          code: `:root {
  --primary: #0b7a53;
  --radius: 0.625rem;
}`,
        },
      ],
    },
  ],
  primitives: [
    {
      file: "tabs.tsx",
      lang: "tsx",
      steps: [
        {
          title: "The tabs",
          code: `<TabsRoot defaultValue="members">
  <TabsList>
    <TabsTrigger value="members">Members</TabsTrigger>
  </TabsList>
</TabsRoot>`,
        },
        {
          title: "What each one shows",
          code: '<TabsContent value="members">4 people</TabsContent>',
        },
      ],
    },
  ],
  errors: [
    {
      file: "handler.ts",
      lang: "ts",
      steps: [
        {
          title: "Create one",
          code: 'const error = new NotFoundError("Project not found");',
        },
        {
          title: "Turn it into a response",
          code: `statusFor(error); // 404
toErrorBody(error, requestId);`,
        },
      ],
    },
  ],
  "version-gate": [
    {
      file: "gate.ts",
      lang: "ts",
      steps: [
        {
          title: "Check a client",
          code: `const result = checkVersion(clientVersion, {
  minimumVersion: "1.3.0",
  recommendedVersion: "1.6.0",
});`,
        },
        {
          title: "Refuse an old one",
          code: "if (result.belowMinimum) refuse();",
        },
      ],
    },
  ],
  durable: [
    {
      file: "order.ts",
      lang: "ts",
      steps: [
        {
          title: "Name each step",
          code: `async function handler({ input, step }) {
  await step.run("Charge card", () => charge(input));
  await step.run("Send email", () => sendReceipt(input));
}`,
        },
        {
          title: "Run the job",
          code: 'await inProcessExecutor().run({ name: "order", handler }, order);',
        },
      ],
    },
  ],
  egress: [
    {
      file: "guard.ts",
      lang: "ts",
      steps: [
        {
          title: "Classify an address",
          code: "const kind = classifyAddress(ip);",
        },
        {
          title: "Allow public ones only",
          code: 'isAllowedByPolicy(kind, "public_only");',
        },
      ],
    },
    {
      file: "Output",
      lang: "text",
      output: true,
      steps: [{ code: egressOutput }],
    },
  ],
  cli: [
    {
      file: "Terminal",
      lang: "bash",
      steps: [
        {
          title: "Create a project",
          code: "bunx @anbase/cli init my-app --preset api",
        },
        { title: "Install and set up", code: INSTALL },
        { title: "Add a module", code: "bunx anbase add cache" },
        { title: "Check the project", code: "bunx anbase doctor" },
      ],
    },
  ],
};
