import { EXTERNAL_PACKAGE_RANGES } from "../modules/external-packages";

export interface RegistryDependency {
  readonly name: string;
  readonly range: string;
}

// What `anbase component add` installs for each third-party package: an
// unversioned name would install whatever is latest that day. A package a
// module also installs reads EXTERNAL_PACKAGE_RANGES, so the two agree.
export const REGISTRY_DEPENDENCY_SPECS = {
  baseUiReact: { name: "@base-ui/react", range: "^1.9.0" },
  cmdk: { name: "cmdk", range: "^1.1.1" },
  emblaCarouselReact: { name: "embla-carousel-react", range: "8.6.0" },
  inputOtp: { name: "input-otp", range: "^1.5.0" },
  nextThemes: {
    name: "next-themes",
    range: EXTERNAL_PACKAGE_RANGES["next-themes"],
  },
  reactDayPicker: { name: "react-day-picker", range: "^10.0.2" },
  reactPhoneNumberInput: { name: "react-phone-number-input", range: "3.4.18" },
  reactResizablePanels: { name: "react-resizable-panels", range: "4.13.3" },
  recharts: { name: "recharts", range: "^3.10.1" },
  sonner: { name: "sonner", range: "2.0.8" },
} as const satisfies Record<string, RegistryDependency>;

/** `name@range`, the form `bun add` takes. */
export function spec(dependency: RegistryDependency): string {
  return `${dependency.name}@${dependency.range}`;
}
