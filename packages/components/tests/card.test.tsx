import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../src/card";

afterEach(cleanup);

describe("Card", () => {
  test("defaults rounded to lg", () => {
    render(<Card data-testid="card">content</Card>);
    expect(screen.getByTestId("card").className).toInclude("rounded-lg");
  });

  test("rounded=2xl renders the exact expected class", () => {
    render(
      <Card rounded="2xl" data-testid="card">
        content
      </Card>,
    );
    expect(screen.getByTestId("card").className).toInclude("rounded-2xl");
  });

  test("renders every compound part", () => {
    render(
      <Card>
        <CardHeader>
          <CardTitle>Title</CardTitle>
          <CardDescription>Description</CardDescription>
        </CardHeader>
        <CardContent>Body</CardContent>
        <CardFooter>Footer</CardFooter>
      </Card>,
    );
    expect(screen.getByText("Title")).toBeTruthy();
    expect(screen.getByText("Description")).toBeTruthy();
    expect(screen.getByText("Body")).toBeTruthy();
    expect(screen.getByText("Footer")).toBeTruthy();
  });

  test("default size and variant keep today's classes", () => {
    render(
      <Card data-testid="card">
        <CardHeader data-testid="header">
          <CardTitle>Title</CardTitle>
        </CardHeader>
        <CardContent data-testid="content">Body</CardContent>
        <CardFooter data-testid="footer">Footer</CardFooter>
      </Card>,
    );
    const card = screen.getByTestId("card").className;
    expect(card).toInclude("bg-card");
    expect(card).toInclude("shadow-sm");
    const header = screen.getByTestId("header").className;
    expect(header).toInclude("flex flex-col");
    expect(header).toInclude("gap-(--card-header-gap)");
    expect(header).toInclude("p-(--card-padding)");
    expect(screen.getByTestId("content").className).toInclude(
      "p-(--card-padding) pt-0",
    );
    expect(screen.getByTestId("footer").className).toInclude(
      "p-(--card-padding) pt-0",
    );
    const title = screen.getByText("Title").className;
    expect(title).toInclude("text-lg");
    expect(title).toInclude("font-semibold");
  });

  test("size=sm tightens header, content, and footer padding", () => {
    render(
      <Card size="sm">
        <CardHeader data-testid="header">
          <CardTitle>Title</CardTitle>
        </CardHeader>
        <CardContent data-testid="content">Body</CardContent>
        <CardFooter data-testid="footer">Footer</CardFooter>
      </Card>,
    );
    const header = screen.getByTestId("header").className;
    expect(header).toInclude("gap-[calc(var(--card-header-gap)*2/3)]");
    expect(header).toInclude("p-[calc(var(--card-padding)*2/3)]");
    expect(header).not.toInclude("p-(--card-padding)");
    for (const id of ["content", "footer"]) {
      const className = screen.getByTestId(id).className;
      expect(className).toInclude("p-[calc(var(--card-padding)*2/3)]");
      expect(className).toInclude("pt-0");
    }
  });

  test("variant=muted swaps the surface and drops the shadow", () => {
    render(
      <Card variant="muted" data-testid="card">
        content
      </Card>,
    );
    const card = screen.getByTestId("card").className;
    expect(card).toInclude("bg-muted/30");
    expect(card).toInclude("shadow-none");
    expect(card).not.toInclude("bg-card");
    expect(card).not.toInclude("shadow-sm");
  });

  test("CardTitle size=sm renders the compact title", () => {
    render(<CardTitle size="sm">Title</CardTitle>);
    const title = screen.getByText("Title").className;
    expect(title).toInclude("text-sm");
    expect(title).toInclude("font-semibold");
    expect(title).not.toInclude("text-lg");
  });

  test("CardAction sits in the header's second grid column", () => {
    render(
      <Card>
        <CardHeader data-testid="header">
          <CardTitle>Title</CardTitle>
          <CardDescription>Description</CardDescription>
          <CardAction>
            <button type="button">Edit</button>
          </CardAction>
        </CardHeader>
      </Card>,
    );
    const action = screen.getByRole("button", { name: "Edit" }).parentElement;
    expect(action?.getAttribute("data-slot")).toBe("card-action");
    expect(action?.className).toInclude("col-start-2");
    expect(action?.className).toInclude("justify-self-end");
    expect(screen.getByTestId("header").className).toInclude(
      "has-data-[slot=card-action]:grid-cols-[1fr_auto]",
    );
  });
});
