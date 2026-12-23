import type { NavGroup } from "./nav-model";

function pathOf(href: string): string {
  return href.split("?")[0] ?? href;
}

/**
 * Longest match wins, so a nested route highlights its own item rather than
 * the section root that is a prefix of every one of them. Pure - the caller
 * supplies `activeHref` (from its own router), so this has no framework
 * dependency and no React dependency either.
 */
export function resolveActiveHref(
  groups: NavGroup[],
  activeHref?: string,
): string | null {
  if (activeHref === undefined) {
    return null;
  }

  let best: string | null = null;
  for (const group of groups) {
    for (const item of group.items) {
      const href = pathOf(item.href);
      if (activeHref !== href && !activeHref.startsWith(`${href}/`)) {
        continue;
      }
      if (best === null || href.length > best.length) {
        best = href;
      }
    }
  }

  return best;
}

export function isActiveHref(href: string, resolved: string | null): boolean {
  return resolved !== null && pathOf(href) === resolved;
}
