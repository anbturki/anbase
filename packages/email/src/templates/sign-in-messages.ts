/**
 * The copy of a sign-in message. `{app}`, `{code}` and `{minutes}` are
 * replaced where they appear.
 */
export interface SignInEmailMessages {
  subject: string;
  /** Used instead of `subject` when `codeInSubject` is on. */
  subjectWithCode: string;
  preheader: string;
  heading: string;
  codeLabel: string;
  /** Above the button when the message also carries a code. */
  linkIntroWithCode: string;
  /** Above the button when the message carries no code. */
  linkIntro: string;
  button: string;
  expiry: string;
  notRequested: string;
}

export const SIGN_IN_EMAIL_MESSAGES_EN: SignInEmailMessages = {
  subject: "Sign in to {app}",
  subjectWithCode: "{code} is your {app} sign-in code",
  preheader:
    "Your sign-in details for {app}. They expire in {minutes} minutes.",
  heading: "Sign in to {app}",
  codeLabel: "Enter this code to sign in:",
  linkIntroWithCode: "Or sign in with the button below.",
  linkIntro: "Use the button below to sign in.",
  button: "Sign in",
  expiry: "This expires in {minutes} minutes and works once.",
  notRequested:
    "If you did not ask to sign in to {app}, you can ignore this email.",
};

export const SIGN_IN_EMAIL_MESSAGES_AR: SignInEmailMessages = {
  subject: "تسجيل الدخول إلى {app}",
  subjectWithCode: "{code} هو رمز تسجيل الدخول إلى {app}",
  preheader:
    "بيانات تسجيل الدخول إلى {app}. تنتهي صلاحيتها بعد {minutes} دقيقة.",
  heading: "تسجيل الدخول إلى {app}",
  codeLabel: "أدخل هذا الرمز لتسجيل الدخول:",
  linkIntroWithCode: "أو سجّل الدخول بالزر أدناه.",
  linkIntro: "استخدم الزر أدناه لتسجيل الدخول.",
  button: "تسجيل الدخول",
  expiry: "تنتهي صلاحيته بعد {minutes} دقيقة ويعمل مرة واحدة.",
  notRequested: "إذا لم تطلب تسجيل الدخول إلى {app}، يمكنك تجاهل هذه الرسالة.",
};
