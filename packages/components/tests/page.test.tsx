import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { Page } from "../src/page";

afterEach(cleanup);

describe("Page", () => {
  test("renders children", () => {
    render(<Page>content</Page>);
    expect(screen.getByText("content")).toBeTruthy();
  });

  test("renders a PageHeader when title/icon/actions are given", () => {
    render(<Page title="Members">content</Page>);
    expect(screen.getByRole("heading", { name: "Members" })).toBeTruthy();
  });

  test("omits the header entirely when none of title/icon/actions are given", () => {
    render(<Page>content</Page>);
    expect(screen.queryByRole("heading")).toBeNull();
  });
});
