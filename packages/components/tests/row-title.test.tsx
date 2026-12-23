import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { RowTitle } from "../src/row-title";

afterEach(cleanup);

describe("RowTitle", () => {
  test("renders a truncating flex-fill title", () => {
    render(<RowTitle>Deploy workflow</RowTitle>);
    const classes = [...screen.getByText("Deploy workflow").classList];
    for (const c of ["min-w-0", "flex-1", "truncate", "font-medium"]) {
      expect(classes).toContain(c);
    }
  });

  test("passes a title attribute through for the full text", () => {
    render(<RowTitle title="Deploy workflow">Deploy workflow</RowTitle>);
    expect(screen.getByText("Deploy workflow").getAttribute("title")).toBe(
      "Deploy workflow",
    );
  });
});
