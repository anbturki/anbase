import { attr, block, type HclBlock } from "../hcl";
import { stateKey } from "../naming";
import type { TerraformSettings } from "../settings";
import type { StateBackendAdapter } from "./state-backend-port";

// An existing AWS bucket. Credentials and, without a region answer, the
// region come from the AWS environment (AWS_PROFILE, AWS_ACCESS_KEY_ID,
// AWS_REGION: developer.hashicorp.com/terraform/language/backend/s3).
function backendBlock(
  settings: TerraformSettings,
  environment: string,
): HclBlock {
  return block(
    "backend",
    ["s3"],
    [
      attr("bucket", settings.stateBucket),
      attr("key", stateKey(settings, environment)),
      attr("region", settings.stateRegion),
      attr("use_lockfile", true),
    ],
  );
}

export const s3StateBackend: StateBackendAdapter = {
  summary: "an existing AWS bucket, credentials from the AWS environment",
  ownBuckets: false,
  providers: {},
  regionValues: undefined,
  backendBlock,
  bootstrap: () => undefined,
  released: () => undefined,
  stateKeys: () => undefined,
  tfEnvironment: () => [
    "# The S3 state is reached with the AWS credentials already in the environment.",
  ],
};
