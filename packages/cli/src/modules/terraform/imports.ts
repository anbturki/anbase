import { TERRAFORM_MODULE_ID } from "./constants";
import { attr, block, comment, expr, type HclItem, type HclValue } from "./hcl";

/** An import block: the address it fills and the id its provider imports by. */
export interface ImportTarget {
  readonly to: string;
  readonly id: HclValue;
}

export const IMPORT_ANSWERS = {
  root: "imports",
  bootstrap: "bootstrapImports",
} as const;

export type ImportAnswer = (typeof IMPORT_ANSWERS)[keyof typeof IMPORT_ANSWERS];

/** The id an entry must carry: a provider id nothing in the config holds. */
export function requiredId(
  answer: ImportAnswer,
  entry: string,
  id: string | undefined,
  what: string,
): string {
  if (id !== undefined) return id;
  throw new Error(
    `${TERRAFORM_MODULE_ID}: ${answer} entry ${entry} needs its ${what}: ${entry}=<id>.`,
  );
}

/** An entry whose import id comes from the config takes none. */
export function noId(
  answer: ImportAnswer,
  entry: string,
  id: string | undefined,
): void {
  if (id === undefined) return;
  throw new Error(
    `${TERRAFORM_MODULE_ID}: ${answer} entry ${entry} takes its import id from the config; drop =${id}.`,
  );
}

/** Resolves a part's import block; tree passes each adapter's own. */
export type ImportResolver = (
  part: string,
  id: string | undefined,
) => ImportTarget;

/** A root's import blocks for its entries, and a warning for each entry naming a part it does not render. */
export function rootImports(
  entries: readonly {
    readonly part: string;
    readonly id: string | undefined;
  }[],
  rendered: ReadonlySet<string>,
  resolve: ImportResolver,
  describe: (part: string) => string,
): { readonly targets: ImportTarget[]; readonly warnings: string[] } {
  const targets: ImportTarget[] = [];
  const warnings: string[] = [];
  for (const { part, id } of entries) {
    if (rendered.has(part)) {
      targets.push(resolve(part, id));
      continue;
    }
    warnings.push(
      `${TERRAFORM_MODULE_ID}: ${IMPORT_ANSWERS.root} names ${describe(part)}, which that root does not render, so nothing imports it; drop the entry.`,
    );
  }
  return { targets, warnings };
}

/**
 * Import blocks are idempotent: once the resource is in state, a plan
 * imports nothing more (developer.hashicorp.com/terraform/language/import/single-resource).
 */
export function importItems(targets: readonly ImportTarget[]): HclItem[] {
  if (!targets.length) return [];
  return [
    comment(
      `Resources that already exist, adopted rather than created: a plan lists each as "will be imported". Drop the terraform.${IMPORT_ANSWERS.root} or terraform.${IMPORT_ANSWERS.bootstrap} entries once that apply has run.`,
    ),
    ...targets.map((target) =>
      block("import", [], [attr("to", expr(target.to)), attr("id", target.id)]),
    ),
  ];
}
