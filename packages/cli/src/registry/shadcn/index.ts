export {
  buildShadcnRegistry,
  type ShadcnRegistry,
  type ShadcnRegistryInput,
  shadcnRegistryFiles,
  sourceItems,
} from "./catalog";
export { PACKAGE_EXPORT_GROUPS } from "./components-exports";
export { copySourceItem, shadcnFile } from "./copy-source";
export {
  SHADCN_CATALOG_NAME,
  SHADCN_NAME_PLACEHOLDER,
  SHADCN_REGISTRY_DEFAULTS,
  SHADCN_REGISTRY_OUT_DIR,
  SHADCN_SCHEMA_URL,
  type ShadcnRegistryOptions,
  TARGET_DIRECTORIES,
  type TargetDirectory,
} from "./defaults";
export {
  resolveShadcnOptions,
  SHADCN_TEXT_OPTIONS,
  type ShadcnOptionProblem,
  type ShadcnTextOption,
  shadcnOptionProblems,
} from "./options";
export { packageItem, packageItemName } from "./package-item";
export * from "./types";
