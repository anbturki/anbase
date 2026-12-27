import { MODULE_CHANGE_KIND, type ModuleChange } from "@anbase/scaffold";
import { CLIENT_NEXT_CONFIG } from "../paths";
import { TAILWIND_LOADER } from "./tailwind-loader";

export const CLIENT_CHANGES: readonly ModuleChange[] = [
  {
    kind: MODULE_CHANGE_KIND.note,
    version: "0.5.0",
    summary: `${CLIENT_NEXT_CONFIG} keeps the Tailwind loader rule create-next-app now writes there; without it the app is served unstyled`,
    steps: [
      `If apps/client/package.json lists ${TAILWIND_LOADER}, add turbopack: { rules: { "*.css": { loaders: ["${TAILWIND_LOADER}"] } } } to nextConfig in ${CLIENT_NEXT_CONFIG}`,
    ],
  },
];
