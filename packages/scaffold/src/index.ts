export type { MergeRecordedAnswersOptions } from "./answers";
export { mergeRecordedAnswers } from "./answers";
export {
  BASE_DIR,
  basePath,
  deleteBase,
  deleteBaseTree,
  readBase,
  writeBase,
} from "./base";
export type { FloorGroup } from "./bump-target";
export { FLOOR_GROUPS, isFloorBump } from "./bump-target";
export {
  CHAIN_EDIT_REFUSAL,
  CHAIN_EDIT_REFUSALS,
  CHAIN_POSITION,
  CHAIN_POSITIONS,
  type ChainEditRefusal,
  type ChainEditResult,
  type ChainMount,
  type ChainPosition,
  DEFAULT_CHAIN_MOUNT,
  IMPORT_POSITION,
  IMPORT_POSITIONS,
  type ImportPosition,
  mountInChain,
  unmountFromChain,
} from "./chain-mount";
export type {
  CiClassifier,
  ColorFormat,
  Colorize,
  ColorSource,
  ColorSupportOptions,
  Colors,
} from "./colors";
export {
  COLOR_FLAGS,
  COLOR_FORMATS,
  colorSupport,
  colors,
  configureColors,
  createColors,
  isCiVariableSet,
  withColors,
} from "./colors";
export type { ComposeService } from "./compose";
export {
  addService,
  hasService,
  patchService,
  removeService,
  unpatchService,
} from "./compose";
export type {
  Ctx,
  CtxOptions,
  CtxTarget,
  ProjectViewOptions,
  RecordedCommand,
} from "./ctx";
export {
  CTX_TARGET,
  CTX_TARGETS,
  createCtx,
  createProjectView,
  loadOrCreateCtx,
  SeedConflictError,
} from "./ctx";
export type {
  DryRun,
  DryRunChange,
  DryRunCommand,
  DryRunFile,
  DryRunOptions,
} from "./dry-run";
export {
  DRY_RUN_CHANGE,
  DRY_RUN_CHANGES,
  DRY_RUN_SKIPPED_NAMES,
  dryRunModules,
} from "./dry-run";
export type {
  EditOptions,
  Eol,
  JsonSerializer,
  KeyChangeOp,
  KeyEdit,
  KeyEditFailure,
  KeyEditKind,
  KeyEditor,
  KeyEditorForOptions,
  KeyEditorOptions,
  KeyFormat,
  KeyLayout,
  KeyMerge,
  KeyMergeChange,
  KeyPath,
  KeyPosition,
  KeyRemovalChange,
  KeySegment,
  KeysOf,
  KeyTree,
  KeyValueChange,
  MergeBase,
  RemoveKeyEdit,
  RemoveKeyOptions,
  SetKeyEdit,
  SetKeyOptions,
} from "./edit";
export {
  applyKeyEdits,
  DEFAULT_KEY_LAYOUT,
  detectJsonIndent,
  EOL,
  EOLS,
  editOf,
  formatKeyValue,
  isRemoval,
  isYamlIndent,
  KEY_CHANGE_OP,
  KEY_CHANGE_OPS,
  KEY_EDIT_FAILURE,
  KEY_EDIT_FAILURES,
  KEY_EDIT_KIND,
  KEY_EDIT_KINDS,
  KEY_FORMAT,
  KEY_FORMATS,
  KEY_LAYOUT_FIELDS,
  KeyEditError,
  keyEditorFor,
  keyFormatOf,
  mergeKeys,
  mergeKeyTexts,
  placedEdits,
  plainJson,
  readKey,
  removeEdit,
  removeKey,
  selectKeyEditor,
  setEdit,
  setKey,
  TAB_INDENT,
  UNSAFE_KEYS,
} from "./edit";
export type {
  EjectExportsMode,
  EjectedEntry,
  EjectSource,
  LinkStrategy,
  WorkspaceManager,
} from "./ejected";
export {
  EJECT_EXPORTS_MODE,
  EJECT_EXPORTS_MODES,
  EJECT_SOURCE,
  EJECT_SOURCES,
  LINK_STRATEGIES,
  LINK_STRATEGY,
  WORKSPACE_MANAGER,
  WORKSPACE_MANAGERS,
} from "./ejected";
export type { EnvEntry, EnvVar, MergeEnvOptions } from "./env-example";
export { commentEnvKeys, envEntry, mergeEnv } from "./env-example";
export type { ExecOptions, ExecOutput, ExecResult } from "./exec";
export { EXEC_OUTPUT, EXEC_OUTPUTS, ExecError, exec } from "./exec";
export {
  currentExecSignal,
  EXEC_KILL_GRACE_MS,
  withExecSignal,
} from "./exec-signal";
export { readsAsGenerated } from "./file-layout";
export type { WriteOptions } from "./files";
export {
  assertInsideProject,
  assertProjectPath,
  copyTemplate,
  deleteDir,
  deleteFile,
  ensureDir,
  exists,
  FileConflictError,
  interpolate,
  isProjectPath,
  normalizePath,
  PathOutsideProjectError,
  read,
  write,
} from "./files";
export type {
  GeneratedFile,
  GeneratePackageOptions,
  GeneratePackageResult,
} from "./generate-package";
export {
  generatePackage,
  InvalidPackageNameError,
  PackageAlreadyExistsError,
} from "./generate-package";
export type { FileLedger, FileTouch, FileTouchOp } from "./ledger";
export {
  applyTouches,
  createFileLedger,
  FILE_TOUCH_OP,
  FILE_TOUCH_OPS,
} from "./ledger";
export type { Logger } from "./log";
export { createLogger, withoutWarnings } from "./log";
export type { FileEntry, FileKind, Manifest, ModuleEntry } from "./manifest";
export {
  EJECTED_MANIFEST_VERSION,
  FILE_KIND,
  FILE_KINDS,
  filesOfKind,
  forgetFile,
  forgetFilesUnder,
  forgetModule,
  isAdopted,
  MANIFEST_PATH,
  MANIFEST_VERSION,
  ManifestShapeError,
  ManifestVersionError,
  manifestFile,
  markAdopted,
  newManifest,
  RESOURCES_MANIFEST_VERSION,
  readManifest,
  recordFile,
  recordModule,
  seededFilesOf,
  strictestKind,
  writeManifest,
} from "./manifest";
export type {
  MergeInput,
  MergeResult,
  MergerKind,
  TemplateMerger,
} from "./merge";
export {
  createGitMerger,
  createMerger,
  hasConflictMarkers,
  MERGER_KINDS,
  MergeError,
} from "./merge";
export type {
  Answers,
  DeepReadonly,
  EnvTask,
  Module,
  ModuleCategory,
  ModuleRevertContext,
  ModuleUpgrade,
  ProjectView,
  RefreshedFiles,
  SiblingEvent,
  TaskEnvVar,
} from "./module";
export { ENV_TASKS, MODULE_CATEGORIES } from "./module";
export type {
  ChangeReport,
  ModuleChange,
  ModuleChangeHandler,
  ModuleChangeKind,
  PendingChange,
  UpgradeNote,
} from "./module-changes";
export {
  applyChange,
  MODULE_CHANGE_KIND,
  MODULE_CHANGE_KINDS,
  ModuleChangeShapeError,
  pendingChanges,
  reportChange,
} from "./module-changes";
export type {
  CreateOnceConversion,
  ManifestShape,
  OwnershipMode,
  OwnershipPolicy,
  SeededLookup,
} from "./ownership";
export {
  convertToCreateOnce,
  isOwnershipMode,
  MANIFEST_SHAPES,
  OWNERSHIP_DEFAULTS,
  OWNERSHIP_MODE,
  OWNERSHIP_MODES,
  ownershipOf,
  ownershipPolicy,
  ownershipPolicyOf,
  planCreateOnceConversion,
} from "./ownership";
export type {
  CheckFloorsInput,
  FloorCheck,
  ModuleFloor,
  PackageFloor,
  UncheckedFloor,
  UnreadableWorkspace,
} from "./package-floors";
export {
  checkFloors,
  declaredFloors,
  FloorUnmetError,
  floorCheckWarnings,
  ModuleFloorShapeError,
  mergeBumps,
  moduleFloors,
  uncheckedFloorWarning,
  unmetFloors,
} from "./package-floors";
export type {
  FileDefaults,
  FileOptionsByPath,
  FileResolutions,
  KeyChange,
  NewKeyPlacement,
  PatchAdapter,
  PatchBase,
  PatchBaseSource,
  PatchFileOptions,
  PatchFormat,
  PatchOutcome,
  PatchSides,
  PatchStatus,
  ProjectFileOptions,
  Resolution,
} from "./patch";
export {
  DEFAULT_NEW_KEY_PLACEMENT,
  FILE_DEFAULT_FIELDS,
  fileOptionsFor,
  formatKeyPath,
  isAncestor,
  NEW_KEY_PLACEMENT,
  NEW_KEY_PLACEMENTS,
  NO_RESOLUTIONS,
  PATCH_BASE_SOURCE,
  PATCH_BASE_SOURCES,
  PATCH_FILE_OPTION_FIELDS,
  PATCH_FORMAT,
  PATCH_FORMATS,
  PATCH_STATUS,
  PATCH_STATUSES,
  patchFormatOf,
  RESOLUTION,
  RESOLUTIONS,
  selectPatchAdapter,
} from "./patch";
export type { PackageJson, PatchPkgOptions } from "./pkg";
export {
  addDep,
  addDevDep,
  addScript,
  addScripts,
  isPackageName,
  patchPkg,
  readPkg,
  serializePkg,
  writePkg,
} from "./pkg";
export type {
  ConfirmPrompt,
  InputRequiredDetails,
  MultiselectPrompt,
  PromptIo,
  PromptMode,
  PromptsApi,
  PromptTerminal,
  SelectOption,
  SelectPrompt,
  TextPrompt,
  Unattended,
} from "./prompts";
export {
  CANCELLED_MESSAGE,
  configurePrompts,
  createPrompts,
  defaultPromptMode,
  InputRequiredError,
  PROMPT_MODE,
  PROMPT_MODES,
  PromptCancelledError,
  prompts,
} from "./prompts";
export type {
  PendingBump,
  PendingBumpsInput,
  PlanBumpsOptions,
  RangeFloor,
  RangeOperator,
} from "./range-bumps";
export {
  bumpInstalls,
  pendingBumps,
  planRangeBumps,
  RANGE_OPERATORS,
  rangeFloor,
  refreshBumps,
  renderedWorkspaces,
} from "./range-bumps";
export type { StaleRefresh } from "./refresh";
export { refreshModules, staleRefreshes } from "./refresh";
export type { Render, RenderFormatter, RenderOptions } from "./render";
export {
  modulesByPath,
  RenderMissingModuleError,
  renderProject,
} from "./render";
export { RESERVED_WORDS } from "./reserved-words";
export type { ResolutionTarget, ResolvedFile } from "./resolutions";
export {
  groupResolutions,
  parseResolutionTarget,
  ResolutionTargetError,
  unmatchedTargets,
} from "./resolutions";
export {
  parseResourceEntry,
  RESOURCE_RECORD_NAME,
  type ResourceEntry,
} from "./resources";
export type {
  FormatterCommand,
  RevertOptions,
  RunCommit,
  RunOptions,
} from "./runner";
export {
  ConflictError,
  CycleError,
  checkConflicts,
  checkObserves,
  checkRequires,
  findDependents,
  MissingDependencyError,
  ModuleApplyError,
  ModuleHookError,
  ModuleNotRemovableError,
  ModuleObservesMissingError,
  ModuleRevertError,
  revert,
  run,
  runUpgradeHooks,
  topoSort,
  UpgradeHookError,
} from "./runner";
export {
  InvalidScopeError,
  isValidScope,
  mentionsScope,
  rescope,
  type ScopeRewrite,
} from "./scope";
export type { SeededPaths, SeededRemoval } from "./seeded-removal";
export {
  DEFAULT_SEEDED_REMOVAL,
  recordedSeededPaths,
  SEEDED_REMOVAL,
  SEEDED_REMOVALS,
} from "./seeded-removal";
export { addImport, wrapLayoutWithProvider } from "./tsmod";
export type {
  ApplyUpgradeOptions,
  PlanUpgradeOptions,
  UpgradeExec,
  UpgradeFile,
  UpgradePlan,
  UpgradeStatus,
  WrittenFormatter,
} from "./upgrade";
export {
  applyUpgrade,
  blockedPatches,
  planUpgrade,
  UPGRADE_STATUS,
  UPGRADE_STATUSES,
  UpgradeBlockedError,
} from "./upgrade";
export type { DroppedFile, DroppedStatus } from "./upgrade-dropped";
export { DROPPED_STATUS, DROPPED_STATUSES } from "./upgrade-dropped";
export type { DroppedFailure } from "./upgrade-dropped-apply";
export { DroppedDeleteError } from "./upgrade-dropped-apply";
export type { UpgradeHook } from "./upgrade-hooks";
export { planUpgradeHooks, UpgradeRefusedError } from "./upgrade-hooks";
export type { PendingInstall } from "./upgrade-installs";
export {
  DEPENDENCY_FIELDS,
  INSTALL_COMMAND,
  installArgs,
  isBunRemove,
  removedPackages,
  specName,
  specRange,
  uninstallArgs,
} from "./upgrade-installs";
export type { PatchedFile, UnrenderedPatch } from "./upgrade-patched";
export type { UpgradeScope, UpgradeScopeInput } from "./upgrade-scope";
export { coveredVersions, upgradeScope } from "./upgrade-scope";
export type { SeededFile, SeededStatus } from "./upgrade-seeded";
export { SEEDED_STATUS, SEEDED_STATUSES } from "./upgrade-seeded";
export { isNewerVersion, isSemverVersion } from "./version";
export type {
  ModuleWarning,
  ModuleWarningSink,
  ScaffoldWarningCode,
} from "./warnings";
export {
  assertWarningCode,
  distinctWarnings,
  InvalidWarningCodeError,
  includesWarning,
  SCAFFOLD_WARNING_CODE,
  SCAFFOLD_WARNING_CODES,
  SCAFFOLD_WARNING_HINTS,
  WARNING_CODE_PATTERN,
} from "./warnings";
