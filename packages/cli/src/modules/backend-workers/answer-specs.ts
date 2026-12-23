import type { AnswerSpecs } from "../../answers";
import { BACKEND_DIR } from "../paths";
import {
  observabilityAnswerSpecs,
  SERVICES_ANSWER_SPEC,
  workersAnswerSpecs,
} from "../workers";
import { DEFAULT_DEPLOY_SCRIPTS } from "../workers/scripts";
import {
  BUILD_OUTDIR_ANSWER,
  BUILD_OUTDIR_FORMAT,
  BUILD_OUTDIR_PATTERN,
  BUILD_OUTDIR_PER_ENVIRONMENT_ANSWER,
  BUILD_OUTDIR_PER_ENVIRONMENT_RECORDED_BEFORE,
  DEFAULT_BUILD_OUTDIR,
  DEFAULT_BUILD_OUTDIR_PER_ENVIRONMENT,
} from "./build-outdir";
import { CONTAINER_ANSWER_SPECS } from "./container-answers";
import { DURABLE_OBJECT_ANSWER_SPECS } from "./durable-object-answers";
import { MODULE_ID, TARGET } from "./plan";
import { WORKFLOW_ANSWER_SPECS } from "./workflow-answers";
import {
  WORKER_TYPES_PATH_SPEC,
  WORKFLOW_JOBS_FILE_SPEC,
} from "./workflow-paths";

export const BACKEND_WORKERS_ANSWER_SPECS: AnswerSpecs = {
  ...workersAnswerSpecs(TARGET),
  deployScripts: {
    kind: "boolean",
    description:
      "Generate deploy/upload scripts; false keeps only a build:worker script for IaC-owned Workers. With environments each becomes <script>:<env> (wrangler --env <env>), and the bare one fails naming them, unless topLevelRelease keeps it releasing the top-level Worker (default: true).",
    default: DEFAULT_DEPLOY_SCRIPTS,
  },
  [BUILD_OUTDIR_ANSWER]: {
    kind: "text",
    pattern: BUILD_OUTDIR_PATTERN,
    format: BUILD_OUTDIR_FORMAT,
    description: `Where build:worker (deployScripts=false) writes the bundle, relative to ${BACKEND_DIR}; ignored in ${BACKEND_DIR}/.gitignore unless under a dist directory (default: ${DEFAULT_BUILD_OUTDIR}).`,
    default: DEFAULT_BUILD_OUTDIR,
  },
  [BUILD_OUTDIR_PER_ENVIRONMENT_ANSWER]: {
    kind: "boolean",
    description: `With environments, each build:worker:<env> writes <buildOutdir>/<env>, so builds run side by side keep every bundle; false writes them all to <buildOutdir> (default: ${DEFAULT_BUILD_OUTDIR_PER_ENVIRONMENT}; false for a project recorded before ${MODULE_ID} ${BUILD_OUTDIR_PER_ENVIRONMENT_RECORDED_BEFORE.version}, which shared one directory).`,
    default: DEFAULT_BUILD_OUTDIR_PER_ENVIRONMENT,
    recordedBefore: BUILD_OUTDIR_PER_ENVIRONMENT_RECORDED_BEFORE,
  },
  ...observabilityAnswerSpecs(MODULE_ID),
  services: SERVICES_ANSWER_SPEC,
  ...WORKFLOW_ANSWER_SPECS,
  workflowJobsFile: WORKFLOW_JOBS_FILE_SPEC,
  workerTypesPath: WORKER_TYPES_PATH_SPEC,
  ...DURABLE_OBJECT_ANSWER_SPECS,
  ...CONTAINER_ANSWER_SPECS,
};
