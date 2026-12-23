import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { MouseEvent } from "react";
import { AppShell } from "../src/app-shell";
import type { LinkComponent } from "../src/section-tabs";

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

const MINIMAL_NAV = [
  { id: "main", items: [{ href: "/projects", label: "Projects" }] },
];

describe("AppShell", () => {
  test("renders every slot it is given", () => {
    render(
      <AppShell
        actions={<button type="button">Settings</button>}
        brand={<span>Brand</span>}
        breadcrumb={<span>Breadcrumb</span>}
        primaryNav={MINIMAL_NAV}
        sidebarFooter={<span>Footer</span>}
      >
        <p>Content</p>
      </AppShell>,
    );

    expect(screen.getByText("Brand")).toBeTruthy();
    expect(screen.getByText("Breadcrumb")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Settings" })).toBeTruthy();
    expect(screen.getByText("Footer")).toBeTruthy();
    expect(screen.getByText("Content")).toBeTruthy();
  });

  test("renders primaryNav items with the active one derived from activeHref", () => {
    render(
      <AppShell activeHref="/projects" brand="Brand" primaryNav={MINIMAL_NAV}>
        content
      </AppShell>,
    );

    const link = screen.getByRole("link", { name: "Projects" });
    expect(link.getAttribute("data-active")).toBe("true");
  });

  test("sectionNav renders above the content, exactly what is passed", () => {
    render(
      <AppShell
        brand="Brand"
        primaryNav={MINIMAL_NAV}
        sectionNav={<div data-testid="section-nav">Sections</div>}
      >
        content
      </AppShell>,
    );

    expect(screen.getByTestId("section-nav")).toBeTruthy();
  });

  test("defaultSidebarOpen: false renders collapsed", () => {
    const { container } = render(
      <AppShell
        brand="Brand"
        defaultSidebarOpen={false}
        primaryNav={MINIMAL_NAV}
      >
        content
      </AppShell>,
    );

    expect(container.querySelector('[data-state="collapsed"]')).not.toBeNull();
  });

  test("defaultIsMobile: true renders the sidebar as a sheet, not inline", () => {
    // No live matchMedia result available (SSR-like), so defaultIsMobile is
    // the only source of truth - a live result would otherwise win over it.
    // @ts-expect-error simulating an environment without matchMedia support
    window.matchMedia = undefined;

    render(
      <AppShell brand="Brand" defaultIsMobile primaryNav={MINIMAL_NAV}>
        content
      </AppShell>,
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("link", { name: "Projects" })).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Toggle sidebar" }));

    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  test("tapping a nav item closes the mobile sheet", () => {
    stubMatchMedia(true);
    const PreventNavigationLink: LinkComponent = ({
      href,
      className,
      onClick,
      children,
    }) => (
      <a
        className={className}
        href={href}
        onClick={(event: MouseEvent<HTMLAnchorElement>) => {
          event.preventDefault();
          onClick?.(event);
        }}
      >
        {children}
      </a>
    );

    render(
      <AppShell
        brand="Brand"
        linkComponent={PreventNavigationLink}
        primaryNav={MINIMAL_NAV}
      >
        content
      </AppShell>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle sidebar" }));
    fireEvent.click(screen.getByRole("link", { name: "Projects" }));

    expect(screen.queryByRole("dialog")).toBeNull();
  });

  test("renders primary-nav items as a plain anchor by default", () => {
    render(
      <AppShell brand="Brand" primaryNav={MINIMAL_NAV}>
        content
      </AppShell>,
    );

    const link = screen.getByRole("link", { name: "Projects" });
    expect(link.tagName).toBe("A");
    expect(link.hasAttribute("data-router-link")).toBe(false);
  });

  test("linkComponent renders each primary-nav item", () => {
    const hrefs: string[] = [];
    const RouterLink: LinkComponent = (props) => {
      hrefs.push(props.href);
      return <a data-router-link="" {...props} />;
    };

    render(
      <AppShell
        activeHref="/projects"
        brand="Brand"
        linkComponent={RouterLink}
        primaryNav={MINIMAL_NAV}
      >
        content
      </AppShell>,
    );

    const link = screen.getByRole("link", { name: "Projects" });
    expect(link.hasAttribute("data-router-link")).toBe(true);
    expect(link.getAttribute("href")).toBe("/projects");
    expect(link.getAttribute("data-active")).toBe("true");
    expect(hrefs).toContain("/projects");
  });
});

const DEFAULT_PANEL_CLASS =
  "flex-1 min-h-0 overflow-auto min-w-0 bg-background";
const DEFAULT_PROVIDER_CLASS = "flex h-full w-full min-w-0 flex-1 bg-sidebar";
const INSET_PANEL_TOKEN_CLASSES = [
  "my-(--sidebar-inset-gap)",
  "me-(--sidebar-inset-gap)",
  "rounded-(--sidebar-inset-radius)",
  "ms-(--sidebar-inset-start-gap)",
  "ring-(length:--sidebar-inset-ring-width)",
  "border-(length:--sidebar-inset-border-width)",
  "border-(--sidebar-inset-border-color)",
];
const SHELL_INSET_TOKEN_MAPPINGS = [
  "[--sidebar-inset-gap:var(--app-shell-inset-gap)]",
  "[--sidebar-inset-start-gap:var(--app-shell-inset-start-gap)]",
  "[--sidebar-inset-radius:var(--app-shell-inset-radius)]",
  "[--sidebar-inset-shadow:var(--app-shell-inset-shadow)]",
  "[--sidebar-inset-ring-width:var(--app-shell-inset-ring-width)]",
  "[--sidebar-inset-border-width:var(--app-shell-inset-border-width)]",
  "[--sidebar-inset-border-color:var(--app-shell-inset-border-color)]",
  "[--sidebar-inset-divider-width:var(--app-shell-inset-divider-width)]",
];

function sidebarRoot(container: HTMLElement): HTMLElement {
  const root = container.querySelector<HTMLElement>('[data-slot="sidebar"]');
  if (root === null) throw new Error("no sidebar root");
  return root;
}

describe("AppShell variant", () => {
  test("defaults to sidebar: a plain main panel and the sidebar's divider", () => {
    const { container } = render(
      <AppShell brand="Brand" primaryNav={MINIMAL_NAV}>
        content
      </AppShell>,
    );

    const main = screen.getByRole("main");
    expect(main.className).toBe(DEFAULT_PANEL_CLASS);
    expect(main.hasAttribute("data-slot")).toBe(false);
    expect(container.firstElementChild?.className).toBe(DEFAULT_PROVIDER_CLASS);
    expect(sidebarRoot(container).getAttribute("data-variant")).toBe("sidebar");
    expect(sidebarRoot(container).className).toInclude("border-sidebar-border");
  });

  test("inset renders SidebarInset's token-driven panel, mapped to the shell's own tokens", () => {
    const { container } = render(
      <AppShell brand="Brand" primaryNav={MINIMAL_NAV} variant="inset">
        content
      </AppShell>,
    );

    const main = screen.getByRole("main");
    expect(main.getAttribute("data-slot")).toBe("sidebar-inset");
    expect(main.getAttribute("data-variant")).toBe("inset");
    for (const token of INSET_PANEL_TOKEN_CLASSES) {
      expect([...main.classList]).toContain(token);
    }
    expect([...main.classList]).toContain("block");
    expect([...main.classList]).not.toContain("flex");
    const provider = [...(container.firstElementChild?.classList ?? [])];
    for (const mapping of SHELL_INSET_TOKEN_MAPPINGS) {
      expect(provider).toContain(mapping);
    }
    expect(sidebarRoot(container).getAttribute("data-variant")).toBe("inset");
    expect(sidebarRoot(container).className).toInclude(
      "border-r-(length:--sidebar-inset-divider-width)",
    );
  });

  test("inset keeps the panel raised on mobile, as the shell always did", () => {
    stubMatchMedia(true);
    render(
      <AppShell brand="Brand" primaryNav={MINIMAL_NAV} variant="inset">
        content
      </AppShell>,
    );

    expect([...screen.getByRole("main").classList]).toContain(
      "my-(--sidebar-inset-gap)",
    );
  });

  test("sidebarProviderProps.variant selects the inset panel too", () => {
    render(
      <AppShell
        brand="Brand"
        primaryNav={MINIMAL_NAV}
        sidebarProviderProps={{ variant: "inset" }}
      >
        content
      </AppShell>,
    );

    expect(screen.getByRole("main").getAttribute("data-slot")).toBe(
      "sidebar-inset",
    );
  });

  test("the named variant wins over sidebarProviderProps.variant", () => {
    render(
      <AppShell
        brand="Brand"
        primaryNav={MINIMAL_NAV}
        sidebarProviderProps={{ variant: "inset" }}
        variant="sidebar"
      >
        content
      </AppShell>,
    );

    expect(screen.getByRole("main").className).toBe(DEFAULT_PANEL_CLASS);
  });
});

describe("AppShell sidebarProviderProps", () => {
  test("railLabel defaults to hidden on the rail", () => {
    render(
      <AppShell
        brand="Brand"
        defaultSidebarOpen={false}
        primaryNav={MINIMAL_NAV}
      >
        content
      </AppShell>,
    );

    const link = screen.getByRole("link", { name: "Projects" });
    expect([...link.classList]).not.toContain("flex-col");
  });

  test("railLabel below stacks each rail item's icon over its label", () => {
    render(
      <AppShell
        brand="Brand"
        defaultSidebarOpen={false}
        primaryNav={MINIMAL_NAV}
        sidebarProviderProps={{ railLabel: "below" }}
      >
        content
      </AppShell>,
    );

    const link = screen.getByRole("link", { name: "Projects" });
    expect([...link.classList]).toContain("flex-col");
  });

  test("open and onOpenChange control the desktop state", () => {
    const onOpenChange = mock((_open: boolean) => {});
    const { container } = render(
      <AppShell
        brand="Brand"
        primaryNav={MINIMAL_NAV}
        sidebarProviderProps={{ open: false, onOpenChange }}
      >
        content
      </AppShell>,
    );

    const [trigger] = screen.getAllByRole("button", { name: "Toggle sidebar" });
    if (trigger === undefined) throw new Error("no sidebar trigger");
    fireEvent.click(trigger);

    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(sidebarRoot(container).getAttribute("data-state")).toBe("collapsed");
  });

  test("collapsible defaults to icon and can be overridden", () => {
    const { container, rerender } = render(
      <AppShell brand="Brand" primaryNav={MINIMAL_NAV}>
        content
      </AppShell>,
    );
    expect(sidebarRoot(container).getAttribute("data-collapsible")).toBe(
      "icon",
    );

    rerender(
      <AppShell
        brand="Brand"
        primaryNav={MINIMAL_NAV}
        sidebarProviderProps={{ collapsible: "offcanvas" }}
      >
        content
      </AppShell>,
    );
    expect(sidebarRoot(container).getAttribute("data-collapsible")).toBe(
      "offcanvas",
    );
  });

  test("an explicitly undefined collapsible keeps the icon default", () => {
    const { container } = render(
      <AppShell
        brand="Brand"
        primaryNav={MINIMAL_NAV}
        sidebarProviderProps={{ collapsible: undefined }}
      >
        content
      </AppShell>,
    );
    expect(sidebarRoot(container).getAttribute("data-collapsible")).toBe(
      "icon",
    );
  });

  test("className merges onto the provider root and attributes pass through", () => {
    const { container } = render(
      <AppShell
        brand="Brand"
        primaryNav={MINIMAL_NAV}
        sidebarProviderProps={{ className: "bg-muted", id: "shell" }}
      >
        content
      </AppShell>,
    );

    const root = container.firstElementChild;
    expect(root?.id).toBe("shell");
    expect([...(root?.classList ?? [])]).toContain("bg-muted");
    expect([...(root?.classList ?? [])]).not.toContain("bg-sidebar");
  });

  test("defaultSidebarOpen wins over sidebarProviderProps.defaultOpen", () => {
    const { container } = render(
      <AppShell
        brand="Brand"
        defaultSidebarOpen={false}
        primaryNav={MINIMAL_NAV}
        sidebarProviderProps={{ defaultOpen: true }}
      >
        content
      </AppShell>,
    );

    expect(sidebarRoot(container).getAttribute("data-state")).toBe("collapsed");
  });
});

const DEFAULT_CONTENT_CLASS =
  "mx-auto flex min-h-full w-full max-w-6xl flex-col gap-4 p-4 md:p-6";

describe("AppShell panel and content overrides", () => {
  test("by default the content column keeps its classes", () => {
    render(
      <AppShell brand="Brand" primaryNav={MINIMAL_NAV}>
        <p>content</p>
      </AppShell>,
    );

    expect(screen.getByText("content").parentElement?.className).toBe(
      DEFAULT_CONTENT_CLASS,
    );
  });

  for (const variant of ["sidebar", "inset"] as const) {
    test(`${variant}: mainProps lands on the panel, className merged after bg-background`, () => {
      render(
        <AppShell
          brand="Brand"
          mainProps={{ className: "bg-muted", id: "panel" }}
          primaryNav={MINIMAL_NAV}
          variant={variant}
        >
          content
        </AppShell>,
      );

      const main = screen.getByRole("main");
      expect(main.id).toBe("panel");
      expect([...main.classList]).toContain("bg-muted");
      expect([...main.classList]).not.toContain("bg-background");
    });

    test(`${variant}: contentClassName merges onto the content column`, () => {
      render(
        <AppShell
          brand="Brand"
          contentClassName="max-w-none p-0"
          primaryNav={MINIMAL_NAV}
          variant={variant}
        >
          <p>content</p>
        </AppShell>,
      );

      const column = [
        ...(screen.getByText("content").parentElement?.classList ?? []),
      ];
      expect(column).toContain("max-w-none");
      expect(column).toContain("p-0");
      expect(column).not.toContain("max-w-6xl");
      expect(column).not.toContain("p-4");
    });
  }
});
