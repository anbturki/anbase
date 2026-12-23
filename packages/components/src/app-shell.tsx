import { cn } from "@anbase/ui";
import type { ComponentType, HTMLAttributes, ReactNode } from "react";
import type { NavGroup } from "./nav-model";
import type { LinkComponent } from "./section-tabs";
import { ShellHeader } from "./shell-header";
import { ShellInsetMain, ShellMain, type ShellMainProps } from "./shell-main";
import { ShellSidebar } from "./shell-sidebar";
import { SidebarProvider, type SidebarProviderProps } from "./sidebar";
import {
  SIDEBAR_COLLAPSIBLE,
  SIDEBAR_VARIANT,
  type SidebarVariant,
} from "./sidebar-constants";

export const APP_SHELL_DEFAULTS = {
  collapsible: SIDEBAR_COLLAPSIBLE.icon,
  variant: SIDEBAR_VARIANT.sidebar,
} as const;

/**
 * Only the content panel changes with the variant, so switching it never moves
 * the two header rows out of line with each other.
 */
const SHELL_PANELS = {
  sidebar: ShellMain,
  inset: ShellInsetMain,
} as const satisfies Record<SidebarVariant, ComponentType<ShellMainProps>>;

const SHELL_PROVIDER_CLASS = "min-w-0 flex-1 bg-sidebar";

/**
 * Inside the shell the sidebar inset tokens read the `--app-shell-inset-*`
 * ones, whose defaults are the shell's original panel look.
 */
const SHELL_INSET_TOKEN_CLASSES = [
  "[--sidebar-inset-gap:var(--app-shell-inset-gap)]",
  "[--sidebar-inset-start-gap:var(--app-shell-inset-start-gap)]",
  "[--sidebar-inset-radius:var(--app-shell-inset-radius)]",
  "[--sidebar-inset-shadow:var(--app-shell-inset-shadow)]",
  "[--sidebar-inset-ring-width:var(--app-shell-inset-ring-width)]",
  "[--sidebar-inset-border-width:var(--app-shell-inset-border-width)]",
  "[--sidebar-inset-border-color:var(--app-shell-inset-border-color)]",
  "[--sidebar-inset-divider-width:var(--app-shell-inset-divider-width)]",
] as const;

const SHELL_PROVIDER_VARIANT_CLASSES: Record<SidebarVariant, string> = {
  sidebar: "",
  inset: SHELL_INSET_TOKEN_CLASSES.join(" "),
};

/** Every `SidebarProvider` option; the shell supplies only the children. */
export type AppShellSidebarProviderProps = Omit<
  SidebarProviderProps,
  "children"
>;

export type AppShellMainProps = HTMLAttributes<HTMLElement>;

export interface AppShellProps {
  brand: ReactNode;
  breadcrumb?: ReactNode;
  actions?: ReactNode;
  primaryNav: NavGroup[];
  sidebarFooter?: ReactNode;
  /** A second column above the content - e.g. a `SectionTabs`. Absent = two-column. */
  sectionNav?: ReactNode;
  /** Which nav item lights up - the consumer's own router path, longest-prefix matched. */
  activeHref?: string;
  /** Seeded server-side from the consumer's own cookie read; see `SidebarProvider`. */
  defaultSidebarOpen?: boolean;
  /** Seeded server-side from a UA hint or stored preference; see `SidebarProvider`. */
  defaultIsMobile?: boolean;
  /** Shorthand for `sidebarProviderProps.variant`; wins over it when set. */
  variant?: SidebarVariant;
  /**
   * Passed to the shell's `SidebarProvider`: `railLabel`, `open`,
   * `onOpenChange`, `collapsible` (`icon` unless set), `className` (merged)
   * and any attribute of its root `<div>`. The named props above win over the
   * same option here.
   */
  sidebarProviderProps?: AppShellSidebarProviderProps;
  /** Attributes for the content panel's `<main>`; `className` merges last. */
  mainProps?: AppShellMainProps;
  /** Merged onto the centred column inside the panel (max width, padding, gap). */
  contentClassName?: string;
  /** Renders each primary-nav item; pass the router's `Link` to navigate client-side. */
  linkComponent?: LinkComponent;
  children: ReactNode;
}

/**
 * Knows nothing about what it is navigating - groups, items and slots only.
 * Everything product-specific arrives as data or as a slot.
 */
export function AppShell({
  brand,
  breadcrumb,
  actions,
  primaryNav,
  sidebarFooter,
  sectionNav,
  activeHref,
  defaultSidebarOpen,
  defaultIsMobile,
  variant,
  sidebarProviderProps,
  mainProps,
  contentClassName,
  linkComponent,
  children,
}: AppShellProps) {
  const resolvedVariant =
    variant ?? sidebarProviderProps?.variant ?? APP_SHELL_DEFAULTS.variant;
  const Panel = SHELL_PANELS[resolvedVariant];
  const providerClassName = cn(
    SHELL_PROVIDER_CLASS,
    SHELL_PROVIDER_VARIANT_CLASSES[resolvedVariant],
    sidebarProviderProps?.className,
  );

  return (
    <SidebarProvider
      {...sidebarProviderProps}
      className={providerClassName}
      collapsible={
        sidebarProviderProps?.collapsible ?? APP_SHELL_DEFAULTS.collapsible
      }
      defaultIsMobile={defaultIsMobile ?? sidebarProviderProps?.defaultIsMobile}
      defaultOpen={defaultSidebarOpen ?? sidebarProviderProps?.defaultOpen}
      variant={resolvedVariant}
    >
      <ShellSidebar
        activeHref={activeHref}
        brand={brand}
        footer={sidebarFooter}
        groups={primaryNav}
        linkComponent={linkComponent}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Outside the panel, so its bottom rule stays level with the sidebar
            header's whatever margin the variant gives the panel. */}
        <ShellHeader actions={actions} breadcrumb={breadcrumb} />
        {/* Outside the content panel because it is chrome, not content: it
            carries the chrome surface flush across the top, above the panel
            rather than inside it. */}
        {sectionNav}
        <div className="flex min-h-0 flex-1">
          {/* Sized by the row's stretch, never `h-full`: the inset variant gives
              this panel a margin, and a 100% height on top of one overflows the
              viewport by exactly that margin. */}
          <Panel {...mainProps} contentClassName={contentClassName}>
            {children}
          </Panel>
        </div>
      </div>
    </SidebarProvider>
  );
}
