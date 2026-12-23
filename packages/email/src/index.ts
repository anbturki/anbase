export {
  CLOUDFLARE_EMAIL_DEFAULTS,
  type CloudflareEmailConfig,
  cloudflareEmailAdapter,
} from "./adapters/cloudflare";
export {
  type CloudflareBindingEmailConfig,
  cloudflareBindingEmailAdapter,
  type SendEmailBinding,
  type SendEmailBindingAddress,
  type SendEmailBindingMessage,
} from "./adapters/cloudflare-binding";
export { loggingEmailAdapter } from "./adapters/logging";
export type {
  EmailAddress,
  EmailPort,
  SendEmailInput,
  SendEmailResult,
} from "./email-port";
export {
  EmailBindingSendError,
  EmailRejectedError,
  EmailSendError,
  EmailTimeoutError,
  InvalidEmailConfigError,
  InvalidEmailLinkError,
  InvalidEmailMessageError,
} from "./errors";
export { extendEmailPort } from "./extend-email-port";
export {
  EMAIL_EXTENSION_EXTRA_KEYS,
  EMAIL_EXTENSION_POINTS,
  EMAIL_HOOK_POINTS,
  EMAIL_OPERATION,
  EMAIL_OPERATIONS,
  EMAIL_OVERRIDE_POINTS,
  type EmailExtensions,
  type EmailHookContext,
  type EmailHookPoint,
  type EmailHookSignatures,
  type EmailHooks,
  type EmailOperation,
  type EmailOverridePoint,
  type EmailOverrideSignatures,
  type EmailOverrides,
  type EmailPlugin,
} from "./extension-points";
export {
  cacheEmailIdempotencyStore,
  type IdempotencyCache,
} from "./idempotency/cache-store";
export {
  EMAIL_IDEMPOTENCY_FAILURES,
  EmailIdempotencyError,
  type EmailIdempotencyFailure,
} from "./idempotency/idempotency-error";
export {
  EMAIL_IDEMPOTENCY_STATE,
  EMAIL_IDEMPOTENCY_STATES,
  type EmailIdempotencyRecord,
  type EmailIdempotencyState,
  type EmailIdempotencyStore,
} from "./idempotency/idempotency-store";
export {
  MEMORY_IDEMPOTENCY_STORE_DEFAULTS,
  type MemoryIdempotencyStoreOptions,
  memoryEmailIdempotencyStore,
} from "./idempotency/memory-store";
export {
  EMAIL_BINDING_REFUSED_CODES,
  type EmailBindingRefusedCode,
  provesNothingWasSent,
} from "./idempotency/not-sent";
export { emailSendCause, ignoreRecordError } from "./idempotency/settle";
export {
  EMAIL_IDEMPOTENCY_DEFAULTS,
  type EmailIdempotencyOptions,
  withEmailIdempotency,
} from "./idempotency/with-email-idempotency";
export {
  InvalidUnsubscribeUrlError,
  LIST_UNSUBSCRIBE_HEADER,
  LIST_UNSUBSCRIBE_POST_HEADER,
  LIST_UNSUBSCRIBE_POST_VALUE,
  oneClickUnsubscribeHeaders,
} from "./one-click-unsubscribe";
export {
  EMAIL_ADAPTER_NAME_TAKEN,
  type EmailAdapterFactories,
  type EmailAdapterFactory,
  EmailAdapterNameError,
  type EmailProjectExtension,
  projectEmailAdapter,
} from "./project-adapters";
export {
  createEmailPort,
  EMAIL_PROVIDERS,
  type EmailConfig,
  type EmailProvider,
} from "./select-email-port";
export {
  DEFAULT_EMAIL_LOCALE,
  EMAIL_BLOCK_KINDS,
  EMAIL_COLOR_SCHEME,
  EMAIL_COLOR_SCHEMES,
  EMAIL_DIRECTIONS,
  EMAIL_TEXT_CODE_PLACEHOLDERS,
  EMAIL_TEXT_LINK_PLACEHOLDERS,
  type EmailBlock,
  type EmailBlockKind,
  type EmailColorScheme,
  type EmailContent,
  type EmailDirection,
  type EmailLocale,
  type EmailTemplate,
  type EmailTextOptions,
  type RenderEmailOptions,
  type RenderedEmail,
} from "./templates/email-template";
export { escapeHtml } from "./templates/escape";
export {
  defineEmailTemplate,
  EMAIL_RENDER_DEFAULTS,
  renderEmail,
} from "./templates/render-email";
export {
  SIGN_IN_EMAIL_DEFAULTS,
  SIGN_IN_EMAIL_PLACEHOLDERS,
  type SignInEmailOptions,
  type SignInEmailProps,
  signInEmailTemplate,
} from "./templates/sign-in";
export {
  SIGN_IN_EMAIL_MESSAGES_AR,
  SIGN_IN_EMAIL_MESSAGES_EN,
  type SignInEmailMessages,
} from "./templates/sign-in-messages";
export {
  DEFAULT_EMAIL_THEME,
  type EmailColors,
  type EmailTheme,
  type EmailThemeOverrides,
  mergeThemeOverrides,
  resolveEmailTheme,
} from "./templates/theme";
