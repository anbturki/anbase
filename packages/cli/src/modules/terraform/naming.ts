import { valueIn } from "./per-environment";
import type { TerraformSettings } from "./settings";

export const STATE_KEY_FILE = "terraform.tfstate";
export const STATE_BUCKET_SUFFIX = "tfstate";

export function stateKey(
  settings: TerraformSettings,
  environment: string,
): string {
  const key = `${environment}/${STATE_KEY_FILE}`;
  return settings.stateKeyPrefix === undefined
    ? key
    : `${settings.stateKeyPrefix}/${key}`;
}

/** The `region` answer's value for an adapter's target in one environment; undefined leaves it to the provider. */
export function regionFor(
  settings: TerraformSettings,
  target: string,
  environment: string,
): string | undefined {
  const values = settings.regions.get(target);
  return values === undefined ? undefined : valueIn(values, environment);
}
