import { BadRequestError, ConflictError } from "@anbase/errors";
import type { Logger } from "@anbase/logger";
import { defineTool, TOOL_EFFECT } from "@anbase/mcp";
import type { McpServer } from "@anbase/mcp/server";
import {
  generatePackage,
  InvalidPackageNameError,
  PackageAlreadyExistsError,
} from "@anbase/scaffold";
import { z } from "zod";

const inputSchema = z.object({
  name: z.string().describe("kebab-case package name, becomes @anbase/<name>"),
  description: z.string().describe("One-line package.json description"),
  dryRun: z
    .boolean()
    .optional()
    .describe("Preview the file set without writing or validating anything"),
});

const outputSchema = z.object({
  packageDir: z.string(),
  files: z.array(z.object({ path: z.string(), content: z.string() })),
  written: z.boolean(),
});

export function registerGeneratePackage(
  server: McpServer,
  logger: Logger,
  repoRoot: string,
): void {
  defineTool(
    server,
    logger,
    {
      name: "generate_package",
      title: "Generate a new @anbase/* package",
      description:
        "Scaffolds a new @anbase/* package inside the anbase monorepo: package.json, tsconfig.json, tsconfig.build.json, a turbo.json that hashes the package's skill into its build, and an empty src/index.ts, following the exact shape every existing package uses. Without dryRun, also runs bun install, typecheck, the boundary check, and a format pass against the new package. Only works inside the anbase repo itself.",
      input: inputSchema,
      output: outputSchema,
      behaviour: { effect: TOOL_EFFECT.write, openWorld: true },
    },
    async () => {},
    async ({ name, description, dryRun }) => {
      try {
        return await generatePackage({ name, description, repoRoot, dryRun });
      } catch (err) {
        if (err instanceof InvalidPackageNameError) {
          throw new BadRequestError(err.message);
        }
        if (err instanceof PackageAlreadyExistsError) {
          throw new ConflictError(err.message);
        }
        throw err;
      }
    },
  );
}
