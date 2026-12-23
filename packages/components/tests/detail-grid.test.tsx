import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { DETAIL_GRID_COLUMNS, DetailGrid } from "../src/detail-grid";
import { InfoField } from "../src/info-field";

afterEach(cleanup);

function gridOf(container: HTMLElement): string {
  return container.firstElementChild?.className ?? "";
}

describe("DetailGrid", () => {
  test("renders its InfoField children", () => {
    render(
      <DetailGrid>
        <InfoField label="Status" value="Active" />
        <InfoField label="Region" value="eu-west-1" />
      </DetailGrid>,
    );
    expect(screen.getByText("Active")).toBeTruthy();
    expect(screen.getByText("eu-west-1")).toBeTruthy();
  });

  test("defaults to two columns at the default density", () => {
    const { container } = render(<DetailGrid>x</DetailGrid>);
    const cls = gridOf(container);
    expect(cls).toContain("grid");
    expect(cls).toContain("grid-cols-2");
    expect(cls).not.toContain("md:grid-cols-4");
    expect(cls).toContain("gap-x-4 gap-y-3 px-4 py-3");
  });

  test.each([
    [3, "grid-cols-3"],
    [4, "grid-cols-4"],
  ] as const)("columns=%p uses %s", (columns, expected) => {
    const { container } = render(<DetailGrid columns={columns}>x</DetailGrid>);
    expect(gridOf(container)).toContain(expected);
  });

  test("responsive goes from two columns to four at md", () => {
    const { container } = render(
      <DetailGrid columns="responsive">x</DetailGrid>,
    );
    const cls = gridOf(container);
    expect(cls).toContain("grid-cols-2");
    expect(cls).toContain("md:grid-cols-4");
  });

  test("compact density tightens gaps and padding", () => {
    const { container } = render(<DetailGrid density="compact">x</DetailGrid>);
    const cls = gridOf(container);
    expect(cls).toContain("gap-x-3 gap-y-2 px-3 py-2");
    expect(cls).not.toContain("gap-x-4");
  });

  test("exposes every column option", () => {
    expect(DETAIL_GRID_COLUMNS).toEqual([2, 3, 4, "responsive"]);
  });
});
