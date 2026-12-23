import { type AccountToken, tokenResource } from "../cloudflare-account";
import { comment, type HclItem } from "../hcl";
import { output } from "../parts";
import {
  ACCESS_KEY_ID_SUFFIX,
  SECRET_ACCESS_KEY_SUFFIX,
} from "../state/r2-buckets";
import { bucketTokenKeys } from "./cloudflare-extra-tokens";

/** What a token set adds so each bucket-scoped token's R2 S3 key pair reaches the keys dir. */
export interface BucketCredentials {
  readonly outputs: readonly HclItem[];
  readonly keyScript: string;
  readonly secretOutputs: readonly string[];
}

const NONE: BucketCredentials = {
  outputs: [],
  keyScript: "",
  secretOutputs: [],
};

// R2 S3 credentials derive from a token: key id = token id, secret =
// sha256(token value) (developers.cloudflare.com/r2/api/tokens/).
function credentialsExpression(group: string, keys: readonly string[]): string {
  const token = `${tokenResource(group)}[key]`;
  return `{
    for key in ${JSON.stringify(keys)} : key => {
      access_key_id     = ${token}.id
      secret_access_key = ${token}.value == null ? null : sha256(${token}.value)
    }
  }`;
}

function keyScript(outputName: string): string {
  return `for job in $(jq -r '.${outputName}.value | keys[]' <<<"$outputs"); do
  write_key "CLOUDFLARE_$(upper "$job")${ACCESS_KEY_ID_SUFFIX}" ".${outputName}.value.$job.access_key_id"
  write_key "CLOUDFLARE_$(upper "$job")${SECRET_ACCESS_KEY_SUFFIX}" ".${outputName}.value.$job.secret_access_key"
done`;
}

/** Nothing unless a token has a bucket scope, so other trees stay as they were. */
export function bucketCredentials(
  group: string,
  tokens: readonly AccountToken[],
): BucketCredentials {
  const keys = bucketTokenKeys(tokens);
  if (!keys.length) return NONE;
  const outputName = `${group}_bucket_credentials`;
  return {
    outputs: [
      comment(
        "R2 S3 key pairs of the bucket-scoped tokens: the token id and sha256 of its value.",
      ),
      output(outputName, credentialsExpression(group, keys), true),
    ],
    keyScript: keyScript(outputName),
    secretOutputs: [outputName],
  };
}
