import type { ReactNode } from "react";

export interface NavItem {
  href: string;
  label: string;
  icon?: ReactNode;
  disabled?: boolean;
  /** Rendered trailing the label, e.g. a count or a "coming soon" badge. */
  badge?: ReactNode;
}

export interface NavGroup {
  id: string;
  label?: string;
  items: NavItem[];
}

export interface SectionNav {
  title: string;
  groups: NavGroup[];
}
