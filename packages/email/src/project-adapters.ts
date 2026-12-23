import type { Logger } from "@anbase/logger";
import type { EmailPort } from "./email-port";
import { InvalidEmailConfigError } from "./errors";
import type { EmailExtensions } from "./extension-points";
import { EMAIL_PROVIDERS } from "./select-email-port";

export type EmailAdapterFactory = (logger: Logger) => EmailPort;

/** A project's own adapters, keyed by the provider name that selects each. */
export type EmailAdapterFactories = Readonly<
  Record<string, EmailAdapterFactory>
>;

/** What a project's seeded email extension file exports: extensions plus its own adapters. */
export interface EmailProjectExtension extends EmailExtensions {
  readonly adapters?: EmailAdapterFactories;
}

const BUILT_IN: ReadonlySet<string> = new Set(EMAIL_PROVIDERS);

export const EMAIL_ADAPTER_NAME_TAKEN = "EMAIL_ADAPTER_NAME_TAKEN";

/** A project adapter reuses a built-in provider name, so EMAIL_PROVIDER could not tell them apart. */
export class EmailAdapterNameError extends InvalidEmailConfigError {
  readonly code = EMAIL_ADAPTER_NAME_TAKEN;
  readonly names: readonly string[];

  constructor(names: readonly string[]) {
    super(
      `email adapters ${names.join(", ")} reuse a built-in provider name; rename them (built-in: ${EMAIL_PROVIDERS.join(", ")})`,
    );
    this.name = "EmailAdapterNameError";
    this.names = names;
  }
}

/**
 * The project adapter `provider` names, or undefined when it names none, so the
 * built-in providers apply. A project adapter may not reuse a built-in name.
 */
export function projectEmailAdapter(
  adapters: EmailAdapterFactories | undefined,
  provider: string | null | undefined,
): EmailAdapterFactory | undefined {
  const shadowing = Object.keys(adapters ?? {}).filter((name) =>
    BUILT_IN.has(name),
  );
  if (shadowing.length) throw new EmailAdapterNameError(shadowing);
  const unnamed = provider === undefined || provider === null;
  if (unnamed || adapters === undefined) return undefined;
  return Object.hasOwn(adapters, provider) ? adapters[provider] : undefined;
}
