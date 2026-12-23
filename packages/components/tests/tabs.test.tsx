import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { TAB_LOOKS, TABS_PILL_ACTIVE_CLASSES } from "../src/lib/tabs-classes";
import { SECTION_TABS_VARIANTS } from "../src/section-tabs";
import {
  TABS_VARIANTS,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "../src/tabs";

afterEach(cleanup);

describe("Tabs", () => {
  test("defaultValue activates the matching trigger and panel", () => {
    render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">First</TabsTrigger>
          <TabsTrigger value="b">Second</TabsTrigger>
        </TabsList>
        <TabsContent value="a">First panel</TabsContent>
        <TabsContent value="b">Second panel</TabsContent>
      </Tabs>,
    );
    const first = screen.getByRole("tab", { name: "First" });
    expect(first.getAttribute("data-state")).toBe("active");
    expect(screen.getByText("First panel")).toBeTruthy();
    expect(screen.queryByText("Second panel")).toBeNull();
  });

  test("default variant keeps the pill list and trigger classes", () => {
    render(
      <Tabs defaultValue="a">
        <TabsList data-testid="list">
          <TabsTrigger value="a">First</TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const list = screen.getByTestId("list").className;
    expect(list).toInclude("rounded-lg");
    expect(list).toInclude("bg-(--tabs-list-bg)");
    expect(list).toInclude("h-(--tabs-list-height)");
    expect(list).toInclude("p-(--tabs-list-padding)");
    const trigger = screen.getByRole("tab", { name: "First" }).className;
    expect(trigger).toInclude("rounded-md");
    expect(trigger).toInclude("px-(--tabs-trigger-padding-x)");
    expect(trigger).toInclude("py-(--tabs-trigger-padding-y)");
    expect(trigger).toInclude("data-[state=active]:bg-(--tabs-active-bg)");
    expect(trigger).toInclude(
      "data-[state=active]:shadow-(--tabs-active-shadow)",
    );
    expect(trigger).not.toInclude("border-b-2");
  });

  test("line variant set on TabsList reaches every trigger", () => {
    render(
      <Tabs defaultValue="a">
        <TabsList variant="line" data-testid="list">
          <TabsTrigger value="a">First</TabsTrigger>
          <TabsTrigger value="b">Second</TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const list = screen.getByTestId("list").className;
    expect(list).toInclude("bg-transparent");
    expect(list).toInclude("border-b-(length:--border-width)");
    expect(list).not.toInclude("bg-muted");
    for (const name of ["First", "Second"]) {
      const trigger = screen.getByRole("tab", { name }).className;
      expect(trigger).toInclude("border-b-2");
      expect(trigger).toInclude("data-[state=active]:border-foreground");
      expect(trigger).not.toInclude("data-[state=active]:shadow-sm");
    }
  });

  test("a trigger's own variant overrides the list's", () => {
    render(
      <Tabs defaultValue="a">
        <TabsList variant="line">
          <TabsTrigger value="a" variant="default">
            First
          </TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const trigger = screen.getByRole("tab", { name: "First" }).className;
    expect(trigger).toInclude("rounded-md");
    expect(trigger).not.toInclude("border-b-2");
  });

  test("rounded set on TabsList reaches the list and every trigger", () => {
    render(
      <Tabs defaultValue="a">
        <TabsList rounded="full" data-testid="list">
          <TabsTrigger value="a">First</TabsTrigger>
          <TabsTrigger value="b">Second</TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const list = screen.getByTestId("list").className;
    expect(list).toInclude("rounded-full");
    expect(list).not.toInclude("rounded-lg");
    for (const name of ["First", "Second"]) {
      const trigger = screen.getByRole("tab", { name }).className;
      expect(trigger).toInclude("rounded-full");
      expect(trigger).not.toInclude("rounded-md");
    }
  });

  test("a trigger's own rounded overrides the list's", () => {
    render(
      <Tabs defaultValue="a">
        <TabsList rounded="full">
          <TabsTrigger value="a" rounded="none">
            First
          </TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const trigger = screen.getByRole("tab", { name: "First" }).className;
    expect(trigger).toInclude("rounded-none");
    expect(trigger).not.toInclude("rounded-full");
  });

  test("triggers space and size a bare icon off the tabs tokens", () => {
    render(
      <Tabs defaultValue="a">
        <TabsList>
          <TabsTrigger value="a">
            <svg aria-hidden="true" />
            First
          </TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const trigger = screen.getByRole("tab", { name: "First" }).className;
    expect(trigger).toInclude("gap-[var(--tabs-gap,var(--control-gap))]");
    expect(trigger).toInclude(
      "[&_svg:not([class*='size-'])]:size-[var(--tabs-icon-size,var(--control-icon-sm))]",
    );
  });

  test("the Radix active pill is the SectionTabs active pill under data-[state=active]", () => {
    const prefixed = TABS_PILL_ACTIVE_CLASSES.current
      .split(" ")
      .map((utility) => `data-[state=active]:${utility}`)
      .join(" ");
    expect<string>(TABS_PILL_ACTIVE_CLASSES.state).toBe(prefixed);
  });
});

describe("Tabs variant vocabulary", () => {
  function renderClasses(variant?: (typeof TABS_VARIANTS)[number]) {
    render(
      <Tabs defaultValue="a">
        <TabsList variant={variant} data-testid="list">
          <TabsTrigger value="a">First</TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const classes = {
      list: screen.getByTestId("list").className,
      trigger: screen.getByRole("tab", { name: "First" }).className,
    };
    cleanup();
    return classes;
  }

  test("pill and the deprecated default render exactly what the unset default renders", () => {
    const unset = renderClasses();
    expect(renderClasses("pill")).toEqual(unset);
    expect(renderClasses("default")).toEqual(unset);
    expect(unset.list).toInclude("bg-(--tabs-list-bg)");
  });

  test("line reads its gap and trigger padding from fallback tokens", () => {
    const line = renderClasses("line");
    expect(line.list.split(" ")).toContain(
      "gap-[var(--tabs-line-gap,calc(var(--spacing)*2))]",
    );
    expect(line.list.split(" ")).not.toContain("gap-2");
    const trigger = line.trigger.split(" ");
    expect(trigger).toContain(
      "px-[var(--tabs-line-padding-x,calc(var(--spacing)*3))]",
    );
    expect(trigger).toContain(
      "py-[var(--tabs-line-padding-y,calc(var(--spacing)*2))]",
    );
    expect(trigger).not.toContain("px-3");
    expect(trigger).not.toContain("py-2");
  });

  test("line stays distinct from pill", () => {
    expect(renderClasses("line")).not.toEqual(renderClasses("pill"));
  });

  test("a trigger's pill overrides a line list, same as default did", () => {
    render(
      <Tabs defaultValue="a">
        <TabsList variant="line">
          <TabsTrigger value="a" variant="pill">
            First
          </TabsTrigger>
        </TabsList>
      </Tabs>,
    );
    const trigger = screen.getByRole("tab", { name: "First" }).className;
    expect(trigger).toInclude("rounded-md");
    expect(trigger).not.toInclude("border-b-2");
  });

  test("the variant sets are additive and share SectionTabs' looks", () => {
    expect<readonly string[]>(TABS_VARIANTS).toEqual([
      "default",
      "line",
      "pill",
    ]);
    expect(SECTION_TABS_VARIANTS).toBe(TAB_LOOKS);
    expect<readonly string[]>(TAB_LOOKS).toEqual(["line", "pill"]);
  });
});
