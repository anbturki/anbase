import { type Ctx, wrapLayoutWithProvider } from "@anbase/scaffold";
import type { BuiltInModule } from "../../module-ids";
import { externalSpecs, modulePackages } from "../external-packages";
import { CLIENT_DIR, CLIENT_LAYOUT, CLIENT_NEXT_CONFIG } from "../paths";
import { MODULE_WARNING_CODE, warn } from "../warnings";

const MODULE_VERSION = "0.1.0";

export const I18N_EXTERNAL_PACKAGES = modulePackages(["next-intl"]);

const CONFIG_PATH = `${CLIENT_DIR}/src/i18n/config.ts`;
const REQUEST_PATH = `${CLIENT_DIR}/src/i18n/request.ts`;
const NEXT_CONFIG_PATH = CLIENT_NEXT_CONFIG;

const I18N_CONFIG = `export const LOCALES = ["en", "ar"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

const RTL_LOCALES: ReadonlySet<Locale> = new Set(["ar"] satisfies Locale[]);

export function isRtl(locale: Locale): boolean {
  return RTL_LOCALES.has(locale);
}

export function isLocale(value: string): value is Locale {
  return (LOCALES as readonly string[]).includes(value);
}
`;

const I18N_REQUEST = `import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { DEFAULT_LOCALE, isLocale, type Locale } from "./config";

const LOCALE_COOKIE = "NEXT_LOCALE";

async function pickLocale(): Promise<Locale> {
  const cookieStore = await cookies();
  const fromCookie = cookieStore.get(LOCALE_COOKIE)?.value;
  if (fromCookie !== undefined && isLocale(fromCookie)) return fromCookie;

  const headerStore = await headers();
  const acceptLanguage = headerStore.get("accept-language") ?? "";
  for (const part of acceptLanguage.split(",")) {
    const tag = part.split(";")[0]?.trim().split("-")[0]?.toLowerCase();
    if (tag !== undefined && isLocale(tag)) return tag;
  }

  return DEFAULT_LOCALE;
}

type Messages = { [key: string]: string | Messages };

export default getRequestConfig(async () => {
  const locale = await pickLocale();
  // Dynamic so Next chunk-splits per locale instead of bundling every
  // message file into every request. Typed at the boundary because a
  // template-literal specifier gives TypeScript no module to resolve, so the
  // import is \`any\` and everything downstream of it goes unchecked.
  const { default: messages } = (await import(
    \`../../messages/\${locale}.json\`
  )) as { default: Messages };
  return { locale, messages };
});
`;

const MESSAGES_EN = `{
  "common": {
    "appName": "App",
    "language": "Language"
  }
}
`;

const MESSAGES_AR = `{
  "common": {
    "appName": "التطبيق",
    "language": "اللغة"
  }
}
`;

// next-intl reads ./src/i18n/request.ts by default, so the plugin takes no
// path argument.
const INTL_PLUGIN_SETUP = `import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin();`;

const DEFAULT_EXPORT = /export default ([^;]+);/;

/**
 * Wraps whatever the config already exports rather than writing a template
 * over it: by the time this runs the file may carry redirects, image domains
 * or an output mode that only the project knows about, and none of that is
 * recoverable once overwritten. Returns null when there is no default export
 * to wrap, so the caller warns instead of guessing.
 */
export function wrapNextConfigWithIntl(source: string): string | null {
  if (source.includes("withNextIntl")) return source;
  if (!DEFAULT_EXPORT.test(source)) return null;

  const importEnd = source.lastIndexOf("import ");
  const afterImports = source.indexOf("\n", importEnd);
  if (afterImports === -1) return null;

  const withPlugin = `${source.slice(0, afterImports + 1)}${INTL_PLUGIN_SETUP}\n${source.slice(afterImports + 1)}`;
  return withPlugin.replace(DEFAULT_EXPORT, "export default withNextIntl($1);");
}

const PROVIDER_IMPORT = `import { NextIntlClientProvider } from "next-intl";`;

const EXTRA_IMPORTS = [
  `import { getLocale } from "next-intl/server";`,
  `import { isRtl, type Locale } from "@/i18n/config";`,
].join("\n");

const LAYOUT_SIGNATURE =
  /export default function RootLayout\((\{[^}]*\}[^)]*)\)\s*\{/;
const LANG_ATTRIBUTE = /lang="[^"]*"/;

/**
 * Returns null when the layout no longer looks like create-next-app's, so the
 * caller can warn instead of half-rewriting a file the user has taken over.
 * `NextIntlClientProvider` needs no messages prop - it reads them from the
 * request config the plugin installs (next-intl.dev, App Router without i18n
 * routing) - so the only surgery here is making the component async for
 * `getLocale()` and putting the locale on `<html>` for RTL.
 */
export function patchLayoutForIntl(source: string): string | null {
  if (source.includes("NextIntlClientProvider")) return source;
  if (!LAYOUT_SIGNATURE.test(source)) return null;
  if (!LANG_ATTRIBUTE.test(source)) return null;
  // wrapLayoutWithProvider throws on a layout that renders children
  // indirectly; this function promises a null instead.
  if (!source.includes("{children}")) return null;

  const wrapped = wrapLayoutWithProvider(
    source,
    PROVIDER_IMPORT,
    "NextIntlClientProvider",
  );

  return wrapped
    .replace(PROVIDER_IMPORT, `${PROVIDER_IMPORT}\n${EXTRA_IMPORTS}`)
    .replace(
      LAYOUT_SIGNATURE,
      "export default async function RootLayout($1) {\n  const locale = (await getLocale()) as Locale;",
    )
    .replace(
      LANG_ATTRIBUTE,
      `lang={locale} dir={isRtl(locale) ? "rtl" : "ltr"}`,
    );
}

const i18nModule: BuiltInModule = {
  id: "i18n",
  name: "Internationalization (next-intl)",
  description:
    "Adds next-intl to apps/client with en + ar message bundles, cookie-then-Accept-Language locale detection, RTL direction on <html>, and the plugin wrapped around @anbase/next's withPreset.",
  category: "i18n",
  version: MODULE_VERSION,
  requires: ["base", "anbase", "client"],
  defaultEnabled: true,

  async apply(ctx: Ctx) {
    await ctx.bunAdd(
      CLIENT_DIR,
      await externalSpecs(ctx, CLIENT_DIR, I18N_EXTERNAL_PACKAGES),
    );

    if (!(await ctx.exists(CONFIG_PATH))) {
      await ctx.write(CONFIG_PATH, I18N_CONFIG);
    }
    if (!(await ctx.exists(REQUEST_PATH))) {
      await ctx.write(REQUEST_PATH, I18N_REQUEST);
    }
    if (!(await ctx.exists(`${CLIENT_DIR}/messages/en.json`))) {
      await ctx.write(`${CLIENT_DIR}/messages/en.json`, MESSAGES_EN);
    }
    if (!(await ctx.exists(`${CLIENT_DIR}/messages/ar.json`))) {
      await ctx.write(`${CLIENT_DIR}/messages/ar.json`, MESSAGES_AR);
    }

    if (await ctx.exists(NEXT_CONFIG_PATH)) {
      const current = await ctx.read(NEXT_CONFIG_PATH);
      const wrapped = wrapNextConfigWithIntl(current);
      if (wrapped === null) {
        warn(
          ctx,
          MODULE_WARNING_CODE.MANUAL_STEP,
          `${NEXT_CONFIG_PATH} has no default export to wrap; add createNextIntlPlugin()(...) around it by hand.`,
        );
      } else if (wrapped !== current) {
        await ctx.write(NEXT_CONFIG_PATH, wrapped, { overwrite: true });
      }
    }

    if (!(await ctx.exists(CLIENT_LAYOUT))) return;
    const source = await ctx.read(CLIENT_LAYOUT);
    const next = patchLayoutForIntl(source);
    if (next === null) {
      warn(
        ctx,
        MODULE_WARNING_CODE.MANUAL_STEP,
        `${CLIENT_LAYOUT} no longer matches the generated shape; wire NextIntlClientProvider and getLocale() into it by hand.`,
      );
      return;
    }
    if (next !== source) {
      await ctx.write(CLIENT_LAYOUT, next, { overwrite: true });
    }
  },

  async revert(ctx: Ctx) {
    // Both wraps stay - regexing a file the user edits is riskier than leaving
    // an orphaned import - but the two are not equally harmless, so say which
    // is which rather than calling both a clean TS error. layout.tsx fails at
    // compile time and points at the lines to delete; next.config.ts is
    // *executed* by Next, so an import of the uninstalled plugin is a startup
    // crash, not a type error.
    await ctx.bunRemove(CLIENT_DIR, ["next-intl"]);
    await ctx.deleteDir(`${CLIENT_DIR}/src/i18n`);
    await ctx.deleteDir(`${CLIENT_DIR}/messages`);

    if (!(await ctx.exists(NEXT_CONFIG_PATH))) return;
    if (!(await ctx.read(NEXT_CONFIG_PATH)).includes("withNextIntl")) return;
    warn(
      ctx,
      MODULE_WARNING_CODE.MANUAL_STEP,
      `${NEXT_CONFIG_PATH} still imports next-intl/plugin, which is no longer installed - Next will fail to load its config until you remove the createNextIntlPlugin lines and unwrap the default export.`,
    );
  },
};

export default i18nModule;
