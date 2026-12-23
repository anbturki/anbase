import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { Bar, BarChart } from "recharts";
import {
  CHART_INDICATORS,
  type ChartConfig,
  ChartConfigProvider,
  ChartContainer,
  ChartLegendContent,
  ChartTooltipContent,
} from "../src/chart";

afterEach(cleanup);

const CONFIG = {
  desktop: { label: "Desktop", color: "var(--chart-1)" },
  mobile: { label: "Mobile", theme: { light: "#111", dark: "#eee" } },
} satisfies ChartConfig;

describe("ChartContainer", () => {
  test("scopes each series color to the chart as a CSS variable, per theme", () => {
    const { container } = render(
      <ChartContainer id="usage" config={CONFIG}>
        <BarChart data={[{ desktop: 1, mobile: 2 }]}>
          <Bar dataKey="desktop" />
        </BarChart>
      </ChartContainer>,
    );
    const root = container.querySelector("[data-slot=chart]");
    expect(root?.getAttribute("data-chart")).toBe("chart-usage");
    const css = container.querySelector("style")?.textContent ?? "";
    expect(css).toContain("[data-chart=chart-usage]");
    expect(css).toContain("--color-desktop: var(--chart-1);");
    expect(css).toContain("--color-mobile: #111;");
    expect(css).toContain(".dark [data-chart=chart-usage]");
    expect(css).toContain("--color-mobile: #eee;");
  });
});

type TooltipPayload = NonNullable<
  ComponentProps<typeof ChartTooltipContent>["payload"]
>;
type LegendPayload = NonNullable<
  ComponentProps<typeof ChartLegendContent>["payload"]
>;

const TOOLTIP_PAYLOAD: TooltipPayload = [
  {
    graphicalItemId: "bar-desktop",
    name: "desktop",
    dataKey: "desktop",
    value: 1860,
    color: "#f00",
    payload: { month: "January", desktop: 1860, mobile: 80 },
  },
  {
    graphicalItemId: "bar-mobile",
    name: "mobile",
    dataKey: "mobile",
    value: 80,
    color: "#0f0",
    payload: { month: "January", desktop: 1860, mobile: 80 },
  },
];

const LEGEND_PAYLOAD: LegendPayload = [
  { value: "desktop", dataKey: "desktop", color: "#f00", type: "rect" },
  { value: "mobile", dataKey: "mobile", color: "#0f0", type: "rect" },
];

function withConfig(children: ReactNode, config: ChartConfig = CONFIG) {
  return render(
    <ChartConfigProvider config={config}>{children}</ChartConfigProvider>,
  );
}

function indicators(container: HTMLElement) {
  return Array.from(
    container.querySelectorAll<HTMLElement>('[style*="--color-bg"]'),
  );
}

describe("ChartConfigProvider", () => {
  test("the content components throw outside a provider or container", () => {
    expect(() =>
      render(<ChartTooltipContent active payload={TOOLTIP_PAYLOAD} />),
    ).toThrow("ChartConfigProvider");
  });
});

describe("ChartTooltipContent", () => {
  test("renders nothing while inactive", () => {
    const { container } = withConfig(
      <ChartTooltipContent active={false} payload={TOOLTIP_PAYLOAD} />,
    );
    expect(container.innerHTML).toBe("");
  });

  test("without a label, the first series' config label heads the tooltip", () => {
    withConfig(<ChartTooltipContent active payload={TOOLTIP_PAYLOAD} />);
    const [heading, series] = screen.getAllByText("Desktop");
    expect(heading?.className).toContain("font-medium");
    expect(series?.className).toContain("text-muted-foreground");
  });

  test("labels each series from the config and shows the tooltip label", () => {
    withConfig(
      <ChartTooltipContent active payload={TOOLTIP_PAYLOAD} label="January" />,
    );
    expect(screen.getByText("January").className).toContain("font-medium");
    expect(screen.getByText("Desktop")).toBeTruthy();
    expect(screen.getByText("Mobile")).toBeTruthy();
    expect(screen.getByText((1860).toLocaleString())).toBeTruthy();
    expect(screen.getByText("80")).toBeTruthy();
  });

  test("a label that is a config key resolves to that key's label", () => {
    withConfig(
      <ChartTooltipContent
        active
        payload={TOOLTIP_PAYLOAD.slice(0, 1)}
        label="mobile"
      />,
    );
    expect(screen.getAllByText("Mobile").length).toBe(1);
    expect(screen.queryByText("mobile")).toBeNull();
  });

  test("indicator defaults to a dot colored from the payload", () => {
    const { container } = withConfig(
      <ChartTooltipContent active payload={TOOLTIP_PAYLOAD} />,
    );
    const [first, second] = indicators(container);
    expect(first?.className).toContain("h-2.5");
    expect(first?.className).toContain("w-2.5");
    expect(first?.style.getPropertyValue("--color-bg")).toBe("#f00");
    expect(second?.style.getPropertyValue("--color-bg")).toBe("#0f0");
  });

  test("each indicator variant renders its own shape", () => {
    const shapes = CHART_INDICATORS.map((indicator) => {
      const { container } = withConfig(
        <ChartTooltipContent
          active
          payload={TOOLTIP_PAYLOAD}
          indicator={indicator}
        />,
      );
      const className = indicators(container)[0]?.className ?? "";
      cleanup();
      return className;
    });
    const [line, dot, dashed] = shapes;
    expect(line).toContain("w-1");
    expect(line).not.toContain("h-2.5");
    expect(dot).toContain("h-2.5");
    expect(dashed).toContain("border-dashed");
    expect(dashed).toContain("bg-transparent");
  });

  test("a single series with a non-dot indicator nests the label beside it", () => {
    withConfig(
      <ChartTooltipContent
        active
        payload={TOOLTIP_PAYLOAD.slice(0, 1)}
        label="January"
        indicator="line"
      />,
    );
    const label = screen.getByText("January");
    const seriesName = screen.getByText("Desktop");
    expect(label.parentElement).toBe(seriesName.parentElement);
  });

  test("hideLabel drops the tooltip label and keeps the series", () => {
    withConfig(
      <ChartTooltipContent
        active
        payload={TOOLTIP_PAYLOAD}
        label="January"
        hideLabel
      />,
    );
    expect(screen.queryByText("January")).toBeNull();
    expect(screen.getByText("Desktop")).toBeTruthy();
  });

  test("hideIndicator drops the color swatches", () => {
    const { container } = withConfig(
      <ChartTooltipContent
        active
        payload={TOOLTIP_PAYLOAD}
        label="January"
        hideIndicator
      />,
    );
    expect(indicators(container).length).toBe(0);
    expect(screen.getByText("Desktop")).toBeTruthy();
  });

  test("color overrides every indicator's payload color", () => {
    const { container } = withConfig(
      <ChartTooltipContent active payload={TOOLTIP_PAYLOAD} color="#00f" />,
    );
    for (const indicator of indicators(container)) {
      expect(indicator.style.getPropertyValue("--color-bg")).toBe("#00f");
    }
  });

  test("formatter replaces each row's default rendering", () => {
    const { container } = withConfig(
      <ChartTooltipContent
        active
        payload={TOOLTIP_PAYLOAD}
        label="January"
        formatter={(value, name) => (
          <span data-testid="row">{`${name}=${value}`}</span>
        )}
      />,
    );
    const rows = screen.getAllByTestId("row").map((row) => row.textContent);
    expect(rows).toEqual(["desktop=1860", "mobile=80"]);
    expect(indicators(container).length).toBe(0);
    expect(screen.queryByText("Desktop")).toBeNull();
  });

  test("labelFormatter receives the resolved label", () => {
    withConfig(
      <ChartTooltipContent
        active
        payload={TOOLTIP_PAYLOAD}
        label="desktop"
        labelFormatter={(value) => `Series: ${value}`}
      />,
    );
    expect(screen.getByText("Series: Desktop")).toBeTruthy();
  });
});

describe("ChartLegendContent", () => {
  test("renders nothing without a payload", () => {
    const { container } = withConfig(<ChartLegendContent payload={[]} />);
    expect(container.innerHTML).toBe("");
  });

  test("labels each entry from the config with a swatch in the series color", () => {
    const { container } = withConfig(
      <ChartLegendContent payload={LEGEND_PAYLOAD} />,
    );
    expect(screen.getByText("Desktop")).toBeTruthy();
    expect(screen.getByText("Mobile")).toBeTruthy();
    const swatches = Array.from(
      container.querySelectorAll<HTMLElement>(".h-2.w-2"),
    );
    expect(swatches.map((swatch) => swatch.style.backgroundColor)).toEqual([
      "#f00",
      "#0f0",
    ]);
    expect(container.firstElementChild?.className).toContain("pt-3");
  });

  test("verticalAlign=top pads below instead of above", () => {
    const { container } = withConfig(
      <ChartLegendContent payload={LEGEND_PAYLOAD} verticalAlign="top" />,
    );
    const root = container.firstElementChild;
    expect(root?.className).toContain("pb-3");
    expect(root?.className).not.toContain("pt-3");
  });

  test("a config icon replaces the swatch unless hideIcon is set", () => {
    const config = {
      desktop: {
        label: "Desktop",
        color: "#f00",
        icon: () => <svg data-testid="icon" />,
      },
    } satisfies ChartConfig;
    const payload = LEGEND_PAYLOAD.slice(0, 1);

    const { container } = withConfig(
      <ChartLegendContent payload={payload} />,
      config,
    );
    expect(screen.getByTestId("icon")).toBeTruthy();
    expect(container.querySelector(".h-2.w-2")).toBeNull();
    cleanup();

    const hidden = withConfig(
      <ChartLegendContent payload={payload} hideIcon />,
      config,
    );
    expect(screen.queryByTestId("icon")).toBeNull();
    expect(hidden.container.querySelector(".h-2.w-2")).not.toBeNull();
  });
});
