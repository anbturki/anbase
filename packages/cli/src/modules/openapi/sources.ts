import { SEEDED_HEADER } from "../extension";
import type { RoutesFile } from "../routes-barrel";
import {
  OPENAPI_GATE,
  OPENAPI_UI,
  type OpenapiExtension,
  type OpenapiPlan,
  type OpenapiUi,
} from "./answers";
import {
  OPENAPI_LIB_DIR,
  OPENAPI_LIB_FILE,
  OPENAPI_LIB_PATH,
  OPENAPI_PACKAGE,
} from "./paths";

export { OPENAPI_LIB_FILE, OPENAPI_LIB_PATH, OPENAPI_PACKAGE };

const CONFIG_TYPE = "ElysiaOpenAPIConfig";
const EXCLUDES_CONST = "EXCLUDED_PATHS";

export const OPENAPI_MOUNT: RoutesFile = {
  ...OPENAPI_LIB_FILE,
  dir: OPENAPI_LIB_DIR,
};

const PROVIDER_SOURCE: Readonly<Record<OpenapiUi, string>> = {
  [OPENAPI_UI.scalar]: `"${OPENAPI_UI.scalar}"`,
  [OPENAPI_UI["swagger-ui"]]: `"${OPENAPI_UI["swagger-ui"]}"`,
  [OPENAPI_UI.none]: "null",
};

export function extensionPath(extension: OpenapiExtension): string {
  return `${OPENAPI_LIB_DIR}/${extension.file}.ts`;
}

const SPECIFIER = /from "([^"]+)"/;

// The order biome's import sorting gives packages: by specifier.
function bySpecifier(a: string, b: string): number {
  const specifier = (line: string) => SPECIFIER.exec(line)?.[1] ?? "";
  return specifier(a) < specifier(b) ? -1 : 1;
}

function stringList(values: readonly string[]): string {
  return `[${values.map((value) => JSON.stringify(value)).join(", ")}]`;
}

function enabledSource(plan: OpenapiPlan): string {
  if (plan.production) return "true";
  const variable = `process.env.${plan.enableEnv} === ${JSON.stringify(OPENAPI_GATE.enabledValue)}`;
  const test = `process.env.${OPENAPI_GATE.nodeEnvVariable} === ${JSON.stringify(OPENAPI_GATE.testNodeEnv)}`;
  return `${variable} || ${test}`;
}

function gateComment(plan: OpenapiPlan): string {
  if (plan.production)
    return "// Served in every environment (the openapi.production answer).";
  return `// Served only where ${plan.enableEnv} is "${OPENAPI_GATE.enabledValue}" or under a test runner, so a deploy
// that sets neither serves nothing.`;
}

function infoSource(plan: OpenapiPlan, spread: string): string {
  return `{
      title: ${JSON.stringify(plan.title)},
      version: ${JSON.stringify(plan.version)},
      description: ${JSON.stringify(plan.description)},${spread}
    }`;
}

// The extension's own exclude.paths join the generated ones instead of replacing them.
function excludeSource(plan: OpenapiPlan): string | undefined {
  if (plan.extension) {
    return `\n  exclude: { ...exclude, paths: [...${EXCLUDES_CONST}, ...[exclude?.paths ?? []].flat()] },`;
  }
  if (!plan.excludes.length) return undefined;
  return `\n  exclude: { paths: ${EXCLUDES_CONST} },`;
}

/** apps/backend/src/lib/openapi.ts: the document and page, mounted first on the routes barrel. */
export function openapiLibSource(plan: OpenapiPlan): string {
  const extension = plan.extension;
  const imports = [
    `import { openapi } from "${OPENAPI_PACKAGE}";`,
    `import { z } from "zod";`,
  ].sort(bySpecifier);
  if (extension) {
    imports.push(
      `import { ${extension.exported} } from "./${extension.file}";`,
    );
  }
  const exclude = excludeSource(plan);
  const excludes = exclude
    ? `\nconst ${EXCLUDES_CONST}: string[] = ${stringList(plan.excludes)};\n`
    : "";
  const rest = extension
    ? `\nconst { documentation, exclude, ...options } = ${extension.exported};\n`
    : "";
  const documentation = extension
    ? `{
    ...documentation,
    info: ${infoSource(plan, "\n      ...documentation?.info,")},
  }`
    : `{
    info: ${infoSource(plan, "")},
  }`;
  const spread = extension ? "\n  ...options," : "";
  return `${imports.join("\n")}
${excludes}${rest}
${gateComment(plan)}
// zod route schemas need mapJsonSchema; TypeBox (t) schemas are read as they are.
export const ${OPENAPI_LIB_FILE.exported} = openapi({
  enabled: ${enabledSource(plan)},
  path: "${plan.path}",
  specPath: "${plan.specPath}",
  provider: ${PROVIDER_SOURCE[plan.ui]},
  documentation: ${documentation},${exclude ?? ""}
  mapJsonSchema: { zod: z.toJSONSchema },${spread}
});
`;
}

/** The project-owned options file, seeded once. */
export function openapiExtensionSeed(extension: OpenapiExtension): string {
  return `${SEEDED_HEADER}
import type { ${CONFIG_TYPE} } from "${OPENAPI_PACKAGE}";

// Spread last into openapi() in ./${OPENAPI_LIB_FILE.file}, so these win: documentation
// (servers, tags, components.securitySchemes; its info merges), scalar, swagger,
// references, enabled. exclude merges: its paths join the generated ones.
export const ${extension.exported}: Partial<${CONFIG_TYPE}<boolean, string>> = {};
`;
}
