import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Server } from "lucide-react";
import { DetailRow } from "../src/detail-row";

afterEach(cleanup);

describe("DetailRow", () => {
  test("renders the label and its children", () => {
    render(
      <DetailRow icon={Server} label="Host">
        db-primary.internal
      </DetailRow>,
    );
    expect(screen.getByText("Host")).toBeTruthy();
    expect(screen.getByText("db-primary.internal")).toBeTruthy();
  });

  test("with an icon keeps the icon column", () => {
    const { container } = render(
      <DetailRow icon={Server} label="Host">
        db
      </DetailRow>,
    );
    const row = container.firstElementChild;
    expect(row?.className).toContain("grid-cols-[2rem_1fr]");
    expect(row?.querySelector("svg")).toBeTruthy();
  });

  test("without an icon drops the icon column instead of leaving a gap", () => {
    const { container } = render(<DetailRow label="Host">db</DetailRow>);
    const row = container.firstElementChild;
    expect(row?.className).not.toContain("grid-cols-[2rem_1fr]");
    expect(row?.querySelector("svg")).toBeNull();
    expect(screen.getByText("Host")).toBeTruthy();
  });
});
