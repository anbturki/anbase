import type { RegistryItem } from "../types";

const CONTENT = `"use client";

import {
  type AuthPort,
  resolveRedirect,
  useAuthConfig,
  useAuthMethod,
} from "@anbase/auth-ui";
import { Button } from "@anbase/components";
import { useState } from "react";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "../ui/input-otp";

type EmailCodeMethod = NonNullable<AuthPort["emailCode"]>;

export interface OtpVerifyFormProps {
  /** The email address a code was already requested for (from otp-request-form's onSent). */
  identifier: string;
}

/** Renders nothing unless the AuthPort implements email codes and the AuthConfig allows them. */
export function OtpVerifyForm({ identifier }: OtpVerifyFormProps) {
  const emailCode = useAuthMethod("emailCode");
  if (!emailCode) return null;
  return <OtpVerifyFields emailCode={emailCode} identifier={identifier} />;
}

function OtpVerifyFields({
  emailCode,
  identifier,
}: OtpVerifyFormProps & { emailCode: EmailCodeMethod }) {
  const { messages, errorMessage, redirect, emailCode: codeConfig } =
    useAuthConfig();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);

  async function verify(submittedCode: string) {
    setVerifying(true);
    setError(null);
    const result = await emailCode.verify({ identifier, code: submittedCode });
    setVerifying(false);
    if (result.error) {
      setError(errorMessage(result.error));
      return;
    }
    window.location.assign(
      resolveRedirect(redirect, new URL(window.location.href)),
    );
  }

  return (
    <div className="grid gap-4">
      <InputOTP
        containerClassName="justify-center"
        disabled={verifying}
        maxLength={codeConfig.length}
        onChange={setCode}
        onComplete={verify}
        value={code}
      >
        <InputOTPGroup>
          {Array.from({ length: codeConfig.length }, (_, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: slots are fixed positions, never reordered.
            <InputOTPSlot index={index} key={index} />
          ))}
        </InputOTPGroup>
      </InputOTP>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button
        disabled={verifying || code.length < codeConfig.length}
        onClick={() => verify(code)}
        type="button"
      >
        {messages.verifyCode}
      </Button>
    </div>
  );
}
`;

const otpVerifyFormItem: RegistryItem = {
  id: "otp-verify-form",
  name: "OtpVerifyForm",
  description:
    "A code step on the AuthPort's emailCode group, sized by the AuthConfig's emailCode.length and auto-submitting once complete; renders nothing when email codes are disabled. Pair with otp-request-form, which supplies the identifier prop via its onSent callback.",
  dependencies: [],
  requires: ["input-otp"],
  requiresModules: ["auth", "forms"],
  files: [
    { target: "src/components/auth/otp-verify-form.tsx", content: CONTENT },
  ],
};

export default otpVerifyFormItem;
