import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { useState } from "react";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarInset,
  SidebarMenuButton,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "../src/sidebar";
import {
  SIDEBAR_COOKIE_NAME,
  type SidebarCollapsible,
  type SidebarRailLabel,
  type SidebarVariant,
} from "../src/sidebar-constants";

const RAIL_HIDDEN_LABEL_CLASS =
  "[&>*:not(svg):not([data-slot=sidebar-menu-button-icon])]:sr-only";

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

function clearSidebarCookie(): void {
  document.cookie = `${SIDEBAR_COOKIE_NAME}=; path=/; max-age=0`;
}

const originalMatchMedia = window.matchMedia;

beforeEach(() => {
  (
    window as unknown as { happyDOM: { setURL: (url: string) => void } }
  ).happyDOM.setURL("http://localhost/");
  stubMatchMedia(false);
  clearSidebarCookie();
});

afterEach(() => {
  cleanup();
  window.matchMedia = originalMatchMedia;
  clearSidebarCookie();
});

describe("SidebarProvider cookie persistence", () => {
  test("toggling the trigger writes the open state to document.cookie", () => {
    render(
      <SidebarProvider>
        <SidebarTrigger />
        <Sidebar>
          <SidebarContent>content</SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );

    expect(document.cookie).not.toInclude(SIDEBAR_COOKIE_NAME);

    fireEvent.click(screen.getByRole("button", { name: "Toggle sidebar" }));

    expect(document.cookie).toInclude(`${SIDEBAR_COOKIE_NAME}=false`);
  });

  /**
   * These two pin the contract deliberately: the provider writes the cookie
   * but never reads it back. Reading it on the client renders defaultOpen
   * first and corrects after mount, which is a visible flash on every reload.
   * Seeding is the consumer's job, server-side, through defaultOpen.
   */
  test("a persisted cookie does not override defaultOpen on mount", () => {
    document.cookie = `${SIDEBAR_COOKIE_NAME}=false; path=/`;

    render(
      <SidebarProvider>
        <Sidebar data-testid="sidebar">
          <SidebarContent>content</SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );

    expect(screen.getByTestId("sidebar").getAttribute("data-state")).toBe(
      "expanded",
    );
  });

  test("defaultOpen is what renders, on first paint and after", () => {
    document.cookie = `${SIDEBAR_COOKIE_NAME}=true; path=/`;

    render(
      <SidebarProvider defaultOpen={false}>
        <Sidebar data-testid="sidebar">
          <SidebarContent>content</SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );

    expect(screen.getByTestId("sidebar").getAttribute("data-state")).toBe(
      "collapsed",
    );
  });
});

describe("Sidebar mobile fallback", () => {
  test("renders as a fixed panel on desktop", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider>
        <Sidebar data-testid="sidebar">
          <SidebarContent>content</SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );

    expect(screen.getByTestId("sidebar").getAttribute("data-state")).toBe(
      "expanded",
    );
  });

  test("renders inside a Sheet dialog on a mobile viewport", () => {
    stubMatchMedia(true);
    render(
      <SidebarProvider>
        <SidebarTrigger />
        <Sidebar>
          <SidebarContent>mobile content</SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle sidebar" }));

    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText("mobile content")).toBeTruthy();
  });
});

function SidebarStateProbe() {
  const { open, openMobile } = useSidebar();
  return (
    <output
      data-open={open}
      data-open-mobile={openMobile}
      data-testid="probe"
    />
  );
}

describe("Sidebar mobile state is separate from the desktop state", () => {
  test("defaultOpen does not open the Sheet on a mobile viewport", () => {
    stubMatchMedia(true);
    render(
      <SidebarProvider defaultOpen>
        <Sidebar data-testid="sidebar">
          <SidebarContent>mobile content</SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByText("mobile content")).toBeNull();
    expect(screen.queryByTestId("sidebar")).toBeNull();
  });

  test("the trigger opens the Sheet without touching open or the cookie", () => {
    stubMatchMedia(true);
    render(
      <SidebarProvider defaultOpen>
        <SidebarTrigger />
        <SidebarStateProbe />
        <Sidebar>
          <SidebarContent>mobile content</SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle sidebar" }));

    expect(screen.getByRole("dialog")).toBeTruthy();
    const probe = screen.getByTestId("probe");
    expect(probe.getAttribute("data-open-mobile")).toBe("true");
    expect(probe.getAttribute("data-open")).toBe("true");
    expect(document.cookie).not.toInclude(SIDEBAR_COOKIE_NAME);
  });

  test("the trigger on desktop toggles open and leaves openMobile closed", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider defaultOpen>
        <SidebarTrigger />
        <SidebarStateProbe />
        <Sidebar data-testid="sidebar">
          <SidebarContent>content</SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle sidebar" }));

    expect(screen.getByTestId("sidebar").getAttribute("data-state")).toBe(
      "collapsed",
    );
    const probe = screen.getByTestId("probe");
    expect(probe.getAttribute("data-open")).toBe("false");
    expect(probe.getAttribute("data-open-mobile")).toBe("false");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("SidebarProvider defaultIsMobile", () => {
  // matchMedia genuinely does not exist during SSR - stubbing it to undefined
  // reproduces that, rather than a desktop-viewport mock that would mask
  // whether defaultIsMobile is actually reaching useMobile().
  function stubNoMatchMediaSupport(): void {
    // @ts-expect-error simulating an environment without matchMedia support
    window.matchMedia = undefined;
  }

  test("renders the mobile Sheet on first render when matchMedia is unavailable", () => {
    stubNoMatchMediaSupport();
    render(
      <SidebarProvider defaultIsMobile>
        <SidebarTrigger />
        <Sidebar data-testid="sidebar">
          <SidebarContent>mobile content</SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );

    expect(screen.queryByTestId("sidebar")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Toggle sidebar" }));

    expect(screen.getByRole("dialog")).toBeTruthy();
  });

  test("stays on the desktop shape when matchMedia is unavailable and defaultIsMobile is unset", () => {
    stubNoMatchMediaSupport();
    render(
      <SidebarProvider>
        <Sidebar data-testid="sidebar">
          <SidebarContent>content</SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("sidebar")).toBeTruthy();
  });
});

describe("Sidebar collapse modes", () => {
  // The default has to stay offcanvas: an existing consumer that never passed
  // `collapsible` must not silently gain a rail.
  test("collapsing offcanvas takes the sidebar to zero width", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider defaultOpen={false}>
        <Sidebar data-testid="sidebar" />
      </SidebarProvider>,
    );

    const sidebar = screen.getByTestId("sidebar");
    expect(sidebar.getAttribute("data-state")).toBe("collapsed");
    expect([...sidebar.classList]).toContain("w-0");
  });

  test("collapsing in icon mode keeps a rail at the icon width", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider defaultOpen={false} collapsible="icon">
        <Sidebar data-testid="sidebar" />
      </SidebarProvider>,
    );

    const sidebar = screen.getByTestId("sidebar");
    expect(sidebar.getAttribute("data-state")).toBe("collapsed");
    expect([...sidebar.classList]).toContain("w-(--sidebar-width-icon)");
    expect([...sidebar.classList]).not.toContain("w-0");
  });

  test("collapsible none stays expanded even when open is false", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider defaultOpen={false} collapsible="none">
        <Sidebar data-testid="sidebar" />
      </SidebarProvider>,
    );

    const sidebar = screen.getByTestId("sidebar");
    expect(sidebar.getAttribute("data-state")).toBe("expanded");
    expect([...sidebar.classList]).toContain("w-(--sidebar-width)");
  });

  test("the expanded width comes from the token, not a hardcoded class", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider>
        <Sidebar data-testid="sidebar" />
      </SidebarProvider>,
    );

    const classes = [...screen.getByTestId("sidebar").classList];
    expect(classes).toContain("w-(--sidebar-width)");
    expect(classes).not.toContain("w-64");
  });
});

describe("Sidebar icon rail affects its descendants", () => {
  // Without this the rail shows labels wrapping against a 3rem column. The
  // state has to be readable from context, not recomputed per consumer.
  test("a menu button hides everything but its icon on the rail", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider defaultOpen={false} collapsible="icon">
        <Sidebar>
          <SidebarGroup data-testid="group">
            <SidebarMenuButton data-testid="button">label</SidebarMenuButton>
          </SidebarGroup>
        </Sidebar>
      </SidebarProvider>,
    );

    expect([...screen.getByTestId("button").classList]).toContain(
      RAIL_HIDDEN_LABEL_CLASS,
    );
    expect([...screen.getByTestId("group").classList]).toContain("px-0");
  });

  test("a menu button sizes a bare icon and keeps it from shrinking", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider>
        <Sidebar>
          <SidebarMenuButton data-testid="md">label</SidebarMenuButton>
          <SidebarMenuButton size="sm" data-testid="sm">
            label
          </SidebarMenuButton>
        </Sidebar>
      </SidebarProvider>,
    );

    const md = [...screen.getByTestId("md").classList];
    expect(md).toContain(
      "[&_svg:not([class*='size-'])]:size-(--control-icon-md)",
    );
    expect(md).toContain("[&_svg]:shrink-0");
    expect([...screen.getByTestId("sm").classList]).toContain(
      "[&_svg:not([class*='size-'])]:size-(--control-icon-sm)",
    );
  });

  test("an expanded sidebar leaves its descendants alone", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider collapsible="icon">
        <Sidebar>
          <SidebarGroup data-testid="group">
            <SidebarMenuButton data-testid="button">label</SidebarMenuButton>
          </SidebarGroup>
        </Sidebar>
      </SidebarProvider>,
    );

    expect([...screen.getByTestId("button").classList]).not.toContain(
      RAIL_HIDDEN_LABEL_CLASS,
    );
    expect([...screen.getByTestId("group").classList]).not.toContain("px-0");
  });

  test("a mobile sheet is never a rail, whatever collapsible says", () => {
    stubMatchMedia(true);
    render(
      <SidebarProvider defaultOpen={false} collapsible="icon">
        <SidebarTrigger />
        <Sidebar>
          <SidebarGroup data-testid="group">
            <SidebarMenuButton data-testid="button">label</SidebarMenuButton>
          </SidebarGroup>
        </Sidebar>
      </SidebarProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle sidebar" }));

    expect([...screen.getByTestId("button").classList]).not.toContain(
      RAIL_HIDDEN_LABEL_CLASS,
    );
    expect([...screen.getByTestId("group").classList]).not.toContain("px-0");
  });
});

describe("SidebarContent overflow on the icon rail", () => {
  const RAIL_LABELS = ["Build", "Monitor", "Settings"];

  function renderContent(open: boolean) {
    render(
      <SidebarProvider defaultOpen={open} collapsible="icon">
        <Sidebar>
          <SidebarContent data-testid="content">
            {RAIL_LABELS.map((label) => (
              <SidebarGroup key={label}>
                <SidebarGroupLabel>{label}</SidebarGroupLabel>
              </SidebarGroup>
            ))}
          </SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );
    return [...screen.getByTestId("content").classList];
  }

  test("the rail clips sideways so a faded label cannot add a horizontal scrollbar", () => {
    const classes = renderContent(false);
    expect(classes).toContain("overflow-x-hidden");
    expect(classes).toContain("overflow-y-auto");
    expect(classes).not.toContain("overflow-auto");
  });

  test("the expanded panel scrolls both ways, exactly as before", () => {
    const classes = renderContent(true);
    expect(classes).toContain("overflow-auto");
    expect(classes).not.toContain("overflow-x-hidden");
  });

  test("the label's own fade is unchanged, so the transition looks the same", () => {
    renderContent(false);
    const classes = [...screen.getByText("Settings").classList];
    expect(classes).toContain("-mt-8");
    expect(classes).toContain("opacity-0");
    expect(classes).toContain("transition-[margin,opacity]");
    expect(classes).not.toContain("overflow-hidden");
  });

  test("still renders outside a provider, as before", () => {
    render(<SidebarContent data-testid="content">content</SidebarContent>);
    expect([...screen.getByTestId("content").classList]).toContain(
      "overflow-auto",
    );
  });
});

describe("Sidebar inset variant", () => {
  test("inset reads its divider from a token that is 0 by default", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider variant="inset">
        <Sidebar data-testid="sidebar" />
      </SidebarProvider>,
    );

    const classes = [...screen.getByTestId("sidebar").classList];
    expect(classes).toContain(
      "border-r-(length:--sidebar-inset-divider-width)",
    );
    expect(classes).not.toContain("border-r-(length:--border-width)");
    expect(screen.getByTestId("sidebar").getAttribute("data-variant")).toBe(
      "inset",
    );
  });

  test("the default variant keeps its right border", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider>
        <Sidebar data-testid="sidebar" />
      </SidebarProvider>,
    );

    expect([...screen.getByTestId("sidebar").classList].join(" ")).toInclude(
      "border-sidebar-border",
    );
  });
});

describe("Sidebar participates in the token contract", () => {
  // --sidebar defaults to var(--background), so wiring the role changes
  // nothing visually - it makes the role a consumer can already set reachable.
  test("reads the sidebar colour roles rather than the page canvas", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider>
        <Sidebar data-testid="sidebar" />
      </SidebarProvider>,
    );

    const classes = [...screen.getByTestId("sidebar").classList];
    expect(classes).toContain("bg-sidebar");
    expect(classes).toContain("text-sidebar-foreground");
    expect(classes).not.toContain("bg-background");
  });

  // A literal opts the element out of [data-density] entirely, which is the
  // mistake this package's own docs warn about.
  test("sub-components take their spacing from density tokens", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider>
        <Sidebar>
          <SidebarContent data-testid="content">
            <SidebarGroup data-testid="group">
              <SidebarMenuButton data-testid="button">x</SidebarMenuButton>
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );

    expect([...screen.getByTestId("content").classList]).toContain(
      "p-(--sidebar-padding)",
    );
    expect([...screen.getByTestId("group").classList]).toContain(
      "p-(--sidebar-padding)",
    );
    const button = [...screen.getByTestId("button").classList];
    expect(button).toContain("px-(--sidebar-item-padding-x)");
    expect(button).toContain("py-(--sidebar-item-padding-y)");
    expect(button).not.toContain("px-2");
  });
});

describe("SidebarInset", () => {
  test("renders as a <main> filling the remaining width", () => {
    render(<SidebarInset data-testid="inset">content</SidebarInset>);
    const inset = screen.getByTestId("inset");
    expect(inset.tagName).toBe("MAIN");
    expect(inset.className).toInclude("flex-1");
  });
});

describe("SidebarGroupLabel", () => {
  test("visible when the sidebar is expanded", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider collapsible="icon">
        <Sidebar>
          <SidebarGroup>
            <SidebarGroupLabel data-testid="label">Section</SidebarGroupLabel>
          </SidebarGroup>
        </Sidebar>
      </SidebarProvider>,
    );
    expect([...screen.getByTestId("label").classList]).not.toContain(
      "opacity-0",
    );
  });

  test("hidden once the sidebar collapses to an icon rail", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider defaultOpen={false} collapsible="icon">
        <Sidebar>
          <SidebarGroup>
            <SidebarGroupLabel data-testid="label">Section</SidebarGroupLabel>
          </SidebarGroup>
        </Sidebar>
      </SidebarProvider>,
    );
    expect([...screen.getByTestId("label").classList]).toContain("opacity-0");
  });
});

describe("SidebarGroupContent", () => {
  test("renders its children in a plain content wrapper", () => {
    render(
      <SidebarGroupContent data-testid="content">items</SidebarGroupContent>,
    );
    const content = screen.getByTestId("content");
    expect(content.getAttribute("data-slot")).toBe("sidebar-group-content");
    expect(screen.getByText("items")).toBeTruthy();
  });
});

describe("SidebarMenuButton size", () => {
  function renderButton(size?: "sm" | "md" | "lg") {
    stubMatchMedia(false);
    return render(
      <SidebarProvider>
        <Sidebar>
          <SidebarMenuButton data-testid="button" size={size}>
            label
          </SidebarMenuButton>
        </Sidebar>
      </SidebarProvider>,
    );
  }

  test("defaults to no extra height/font override", () => {
    renderButton();
    const classes = [...screen.getByTestId("button").classList];
    expect(classes).not.toContain("h-(--control-height-sm)");
    expect(classes).not.toContain("h-(--control-height-lg)");
  });

  test("sm applies the smaller control height and font tokens", () => {
    renderButton("sm");
    const classes = [...screen.getByTestId("button").classList];
    expect(classes).toContain("h-(--control-height-sm)");
  });

  test("lg applies the larger control height and font tokens", () => {
    renderButton("lg");
    const classes = [...screen.getByTestId("button").classList];
    expect(classes).toContain("h-(--control-height-lg)");
  });
});

describe("SidebarMenuButton tooltip", () => {
  test("renders normally as a plain button when no tooltip is given", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider>
        <Sidebar>
          <SidebarMenuButton>label</SidebarMenuButton>
        </Sidebar>
      </SidebarProvider>,
    );
    expect(screen.getByRole("button", { name: "label" })).toBeTruthy();
  });

  test("still renders as a button when a tooltip is given", () => {
    stubMatchMedia(false);
    render(
      <SidebarProvider>
        <Sidebar>
          <SidebarMenuButton tooltip="Tooltip text">label</SidebarMenuButton>
        </Sidebar>
      </SidebarProvider>,
    );
    expect(screen.getByRole("button", { name: "label" })).toBeTruthy();
  });
});

describe("SidebarMenuButton rail labels", () => {
  const LABEL_SIZE_CLASS = "text-[length:var(--sidebar-rail-label-size)]";
  const TILE_CLASS = "size-(--sidebar-rail-icon-tile)";

  function renderRail({
    open = false,
    providerRailLabel,
    buttonRailLabel,
  }: {
    open?: boolean;
    providerRailLabel?: SidebarRailLabel;
    buttonRailLabel?: SidebarRailLabel;
  }) {
    render(
      <SidebarProvider
        defaultOpen={open}
        collapsible="icon"
        railLabel={providerRailLabel}
      >
        <Sidebar>
          <SidebarMenuButton
            data-testid="button"
            icon={<span data-testid="avatar">AT</span>}
            railLabel={buttonRailLabel}
          >
            Account
          </SidebarMenuButton>
        </Sidebar>
      </SidebarProvider>,
    );
    return screen.getByTestId("button");
  }

  test("the rail keeps the label for screen readers instead of display:none", () => {
    const classes = [...renderRail({}).classList];
    expect(classes).toContain(RAIL_HIDDEN_LABEL_CLASS);
    expect(classes).not.toContain("[&>*:not(svg)]:hidden");
  });

  test("the icon slot is decorative, so only the label names the button", () => {
    renderRail({});
    expect(screen.getByRole("button", { name: "Account" })).toBeTruthy();
    expect(
      screen.getByTestId("avatar").parentElement?.getAttribute("aria-hidden"),
    ).toBe("true");
  });

  test("an icon slot holds any node, is exempt from hiding and is a tile on any rail", () => {
    renderRail({});
    const slot = screen.getByTestId("avatar").parentElement;
    expect(slot?.getAttribute("data-slot")).toBe("sidebar-menu-button-icon");
    expect(screen.getByText("Account").getAttribute("data-slot")).toBe(
      "sidebar-menu-button-label",
    );
    expect(slot?.className).toInclude(TILE_CLASS);
  });

  test("iconClassName and labelClassName merge onto the slot wrappers", () => {
    render(
      <SidebarProvider>
        <Sidebar>
          <SidebarMenuButton
            icon={<span data-testid="icon">I</span>}
            iconClassName="text-primary"
            labelClassName="font-semibold"
          >
            Inbox
          </SidebarMenuButton>
        </Sidebar>
      </SidebarProvider>,
    );
    expect(screen.getByTestId("icon").parentElement?.className).toInclude(
      "text-primary",
    );
    expect(screen.getByText("Inbox").className).toInclude("font-semibold");
  });

  test("railLabel below works without an icon slot: bare svg plus a span", () => {
    render(
      <SidebarProvider defaultOpen={false} collapsible="icon" railLabel="below">
        <Sidebar>
          <SidebarMenuButton data-testid="button">
            <svg aria-hidden="true" />
            <span>Home</span>
          </SidebarMenuButton>
        </Sidebar>
      </SidebarProvider>,
    );
    const button = screen.getByTestId("button");
    expect([...button.classList]).toContain("flex-col");
    expect([...button.classList]).toContain(
      "[&>*:not(svg):not([data-slot=sidebar-menu-button-icon])]:truncate",
    );
    expect(button.querySelector("[data-slot]")).toBeNull();
    expect(screen.getByRole("button", { name: "Home" })).toBeTruthy();
  });

  test("the tooltip is suppressed on a labelled rail, where it would repeat the label", async () => {
    render(
      <SidebarProvider defaultOpen={false} collapsible="icon" railLabel="below">
        <Sidebar>
          <SidebarMenuButton tooltip="Inbox tip">
            <span>Inbox</span>
          </SidebarMenuButton>
        </Sidebar>
      </SidebarProvider>,
    );
    fireEvent.focus(screen.getByRole("button", { name: "Inbox" }));
    expect(await screen.findByText("Inbox tip")).toBeTruthy();
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  test("the tooltip still shows on a rail whose labels are hidden", async () => {
    render(
      <SidebarProvider defaultOpen={false} collapsible="icon">
        <Sidebar>
          <SidebarMenuButton tooltip="Inbox tip">
            <span>Inbox</span>
          </SidebarMenuButton>
        </Sidebar>
      </SidebarProvider>,
    );
    fireEvent.focus(screen.getByRole("button", { name: "Inbox" }));
    expect(await screen.findByRole("tooltip")).toBeTruthy();
  });

  test("railLabel below stacks the icon over a small visible label", () => {
    const classes = [...renderRail({ providerRailLabel: "below" }).classList];
    expect(classes).toContain("flex-col");
    expect(classes).toContain(LABEL_SIZE_CLASS);
    expect(classes).not.toContain(RAIL_HIDDEN_LABEL_CLASS);
    expect(classes).toContain("leading-(--sidebar-rail-label-leading)");
    expect(screen.getByTestId("avatar").parentElement?.className).toInclude(
      TILE_CLASS,
    );
  });

  test("a button's own railLabel wins over the provider's", () => {
    const classes = [
      ...renderRail({ providerRailLabel: "below", buttonRailLabel: "hidden" })
        .classList,
    ];
    expect(classes).toContain(RAIL_HIDDEN_LABEL_CLASS);
    expect(classes).not.toContain("flex-col");
  });

  test("an expanded sidebar ignores railLabel", () => {
    const classes = [
      ...renderRail({ open: true, providerRailLabel: "below" }).classList,
    ];
    expect(classes).not.toContain("flex-col");
    expect(classes).not.toContain(LABEL_SIZE_CLASS);
    expect(classes).not.toContain(RAIL_HIDDEN_LABEL_CLASS);
    expect(screen.getByTestId("avatar").parentElement?.className).not.toInclude(
      TILE_CLASS,
    );
  });

  test("without icon the children render exactly as before, unwrapped", () => {
    render(
      <SidebarProvider>
        <Sidebar>
          <SidebarMenuButton data-testid="button">
            <svg aria-hidden="true" />
            <span>Home</span>
          </SidebarMenuButton>
        </Sidebar>
      </SidebarProvider>,
    );
    const button = screen.getByTestId("button");
    expect(button.querySelector("[data-slot]")).toBeNull();
    expect(button.children).toHaveLength(2);
  });

  test("with asChild the icon and label land inside the child element", () => {
    render(
      <SidebarProvider defaultOpen={false} collapsible="icon">
        <Sidebar>
          <SidebarMenuButton asChild icon={<svg data-testid="icon" />}>
            <a href="/home">Home</a>
          </SidebarMenuButton>
        </Sidebar>
      </SidebarProvider>,
    );
    const link = screen.getByRole("link", { name: "Home" });
    expect(link.getAttribute("href")).toBe("/home");
    expect([...link.classList]).toContain(RAIL_HIDDEN_LABEL_CLASS);
    expect(
      link.querySelector("[data-slot=sidebar-menu-button-icon]")?.firstChild,
    ).toBe(screen.getByTestId("icon"));
    expect(
      link.querySelector("[data-slot=sidebar-menu-button-label]")?.textContent,
    ).toBe("Home");
  });
});

describe("Sidebar root styling hooks", () => {
  test("carries a named group and data-slot so CSS can key on the rail", () => {
    render(
      <SidebarProvider defaultOpen={false} collapsible="icon">
        <Sidebar data-testid="sidebar" />
      </SidebarProvider>,
    );
    const sidebar = screen.getByTestId("sidebar");
    expect([...sidebar.classList]).toContain("group/sidebar");
    expect(sidebar.getAttribute("data-slot")).toBe("sidebar");
    expect(sidebar.getAttribute("data-state")).toBe("collapsed");
  });
});

describe("SidebarProvider controlled open", () => {
  test("open={false} locks the desktop rail: the trigger only reports the request", () => {
    const onOpenChange = mock((_open: boolean) => undefined);
    render(
      <SidebarProvider
        open={false}
        onOpenChange={onOpenChange}
        collapsible="icon"
      >
        <SidebarTrigger />
        <Sidebar data-testid="sidebar" />
      </SidebarProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle sidebar" }));

    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(screen.getByTestId("sidebar").getAttribute("data-state")).toBe(
      "collapsed",
    );
    // happy-dom can briefly keep the cleared cookie as an empty value, so
    // assert on a written state rather than on the name.
    expect(document.cookie).not.toMatch(
      new RegExp(`${SIDEBAR_COOKIE_NAME}=(true|false)`),
    );
  });

  test("a parent that owns the state drives every change", () => {
    function Controlled() {
      const [open, setOpen] = useState(true);
      return (
        <>
          <button type="button" onClick={() => setOpen(false)}>
            Collapse from outside
          </button>
          <SidebarProvider open={open} onOpenChange={setOpen}>
            <SidebarTrigger />
            <Sidebar data-testid="sidebar" />
          </SidebarProvider>
        </>
      );
    }
    render(<Controlled />);

    fireEvent.click(
      screen.getByRole("button", { name: "Collapse from outside" }),
    );
    expect(screen.getByTestId("sidebar").getAttribute("data-state")).toBe(
      "collapsed",
    );
    fireEvent.click(screen.getByRole("button", { name: "Toggle sidebar" }));
    expect(screen.getByTestId("sidebar").getAttribute("data-state")).toBe(
      "expanded",
    );
  });

  test("uncontrolled, onOpenChange is notified and the cookie is still written", () => {
    const onOpenChange = mock((_open: boolean) => undefined);
    render(
      <SidebarProvider onOpenChange={onOpenChange}>
        <SidebarTrigger />
        <Sidebar data-testid="sidebar" />
      </SidebarProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle sidebar" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(document.cookie).toInclude(`${SIDEBAR_COOKIE_NAME}=false`);
  });

  function captureSidebar(): { current: ReturnType<typeof useSidebar> | null } {
    return { current: null };
  }

  function Capture({
    into,
  }: {
    into: { current: ReturnType<typeof useSidebar> | null };
  }) {
    into.current = useSidebar();
    return null;
  }

  test("two toggles in one event cancel out, like a functional update", () => {
    const onOpenChange = mock((_open: boolean) => undefined);
    const sidebar = captureSidebar();
    render(
      <SidebarProvider onOpenChange={onOpenChange}>
        <Capture into={sidebar} />
        <Sidebar data-testid="sidebar" />
      </SidebarProvider>,
    );

    act(() => {
      sidebar.current?.toggle();
      sidebar.current?.toggle();
    });

    expect(screen.getByTestId("sidebar").getAttribute("data-state")).toBe(
      "expanded",
    );
    expect(onOpenChange.mock.calls).toEqual([[false], [true]]);
  });

  test("onOpenChange never fires for a change that changes nothing", () => {
    const onOpenChange = mock((_open: boolean) => undefined);
    const sidebar = captureSidebar();
    render(
      <SidebarProvider open onOpenChange={onOpenChange}>
        <Capture into={sidebar} />
      </SidebarProvider>,
    );

    act(() => sidebar.current?.setOpen(true));

    expect(onOpenChange).not.toHaveBeenCalled();
  });

  test("switching between controlled and uncontrolled warns in development", () => {
    const warn = mock((_message: string) => undefined);
    const originalWarn = console.warn;
    console.warn = warn;
    try {
      const { rerender } = render(<SidebarProvider />);
      rerender(<SidebarProvider open={false} />);
    } finally {
      console.warn = originalWarn;
    }
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0]?.[0]).toInclude("controlled and uncontrolled");
  });

  test("a locked desktop rail still opens the mobile Sheet", () => {
    stubMatchMedia(true);
    render(
      <SidebarProvider open={false} collapsible="icon">
        <SidebarTrigger />
        <Sidebar>
          <SidebarContent>mobile content</SidebarContent>
        </Sidebar>
      </SidebarProvider>,
    );

    fireEvent.click(screen.getByRole("button", { name: "Toggle sidebar" }));

    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("SidebarInset under variant inset", () => {
  const RAISED_CLASSES = [
    "my-(--sidebar-inset-gap)",
    "me-(--sidebar-inset-gap)",
    "rounded-(--sidebar-inset-radius)",
    "shadow-(--sidebar-inset-shadow)",
    "ring-(length:--sidebar-inset-ring-width)",
    "ring-(--sidebar-inset-ring-color)",
    "ms-(--sidebar-inset-start-gap)",
    "border-(length:--sidebar-inset-border-width)",
    "border-(--sidebar-inset-border-color)",
    "overflow-auto",
    "min-h-0",
    "min-w-0",
  ];
  const DETACHED_CLASS = "ms-(--sidebar-inset-gap)";
  const DEFAULT_INSET_CLASSES =
    "relative flex w-full flex-1 flex-col bg-background";

  function renderInset(props: {
    variant?: SidebarVariant;
    defaultOpen?: boolean;
    collapsible?: SidebarCollapsible;
  }) {
    render(
      <SidebarProvider data-testid="provider" {...props}>
        <Sidebar />
        <SidebarInset data-testid="inset">content</SidebarInset>
      </SidebarProvider>,
    );
    return screen.getByTestId("inset");
  }

  test("raises the main area on desktop from the inset tokens", () => {
    const inset = renderInset({ variant: "inset" });
    const classes = [...inset.classList];
    for (const raised of RAISED_CLASSES) {
      expect(classes).toContain(raised);
    }
    expect(classes).not.toContain(DETACHED_CLASS);
    expect(inset.getAttribute("data-variant")).toBe("inset");
    expect([...screen.getByTestId("provider").classList]).toContain(
      "bg-sidebar",
    );
  });

  test("the default variant renders exactly as before", () => {
    const inset = renderInset({});
    expect(inset.className).toBe(DEFAULT_INSET_CLASSES);
    expect([...screen.getByTestId("provider").classList]).not.toContain(
      "bg-sidebar",
    );
  });

  test("stays full-bleed on mobile", () => {
    stubMatchMedia(true);
    expect(renderInset({ variant: "inset" }).className).toBe(
      DEFAULT_INSET_CLASSES,
    );
  });

  test("raiseOnMobile keeps the raised panel on mobile", () => {
    stubMatchMedia(true);
    render(
      <SidebarProvider variant="inset">
        <SidebarInset data-testid="inset" raiseOnMobile />
      </SidebarProvider>,
    );
    const classes = [...screen.getByTestId("inset").classList];
    for (const raised of RAISED_CLASSES) {
      expect(classes).toContain(raised);
    }
  });

  test("gains the leading gap once an offcanvas sidebar collapses to nothing", () => {
    const inset = renderInset({ variant: "inset", defaultOpen: false });
    expect([...inset.classList]).toContain(DETACHED_CLASS);
    expect([...inset.classList]).not.toContain(
      "ms-(--sidebar-inset-start-gap)",
    );
  });

  test("an icon rail still sits flush against the panel", () => {
    const inset = renderInset({
      variant: "inset",
      defaultOpen: false,
      collapsible: "icon",
    });
    expect([...inset.classList]).not.toContain(DETACHED_CLASS);
  });

  test("className still wins over the raised defaults", () => {
    render(
      <SidebarProvider variant="inset">
        <SidebarInset data-testid="inset" className="overflow-hidden" />
      </SidebarProvider>,
    );
    const classes = [...screen.getByTestId("inset").classList];
    expect(classes).toContain("overflow-hidden");
    expect(classes).not.toContain("overflow-auto");
  });
});
