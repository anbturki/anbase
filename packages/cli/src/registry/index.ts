import calendarItem from "./items/calendar";
import carouselItem from "./items/carousel";
import chartItem from "./items/chart";
import comboboxItem from "./items/combobox";
import commandItem from "./items/command";
import drawerItem from "./items/drawer";
import inputOtpItem from "./items/input-otp";
import magicLinkFormItem from "./items/magic-link-form";
import oauthProviderRowItem from "./items/oauth-provider-row";
import otpRequestFormItem from "./items/otp-request-form";
import otpVerifyFormItem from "./items/otp-verify-form";
import passkeyManagerItem from "./items/passkey-manager";
import passkeySignInButtonItem from "./items/passkey-sign-in-button";
import phoneInputItem from "./items/phone-input";
import resizableItem from "./items/resizable";
import signInFormItem from "./items/sign-in-form";
import signUpFormItem from "./items/sign-up-form";
import sonnerItem from "./items/sonner";
import type { RegistryItem, RegistryItemId } from "./types";

export type { RegistryFile, RegistryItem, RegistryItemId } from "./types";
export { REGISTRY_ITEM_IDS } from "./types";

export const REGISTRY: Record<RegistryItemId, RegistryItem> = {
  sonner: sonnerItem,
  drawer: drawerItem,
  "input-otp": inputOtpItem,
  command: commandItem,
  calendar: calendarItem,
  resizable: resizableItem,
  carousel: carouselItem,
  chart: chartItem,
  "phone-input": phoneInputItem,
  combobox: comboboxItem,
  "sign-in-form": signInFormItem,
  "sign-up-form": signUpFormItem,
  "magic-link-form": magicLinkFormItem,
  "otp-request-form": otpRequestFormItem,
  "otp-verify-form": otpVerifyFormItem,
  "oauth-provider-row": oauthProviderRowItem,
  "passkey-sign-in-button": passkeySignInButtonItem,
  "passkey-manager": passkeyManagerItem,
};

export function findRegistryItem(id: string): RegistryItem | undefined {
  return Object.hasOwn(REGISTRY, id)
    ? REGISTRY[id as RegistryItemId]
    : undefined;
}
