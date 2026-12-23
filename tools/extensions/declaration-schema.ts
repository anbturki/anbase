import { z } from "zod";
import {
  EXEMPTION_REASONS,
  type ExtensionPointsDeclaration,
  RUNGS,
} from "../../packages/extend/src/declaration";

const name = z.string().min(1);
const names = z.array(name);

function rung<T extends z.ZodType>(shape: T) {
  return z.union([
    shape,
    z.object({ exempt: z.enum(EXEMPTION_REASONS), note: name }).strict(),
  ]);
}

export const declarationSchema = z
  .object({
    package: name,
    options: rung(z.object({ defaults: names }).strict()),
    adapters: rung(
      z
        .object({
          ports: z.array(
            z
              .object({
                port: name,
                registry: name.optional(),
                factory: name.optional(),
              })
              .strict(),
          ),
        })
        .strict(),
    ),
    hooks: rung(
      z.object({ operations: names, points: names, entry: name }).strict(),
    ),
    overrides: rung(z.object({ points: names, entry: name }).strict()),
    plugins: rung(z.object({ entry: name }).strict()),
    legacy: z
      .array(
        z.object({ option: name, entry: name, rung: z.enum(RUNGS) }).strict(),
      )
      .optional(),
  })
  .strict();

export type ParsedDeclaration = z.infer<typeof declarationSchema>;

/** Compile-time: what the schema accepts is a declaration the package type allows. */
export const SCHEMA_MATCHES_TYPE: (
  parsed: ParsedDeclaration,
) => ExtensionPointsDeclaration = (parsed) => parsed;
