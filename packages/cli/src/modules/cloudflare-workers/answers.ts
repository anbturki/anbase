import type { AnswerSpecs, RecordedBefore } from "../../answers";
import {
  CLOUDFLARE_WORKERS_MODULE_ID,
  OBSERVABILITY,
  type ObservabilityAnswers,
  observabilityAnswerSpecs,
  SERVICES_ANSWER_SPEC,
  type WorkersAnswers,
  workersAnswerSpecs,
} from "../workers";
import { DEFAULT_DEPLOY_SCRIPTS } from "../workers/scripts";
import { CLOUDFLARE_WORKERS_TARGET } from "../workers/targets";
import { API_BINDING_SPEC } from "./services";
import { CLIENT_TYPES_PATH_SPEC, TYPES_PATH_ANSWER } from "./types-path";

export interface CloudflareWorkersAnswers
  extends WorkersAnswers,
    ObservabilityAnswers {
  deployScripts?: boolean;
  images?: boolean;
  services?: string;
  apiBinding?: string;
  [TYPES_PATH_ANSWER]?: string;
}

export const DEFAULT_IMAGES = true;

// Before 0.5.0 this module wrote no observability key, and a deploy without
// one sends enabled: false (wrangler-dist/cli.js, `worker.observability ??
// { enabled: false }`). Workers Logs are billed, so a project recorded then
// keeps them off until it opts in.
const OBSERVABILITY_RECORDED_BEFORE: RecordedBefore<string> = {
  version: "0.5.0",
  value: OBSERVABILITY.off,
};

export const CLOUDFLARE_WORKERS_ANSWER_SPECS: AnswerSpecs = {
  ...workersAnswerSpecs(CLOUDFLARE_WORKERS_TARGET),
  deployScripts: {
    kind: "boolean",
    description:
      "Generate deploy/upload scripts; false keeps only a build:worker script for IaC-owned Workers. With environments each becomes <script>:<env> (--env <env>), and the bare one fails naming them, unless topLevelRelease keeps it releasing the top-level Worker (default: true).",
    default: DEFAULT_DEPLOY_SCRIPTS,
  },
  ...observabilityAnswerSpecs(
    CLOUDFLARE_WORKERS_MODULE_ID,
    OBSERVABILITY_RECORDED_BEFORE,
  ),
  images: {
    kind: "boolean",
    description:
      "Keep the IMAGES binding (Cloudflare Images, billed) for next/image optimization (default: true).",
    default: DEFAULT_IMAGES,
  },
  services: SERVICES_ANSWER_SPEC,
  apiBinding: API_BINDING_SPEC,
  [TYPES_PATH_ANSWER]: CLIENT_TYPES_PATH_SPEC,
};
