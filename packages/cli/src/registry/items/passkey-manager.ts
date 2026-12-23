import type { RegistryItem } from "../types";

const CONTENT = `"use client";

import {
  type AuthMessages,
  PASSKEY_NOTICE,
  type PasskeyNotice,
  type PasskeysState,
  type PasskeySummary,
  passkeySupport,
  useAuthConfig,
  usePasskeys,
} from "@anbase/auth-ui";
import { Button, Input, Label } from "@anbase/components";
import { cn } from "@anbase/ui";
import { KeyRound } from "lucide-react";
import {
  type FormEvent,
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

export const PASSKEY_HEADING_LEVELS = [2, 3, 4, 5, 6] as const;
export type PasskeyHeadingLevel = (typeof PASSKEY_HEADING_LEVELS)[number];

export const DEFAULT_PASSKEY_NAME_MAX_LENGTH = 64;

const DEFAULT_ICON = <KeyRound aria-hidden="true" className="size-4 shrink-0" />;

export interface PasskeyManagerProps extends HTMLAttributes<HTMLElement> {
  /** Asks for an optional name before adding a passkey. Default true. */
  showNameField?: boolean;
  /** How the day a passkey was added is written; default: the AuthConfig locale's medium date. */
  formatDate?: (date: Date) => string;
  /** The heading's level, so the section fits the page's outline. Default 2. */
  headingLevel?: PasskeyHeadingLevel;
  /** Shown on each passkey and on the add button; default a key icon. */
  icon?: ReactNode;
  /** The longest name the name field takes. Default DEFAULT_PASSKEY_NAME_MAX_LENGTH. */
  nameMaxLength?: number;
}

const NOTICE_MESSAGE = {
  [PASSKEY_NOTICE.added]: "passkeyAdded",
  [PASSKEY_NOTICE.deleted]: "passkeyDeleted",
} as const satisfies Record<PasskeyNotice, keyof AuthMessages>;

interface RowContext {
  readonly state: PasskeysState;
  readonly format: (date: Date) => string;
  readonly icon: ReactNode;
  /** After a delete the row is gone, so focus moves to the section heading. */
  readonly heading: RefObject<HTMLHeadingElement | null>;
}

/** Renders nothing unless the AuthPort implements passkeys and the AuthConfig allows them. */
export function PasskeyManager(props: PasskeyManagerProps) {
  const state = usePasskeys();
  if (!state.available) return null;
  return <PasskeyManagerContent state={state} {...props} />;
}

function PasskeyManagerContent({
  state,
  showNameField = true,
  formatDate,
  headingLevel = 2,
  icon = DEFAULT_ICON,
  nameMaxLength = DEFAULT_PASSKEY_NAME_MAX_LENGTH,
  className,
  ...props
}: PasskeyManagerProps & { state: PasskeysState }) {
  const { messages, locale } = useAuthConfig();
  const titleId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const Heading = \`h\${headingLevel}\` as const;
  const format = formatDate ?? ((date: Date) => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date));
  const row: RowContext = { state, format, icon, heading };
  return (
    <section aria-labelledby={titleId} className={cn("grid gap-4", className)} {...props}>
      <Heading className="text-base font-semibold" id={titleId} ref={heading} tabIndex={-1}>
        {messages.passkeysTitle}
      </Heading>
      <p aria-live="polite" className="text-sm text-muted-foreground" role="status">
        {state.notice ? messages[NOTICE_MESSAGE[state.notice]] : ""}
      </p>
      {state.error && (
        <p className="text-sm text-destructive" role="alert">
          {state.error}
        </p>
      )}
      <PasskeyList row={row} titleId={titleId} />
      <AddPasskeyForm icon={icon} nameMaxLength={nameMaxLength} showNameField={showNameField} state={state} />
    </section>
  );
}

function PasskeyList({ row, titleId }: { row: RowContext; titleId: string }) {
  const { messages } = useAuthConfig();
  const { state } = row;
  if (!state.loading && !state.passkeys.length) {
    return <p className="text-sm text-muted-foreground">{messages.passkeysEmpty}</p>;
  }
  return (
    <ul aria-busy={state.loading} aria-labelledby={titleId} className="grid gap-2">
      {state.passkeys.map((passkey) => (
        <PasskeyRow key={passkey.id} passkey={passkey} row={row} />
      ))}
    </ul>
  );
}

function details(passkey: PasskeySummary, messages: AuthMessages, format: (date: Date) => string): string {
  const parts: string[] = [];
  if (passkey.createdAt) parts.push(messages.passkeyCreated.replace("{date}", format(passkey.createdAt)));
  if (passkey.backedUp) parts.push(messages.passkeySynced);
  return parts.join(messages.passkeyDetailSeparator);
}

function PasskeyRow({ passkey, row }: { passkey: PasskeySummary; row: RowContext }) {
  const { messages } = useAuthConfig();
  const [confirming, setConfirming] = useState(false);
  const [returnFocus, setReturnFocus] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const label = passkey.name ?? messages.passkeyUnnamed;
  useEffect(() => {
    if (!returnFocus) return;
    trigger.current?.focus();
    setReturnFocus(false);
  }, [returnFocus]);

  function cancel() {
    setConfirming(false);
    setReturnFocus(true);
  }

  return (
    <li className="flex flex-wrap items-center gap-3 rounded-md border p-3">
      {row.icon}
      <div className="grid min-w-0 flex-1 gap-0.5">
        <span className="truncate text-sm font-medium">{label}</span>
        <span className="text-xs text-muted-foreground">{details(passkey, messages, row.format)}</span>
      </div>
      {confirming ? (
        <DeleteConfirm id={passkey.id} label={label} onCancel={cancel} row={row} />
      ) : (
        <Button
          aria-label={messages.passkeyDeleteLabel.replace("{name}", label)}
          disabled={row.state.pending}
          onClick={() => setConfirming(true)}
          ref={trigger}
          size="sm"
          type="button"
          variant="ghost"
        >
          {messages.passkeyDelete}
        </Button>
      )}
    </li>
  );
}

// An inline confirm in the shape of the APG alert dialog: focus starts on the
// least destructive action, Escape cancels, and focus returns to the trigger.
function DeleteConfirm({
  id,
  label,
  row,
  onCancel,
}: {
  id: string;
  label: string;
  row: RowContext;
  onCancel: () => void;
}) {
  const { messages } = useAuthConfig();
  const cancel = useRef<HTMLButtonElement>(null);
  const questionId = useId();
  useEffect(() => {
    cancel.current?.focus();
  }, []);

  // aria-disabled, not disabled, while a change is pending: a disabled button
  // drops focus to the page. A failed delete leaves focus on Cancel.
  async function remove() {
    if (row.state.pending) return;
    if (await row.state.remove(id)) {
      row.heading.current?.focus();
      return;
    }
    cancel.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "Escape") return;
    event.stopPropagation();
    onCancel();
  }

  return (
    <div className="flex basis-full flex-wrap items-center gap-2">
      <p className="flex-1 text-sm" id={questionId}>
        {messages.passkeyDeleteConfirm.replace("{name}", label)}
      </p>
      <Button
        aria-describedby={questionId}
        aria-disabled={row.state.pending}
        onClick={() => void remove()}
        onKeyDown={onKeyDown}
        size="sm"
        type="button"
        variant="destructive"
      >
        {messages.passkeyDelete}
      </Button>
      <Button
        aria-describedby={questionId}
        onClick={onCancel}
        onKeyDown={onKeyDown}
        ref={cancel}
        size="sm"
        type="button"
        variant="outline"
      >
        {messages.passkeyDeleteCancel}
      </Button>
    </div>
  );
}

function useWebAuthn(): boolean {
  const [supported, setSupported] = useState(true);
  useEffect(() => {
    let live = true;
    passkeySupport().then((found) => {
      if (live) setSupported(found.webAuthn);
    });
    return () => {
      live = false;
    };
  }, []);
  return supported;
}

function AddPasskeyForm({
  state,
  showNameField,
  icon,
  nameMaxLength,
}: {
  nameMaxLength: number;
  state: PasskeysState;
  showNameField: boolean;
  icon: ReactNode;
}) {
  const { messages } = useAuthConfig();
  const nameId = useId();
  const [name, setName] = useState("");
  const supported = useWebAuthn();
  if (!supported) {
    return <p className="text-sm text-muted-foreground">{messages.passkeyUnsupported}</p>;
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    const added = await state.register({ name: trimmed === "" ? undefined : trimmed });
    if (added) setName("");
  }

  return (
    <form className="grid gap-2" onSubmit={onSubmit}>
      {showNameField && (
        <div className="grid gap-1.5">
          <Label htmlFor={nameId}>{messages.passkeyNameLabel}</Label>
          <Input
            id={nameId}
            maxLength={nameMaxLength}
            onChange={(event) => setName(event.target.value)}
            value={name}
          />
        </div>
      )}
      <Button disabled={state.pending} type="submit">
        {icon}
        {messages.passkeyAdd}
      </Button>
    </form>
  );
}
`;

const passkeyManagerItem: RegistryItem = {
  id: "passkey-manager",
  name: "PasskeyManager",
  description:
    "An account-settings section listing the signed-in user's passkeys (name, day added, synced), adding one with an optional name and deleting one after an inline confirm (focus on Cancel, Escape cancels, focus returns to the trigger or the heading), on @anbase/auth-ui's usePasskeys; renders nothing when passkeys are off. Copy comes from useAuthConfig().",
  dependencies: [],
  requiresModules: ["auth"],
  files: [
    { target: "src/components/auth/passkey-manager.tsx", content: CONTENT },
  ],
};

export default passkeyManagerItem;
