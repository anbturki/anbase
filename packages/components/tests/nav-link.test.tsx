import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { NavLink } from "../src/nav-link";
import { SidebarProvider } from "../src/sidebar";
import { TooltipProvider } from "../src/tooltip";

const RAIL_HIDDEN_LABEL_CLASS =
  "[&>*:not(svg):not([data-slot=sidebar-menu-button-icon])]:sr-only";
const ROW_HEIGHT_CLASS = "h-(--control-height-sm)";

class FakeMediaQueryList extends EventTarget {
  matches: boolean;
  readonly media: string;

  constructor(media: string, matches: boolean) {
    super();
    this.media = media;
    this.matches = matches;
  }
}

function stubMatchMedia(isMobile: boolean): void {
  const list = new FakeMediaQueryList("(max-width: 768px)", isMobile);
  window.matchMedia = mock(() => list as unknown as MediaQueryList);
}

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  stubMatchMedia(false);
});

afterEach(() => {
  window.matchMedia = originalMatchMedia;
  cleanup();
});

function renderNavLink(
  props: Partial<Parameters<typeof NavLink>[0]> = {},
  collapsed = false,
) {
  return render(
    <SidebarProvider collapsible="icon" defaultOpen={!collapsed}>
      <TooltipProvider>
        <NavLink
          active={false}
          item={{ href: "/projects", label: "Projects" }}
          {...props}
        />
      </TooltipProvider>
    </SidebarProvider>,
  );
}

describe("NavLink", () => {
  test("renders a plain anchor, not a framework Link", () => {
    renderNavLink();
    const link = screen.getByRole("link", { name: "Projects" });
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/projects");
  });

  test("disabled renders a non-interactive row with no link", () => {
    renderNavLink({
      item: { disabled: true, href: "/projects", label: "Projects" },
    });
    expect(screen.queryByRole("link")).toBeNull();
    const button = screen.getByRole("button", { name: "Projects" });
    expect(button.hasAttribute("disabled")).toBe(true);
  });

  test("badge renders only when given, with no built-in copy", () => {
    const { rerender } = renderNavLink({
      item: { disabled: true, href: "/projects", label: "Projects" },
    });
    expect(screen.queryByText("Soon")).toBeNull();

    rerender(
      <SidebarProvider defaultOpen collapsible="icon">
        <TooltipProvider>
          <NavLink
            active={false}
            item={{
              badge: <span>Beta</span>,
              disabled: true,
              href: "/projects",
              label: "Projects",
            }}
          />
        </TooltipProvider>
      </SidebarProvider>,
    );
    expect(screen.getByText("Beta")).toBeTruthy();
  });

  test("the label stays mounted (not removed) on the icon rail", () => {
    renderNavLink({}, true);
    const link = screen.getByRole("link", { name: "Projects" });
    expect([...link.classList]).toContain(RAIL_HIDDEN_LABEL_CLASS);
  });

  test("keeps the 2rem row height, now from the density-scaled control token", () => {
    renderNavLink();
    const classes = [...screen.getByRole("link").classList];
    expect(classes).toContain(ROW_HEIGHT_CLASS);
    expect(classes).not.toContain("h-8");
  });

  test("routes the item icon through the decorative icon slot", () => {
    renderNavLink({
      item: {
        href: "/projects",
        icon: <svg data-testid="icon" />,
        label: "Projects",
      },
    });
    const slot = screen.getByTestId("icon").parentElement;
    expect(slot?.getAttribute("data-slot")).toBe("sidebar-menu-button-icon");
    expect(slot?.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByRole("link", { name: "Projects" })).toBeTruthy();
  });

  test("passes className and other props through to the row", () => {
    renderNavLink({ className: "font-semibold", id: "row" });
    const row = screen.getByRole("link", { name: "Projects" });
    expect(row.id).toBe("row");
    expect(row.tagName).toBe("A");
    expect([...row.classList]).toContain("font-semibold");
  });

  test("a labelled rail grows to fit: no fixed height, no repeated tooltip", () => {
    render(
      <SidebarProvider collapsible="icon" defaultOpen={false} railLabel="below">
        <TooltipProvider>
          <NavLink
            active={false}
            item={{
              href: "/projects",
              icon: <svg data-testid="icon" />,
              label: "Projects",
            }}
          />
        </TooltipProvider>
      </SidebarProvider>,
    );
    const link = screen.getByRole("link", { name: "Projects" });
    const classes = [...link.classList];
    expect(classes).toContain("h-auto");
    expect(classes).not.toContain(ROW_HEIGHT_CLASS);
    expect(classes).toContain("flex-col");
    expect(link.hasAttribute("data-state")).toBe(false);
  });
});
