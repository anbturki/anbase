import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { type StatTile, StatTileGrid } from "../src/stat-tile-grid";

afterEach(cleanup);

const TILES: StatTile[] = [
  {
    key: "ok",
    label: "Succeeded",
    value: 42,
    sub: "+4 today",
    tone: "var(--success)",
    trend: "up",
  },
  {
    key: "fail",
    label: "Failed",
    value: "3",
    sub: "-1 today",
    tone: "var(--destructive)",
    trend: "down",
    active: true,
  },
  { key: "total", label: "Total", value: 45 },
];

describe("StatTileGrid", () => {
  test("renders label, value, and sub for each tile", () => {
    render(<StatTileGrid tiles={TILES} />);
    expect(screen.getByText("Succeeded")).toBeTruthy();
    expect(screen.getByText("42")).toBeTruthy();
    expect(screen.getByText("+4 today")).toBeTruthy();
    expect(screen.getByText("Total")).toBeTruthy();
  });

  test("defaults to four columns through a custom property", () => {
    const { container } = render(<StatTileGrid tiles={TILES} />);
    const grid = container.firstElementChild;
    expect([...(grid?.classList ?? [])]).toContain(
      "md:grid-cols-(--stat-cols)",
    );
    expect(grid?.getAttribute("style")).toContain(
      "--stat-cols: repeat(4, minmax(0, 1fr))",
    );
  });

  test("columns overrides the column count", () => {
    const { container } = render(<StatTileGrid tiles={TILES} columns={6} />);
    expect(container.firstElementChild?.getAttribute("style")).toContain(
      "repeat(6, minmax(0, 1fr))",
    );
  });

  test("tiles are static and non-interactive without onSelect", () => {
    render(<StatTileGrid tiles={TILES} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  test("renders a status dot in the tile's tone, none without a tone", () => {
    const { container } = render(<StatTileGrid tiles={TILES} />);
    const dots = container.querySelectorAll("span[aria-hidden='true'][style]");
    expect(dots).toHaveLength(2);
    expect(dots[0]?.getAttribute("style")).toContain("var(--success)");
  });

  test("colors the sub line from success/destructive tokens by trend", () => {
    render(<StatTileGrid tiles={TILES} />);
    const up = screen.getByText("+4 today").parentElement;
    const down = screen.getByText("-1 today").parentElement;
    expect([...(up?.classList ?? [])]).toContain("text-success");
    expect([...(down?.classList ?? [])]).toContain("text-destructive");
    expect(screen.getByText("Trending up")).toBeTruthy();
    expect(screen.getByText("Trending down")).toBeTruthy();
  });

  test("onSelect turns tiles into pressed-state buttons", () => {
    const onSelect = mock((_key: string) => {});
    render(<StatTileGrid tiles={TILES} onSelect={onSelect} />);
    const buttons = screen.getAllByRole("button");
    expect(buttons).toHaveLength(3);
    expect(buttons[0]?.getAttribute("aria-pressed")).toBe("false");
    expect(buttons[1]?.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(buttons[0] as HTMLElement);
    expect(onSelect).toHaveBeenCalledWith("ok");
  });

  test("the active tile gets an inset ring in its tone", () => {
    render(<StatTileGrid tiles={TILES} onSelect={() => {}} />);
    const [ok, fail] = screen.getAllByRole("button");
    expect([...(fail?.classList ?? [])]).toContain("ring-inset");
    expect([...(fail?.classList ?? [])]).toContain("ring-(--stat-tone)");
    expect(fail?.getAttribute("style")).toContain(
      "--stat-tone: var(--destructive)",
    );
    expect([...(ok?.classList ?? [])]).not.toContain("ring-inset");
  });
});
