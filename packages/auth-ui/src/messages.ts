export interface AuthMessages {
  emailLabel: string;
  nameLabel: string;
  passwordLabel: string;
  invalidEmail: string;
  nameRequired: string;
  passwordRequired: string;
  passwordTooShort: string;
  signIn: string;
  signUp: string;
  sendCode: string;
  verifyCode: string;
  sendLink: string;
  /** `{email}` is replaced with the address the link went to. */
  linkSent: string;
  /** `{provider}` is replaced with the provider's label. */
  continueWith: string;
  invitationTitle: string;
  invitationInvalid: string;
  invitationPrompt: string;
  invitationAccept: string;
  invitationDecline: string;
  invitationAccepted: string;
  invitationDeclined: string;
  invitationContinue: string;
  signInLinkTitle: string;
  signInLinkPrompt: string;
  signInLinkContinue: string;
  signInLinkInvalid: string;
  authErrorTitle: string;
  authErrorCode: string;
  authErrorHome: string;
  oauthContinueTitle: string;
  oauthContinueWorking: string;
  /** A signed authorization request that failed or expired. */
  oauthRequestInvalid: string;
  /** `{client}` is replaced with the connecting app's name. */
  oauthConsentTitle: string;
  /** `{clientId}` is replaced with the app's client id; the name in the title is the app's own claim. */
  oauthConsentClientId: string;
  oauthConsentScopes: string;
  /** A label per scope the consent page lists; a scope with none shows its own name. */
  oauthScopeLabels: Readonly<Record<string, string>>;
  /** `{host}` is replaced with the host the app receives the answer on. */
  oauthConsentReturn: string;
  /** Shown when the app answers on this device (a loopback address). */
  oauthConsentLocal: string;
  oauthConsentAllow: string;
  oauthConsentDeny: string;
  signOut: string;
  passkeySignIn: string;
  passkeysTitle: string;
  passkeysEmpty: string;
  passkeyNameLabel: string;
  passkeyAdd: string;
  passkeyAdded: string;
  passkeyDeleted: string;
  /** The label of a passkey the user did not name. */
  passkeyUnnamed: string;
  /** `{date}` is replaced with the day the passkey was added. */
  passkeyCreated: string;
  passkeySynced: string;
  passkeyDelete: string;
  /** The delete button's accessible name; `{name}` is the passkey's label. */
  passkeyDeleteLabel: string;
  /** `{name}` is replaced with the passkey's label. */
  passkeyDeleteConfirm: string;
  passkeyDeleteCancel: string;
  passkeyUnsupported: string;
  /** Between the day a passkey was added and whether it syncs. */
  passkeyDetailSeparator: string;
  passkeyEmailNotVerified: string;
  passkeyUserNotVerified: string;
}

export const AUTH_MESSAGES_EN: AuthMessages = {
  emailLabel: "Email",
  nameLabel: "Name",
  passwordLabel: "Password",
  invalidEmail: "Enter a valid email address",
  nameRequired: "Name is required",
  passwordRequired: "Password is required",
  passwordTooShort: "Must be at least 8 characters",
  signIn: "Sign in",
  signUp: "Create account",
  sendCode: "Send code",
  verifyCode: "Verify",
  sendLink: "Send sign-in link",
  linkSent: "Check {email} for a sign-in link.",
  continueWith: "Continue with {provider}",
  invitationTitle: "Organization invitation",
  invitationInvalid: "This invitation link is not valid.",
  invitationPrompt:
    "Sign in with the invited email address, then accept or decline.",
  invitationAccept: "Accept",
  invitationDecline: "Decline",
  invitationAccepted: "You joined the organization.",
  invitationDeclined: "You declined the invitation.",
  invitationContinue: "Continue",
  signInLinkTitle: "Finish signing in",
  signInLinkPrompt: "Continue to sign in on this device.",
  signInLinkContinue: "Continue",
  signInLinkInvalid:
    "This sign-in link is not complete. Request a new one, or enter the code from the same email.",
  authErrorTitle: "Sign-in failed",
  authErrorCode: "Error code",
  authErrorHome: "Back to the app",
  oauthContinueTitle: "Connecting your app",
  oauthContinueWorking: "Finishing the connection...",
  oauthRequestInvalid:
    "This connection request is not valid or has expired. Start again from the app you were connecting.",
  oauthConsentTitle: "{client} wants to use your account",
  oauthConsentClientId:
    "App ID: {clientId}. The name above is how the app describes itself.",
  oauthConsentScopes: "It asks for:",
  oauthScopeLabels: {},
  oauthConsentReturn: "Your answer goes back to {host}.",
  oauthConsentLocal:
    "This app runs on your own device. Allow it only if you started this connection yourself.",
  oauthConsentAllow: "Allow",
  oauthConsentDeny: "Deny",
  signOut: "Sign out",
  passkeySignIn: "Sign in with a passkey",
  passkeysTitle: "Passkeys",
  passkeysEmpty:
    "No passkeys yet. Add one to sign in with your face, fingerprint or screen lock.",
  passkeyNameLabel: "Name (optional)",
  passkeyAdd: "Add a passkey",
  passkeyAdded: "Passkey added.",
  passkeyDeleted: "Passkey deleted.",
  passkeyUnnamed: "Passkey",
  passkeyCreated: "Added {date}",
  passkeySynced: "Synced across your devices",
  passkeyDelete: "Delete",
  passkeyDeleteLabel: "Delete {name}",
  passkeyDeleteConfirm:
    "Delete {name}? You will no longer be able to sign in with it.",
  passkeyDeleteCancel: "Cancel",
  passkeyUnsupported: "This browser cannot use passkeys.",
  passkeyDetailSeparator: " · ",
  passkeyEmailNotVerified: "Verify your email address before adding a passkey.",
  passkeyUserNotVerified:
    "This passkey did not confirm it was you. Use your device's face, fingerprint or PIN.",
};

export const AUTH_MESSAGES_AR: AuthMessages = {
  emailLabel: "البريد الإلكتروني",
  nameLabel: "الاسم",
  passwordLabel: "كلمة المرور",
  invalidEmail: "أدخل بريدًا إلكترونيًا صالحًا",
  nameRequired: "الاسم مطلوب",
  passwordRequired: "كلمة المرور مطلوبة",
  passwordTooShort: "يجب ألا تقل عن 8 أحرف",
  signIn: "تسجيل الدخول",
  signUp: "إنشاء حساب",
  sendCode: "إرسال الرمز",
  verifyCode: "تحقق",
  sendLink: "إرسال رابط تسجيل الدخول",
  linkSent: "أرسلنا رابط تسجيل الدخول إلى {email}.",
  continueWith: "المتابعة باستخدام {provider}",
  invitationTitle: "دعوة إلى مؤسسة",
  invitationInvalid: "رابط الدعوة هذا غير صالح.",
  invitationPrompt:
    "سجّل الدخول بالبريد الإلكتروني المدعو، ثم اقبل الدعوة أو ارفضها.",
  invitationAccept: "قبول",
  invitationDecline: "رفض",
  invitationAccepted: "انضممت إلى المؤسسة.",
  invitationDeclined: "رفضت الدعوة.",
  invitationContinue: "متابعة",
  signInLinkTitle: "أكمل تسجيل الدخول",
  signInLinkPrompt: "تابع لتسجيل الدخول على هذا الجهاز.",
  signInLinkContinue: "متابعة",
  signInLinkInvalid:
    "رابط تسجيل الدخول هذا غير مكتمل. اطلب رابطًا جديدًا، أو أدخل الرمز الموجود في الرسالة نفسها.",
  authErrorTitle: "تعذّر تسجيل الدخول",
  authErrorCode: "رمز الخطأ",
  authErrorHome: "العودة إلى التطبيق",
  oauthContinueTitle: "ربط تطبيقك",
  oauthContinueWorking: "جارٍ إكمال الربط...",
  oauthRequestInvalid:
    "طلب الربط هذا غير صالح أو انتهت صلاحيته. ابدأ من جديد من التطبيق الذي تحاول ربطه.",
  oauthConsentTitle: "يريد {client} استخدام حسابك",
  oauthConsentClientId:
    "معرّف التطبيق: {clientId}. الاسم أعلاه هو ما يصف به التطبيق نفسه.",
  oauthConsentScopes: "يطلب الصلاحيات التالية:",
  oauthScopeLabels: {},
  oauthConsentReturn: "يُرسَل ردّك إلى {host}.",
  oauthConsentLocal:
    "يعمل هذا التطبيق على جهازك. اسمح به فقط إذا كنت أنت من بدأ هذا الربط.",
  oauthConsentAllow: "سماح",
  oauthConsentDeny: "رفض",
  signOut: "تسجيل الخروج",
  passkeySignIn: "تسجيل الدخول بمفتاح مرور",
  passkeysTitle: "مفاتيح المرور",
  passkeysEmpty:
    "لا توجد مفاتيح مرور بعد. أضف مفتاحًا لتسجيل الدخول بوجهك أو ببصمتك أو بقفل الشاشة.",
  passkeyNameLabel: "الاسم (اختياري)",
  passkeyAdd: "إضافة مفتاح مرور",
  passkeyAdded: "أُضيف مفتاح المرور.",
  passkeyDeleted: "حُذف مفتاح المرور.",
  passkeyUnnamed: "مفتاح مرور",
  passkeyCreated: "أُضيف في {date}",
  passkeySynced: "متزامن بين أجهزتك",
  passkeyDelete: "حذف",
  passkeyDeleteLabel: "حذف {name}",
  passkeyDeleteConfirm: "حذف {name}؟ لن تتمكن من تسجيل الدخول به بعد ذلك.",
  passkeyDeleteCancel: "إلغاء",
  passkeyUnsupported: "لا يدعم هذا المتصفح مفاتيح المرور.",
  passkeyDetailSeparator: " · ",
  passkeyEmailNotVerified: "أكّد بريدك الإلكتروني قبل إضافة مفتاح مرور.",
  passkeyUserNotVerified:
    "لم يؤكد مفتاح المرور هويتك. استخدم الوجه أو البصمة أو رمز PIN على جهازك.",
};

/** The bundled message sets, by language tag. */
export const AUTH_LOCALE_MESSAGES = {
  en: AUTH_MESSAGES_EN,
  ar: AUTH_MESSAGES_AR,
} as const satisfies Readonly<Record<string, AuthMessages>>;
