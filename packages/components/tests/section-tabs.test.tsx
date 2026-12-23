import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { type LinkComponent, SectionTabs } from "../src/section-tabs";

afterEach(cleanup);

describe("SectionTabs", () => {
  test("renders a plain anchor per item, not a framework Link", () => {
    render(
      <SectionTabs
        nav={{
          groups: [
            { id: "main", items: [{ href: "/settings", label: "Settings" }] },
          ],
          title: "Section",
        }}
      />,
    );

    const link = screen.getByRole("link", { name: "Settings" });
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/settings");
  });

  test("disabled renders a non-interactive tab with no link", () => {
    render(
      <SectionTabs
        nav={{
          groups: [
            {
              id: "main",
              items: [{ disabled: true, href: "/settings", label: "Settings" }],
            },
          ],
          title: "Section",
        }}
      />,
    );

    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("Settings")).toBeTruthy();
  });

  test("badge renders only when given, with no built-in copy", () => {
    render(
      <SectionTabs
        nav={{
          groups: [
            {
              id: "main",
              items: [
                {
                  badge: <span>Beta</span>,
                  disabled: true,
                  href: "/settings",
                  label: "Settings",
                },
              ],
            },
          ],
          title: "Section",
        }}
      />,
    );

    expect(screen.queryByText("Soon")).toBeNull();
    expect(screen.getByText("Beta")).toBeTruthy();
  });

  test("marks the item matching activeHref as active", () => {
    render(
      <SectionTabs
        activeHref="/settings/billing"
        nav={{
          groups: [
            {
              id: "main",
              items: [
                { href: "/settings", label: "Settings" },
                { href: "/settings/billing", label: "Billing" },
              ],
            },
          ],
          title: "Section",
        }}
      />,
    );

    expect(
      screen
        .getByRole("link", { name: "Billing" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      screen
        .getByRole("link", { name: "Settings" })
        .getAttribute("aria-current"),
    ).toBeNull();
  });

  test("linkComponent renders each tab and receives its props", () => {
    const received: ComponentProps<LinkComponent>[] = [];
    const RouterLink: LinkComponent = (props) => {
      received.push(props);
      return (
        <a
          aria-current={props["aria-current"]}
          className={props.className}
          data-router-link=""
          href={props.href}
        >
          {props.children}
        </a>
      );
    };

    render(
      <SectionTabs
        activeHref="/settings/billing"
        linkComponent={RouterLink}
        nav={{
          groups: [
            {
              id: "main",
              items: [
                { href: "/settings", label: "Settings" },
                { href: "/settings/billing", label: "Billing" },
              ],
            },
          ],
          title: "Section",
        }}
      />,
    );

    const billing = screen.getByRole("link", { name: "Billing" });
    expect(billing.hasAttribute("data-router-link")).toBe(true);
    expect(billing.getAttribute("href")).toBe("/settings/billing");
    expect(billing.getAttribute("aria-current")).toBe("page");
    expect(billing.className).toContain("font-medium");

    const active = received.find((props) => props.href === "/settings/billing");
    expect(active?.["aria-current"]).toBe("page");
    expect(active?.className).toContain("font-medium");
    const inactive = received.find((props) => props.href === "/settings");
    expect(inactive?.["aria-current"]).toBeUndefined();
    expect(screen.getByRole("link", { name: "Settings" })).toBeTruthy();
  });

  const twoTabs = {
    groups: [
      {
        id: "main",
        items: [
          { href: "/settings", label: "Settings" },
          { href: "/settings/billing", label: "Billing" },
        ],
      },
    ],
    title: "Section",
  };

  test("enabled items render the icon before and the badge after the label", () => {
    render(
      <SectionTabs
        nav={{
          groups: [
            {
              id: "main",
              items: [
                {
                  badge: <span data-testid="badge">!</span>,
                  href: "/settings",
                  icon: <svg data-testid="icon" />,
                  label: "Settings",
                },
              ],
            },
          ],
          title: "Section",
        }}
      />,
    );

    const link = screen.getByRole("link");
    const children = [...link.childNodes];
    expect(children[0]).toBe(screen.getByTestId("icon"));
    expect(children[1]?.textContent).toBe("Settings");
    expect(children[2]).toBe(screen.getByTestId("badge"));
    expect(link.className).toInclude(
      "gap-[var(--tabs-gap,var(--control-gap))]",
    );
    expect(link.className).toInclude(
      "[&_svg:not([class*='size-'])]:size-[var(--tabs-icon-size,var(--control-icon-sm))]",
    );
  });

  test("line is the default: the bar, underline and no pill track", () => {
    render(<SectionTabs activeHref="/settings" nav={twoTabs} />);

    const nav = screen.getByRole("navigation");
    for (const token of [
      "h-(--section-tabs-line-height)",
      "bg-(--section-tabs-line-bg)",
      "px-(--section-tabs-line-padding-x)",
      "md:px-(--section-tabs-line-padding-x-md)",
    ]) {
      expect(nav.className.split(" ")).toContain(token);
    }
    expect(nav.className).not.toInclude("bg-(--tabs-list-bg)");
    const active = screen.getByRole("link", { name: "Settings" });
    const indicator = active.querySelector("span");
    expect(indicator?.className.split(" ")).toEqual([
      "absolute",
      "inset-x-(--section-tabs-indicator-inset)",
      "bottom-0",
      "h-(--section-tabs-indicator-height)",
      "rounded-(--section-tabs-indicator-radius)",
      "bg-(--section-tabs-indicator-color)",
    ]);
    for (const name of ["Settings", "Billing"]) {
      const classes = screen.getByRole("link", { name }).className.split(" ");
      expect(classes).toContain("px-(--section-tabs-item-padding-x)");
      expect(classes).not.toContain("px-3");
    }
    expect(active.className).not.toInclude("bg-(--tabs-active-bg)");
    expect(
      screen.getByRole("link", { name: "Billing" }).querySelector("span"),
    ).toBeNull();
  });

  test("className merges onto the nav and other props reach it", () => {
    render(
      <SectionTabs
        className="h-12 border-0"
        data-testid="tabs"
        id="section"
        nav={twoTabs}
      />,
    );

    const nav = screen.getByTestId("tabs");
    expect(nav.id).toBe("section");
    expect(nav.getAttribute("aria-label")).toBe("Section");
    expect(nav.getAttribute("data-density")).toBe("compact");
    const classes = nav.className.split(" ");
    expect(classes).toContain("h-12");
    expect(classes).not.toContain("h-(--section-tabs-line-height)");
  });

  test("pill renders the Tabs track and a raised active item, no underline", () => {
    render(<SectionTabs activeHref="/settings" nav={twoTabs} variant="pill" />);

    const nav = screen.getByRole("navigation");
    expect(nav.className).toInclude("bg-(--tabs-list-bg)");
    expect(nav.className).toInclude("p-(--tabs-list-padding)");
    expect(nav.className).toInclude("rounded-lg");
    expect(nav.className).not.toInclude("bg-(--section-tabs-line-bg)");
    const active = screen.getByRole("link", { name: "Settings" });
    expect(active.className).toInclude("bg-(--tabs-active-bg)");
    expect(active.className).toInclude("shadow-(--tabs-active-shadow)");
    expect(active.className).toInclude("rounded-md");
    expect(active.className).toInclude("px-(--tabs-trigger-padding-x)");
    expect(active.querySelector("span")).toBeNull();
    const inactive = screen.getByRole("link", { name: "Billing" });
    expect(inactive.className).not.toInclude("bg-(--tabs-active-bg)");
  });

  test("rounded reaches the pill track and every item", () => {
    render(
      <SectionTabs
        activeHref="/settings"
        nav={twoTabs}
        rounded="full"
        variant="pill"
      />,
    );

    const nav = screen.getByRole("navigation");
    expect(nav.className).toInclude("rounded-full");
    expect(nav.className).not.toInclude("rounded-lg");
    for (const name of ["Settings", "Billing"]) {
      const link = screen.getByRole("link", { name });
      expect(link.className).toInclude("rounded-full");
      expect(link.className).not.toInclude("rounded-md");
    }
  });

  test("pill tabs keep the Tabs trigger padding, not the line item token", () => {
    render(<SectionTabs nav={twoTabs} variant="pill" />);
    expect(
      screen.getByRole("link", { name: "Settings" }).className,
    ).not.toInclude("--section-tabs-item-padding-x");
  });

  test("rounded on line rounds the items but never the bar", () => {
    render(<SectionTabs nav={twoTabs} rounded="md" />);

    expect(screen.getByRole("navigation").className).not.toInclude(
      "rounded-md",
    );
    expect(screen.getByRole("link", { name: "Settings" }).className).toInclude(
      "rounded-md",
    );
  });
});
