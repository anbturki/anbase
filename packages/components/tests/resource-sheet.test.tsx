import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ResourceSheet } from "../src/resource-sheet";

afterEach(cleanup);

describe("ResourceSheet", () => {
  test("renders title, description, and children when open", () => {
    render(
      <ResourceSheet
        open
        onOpenChange={() => {}}
        title="Add environment"
        description="Configure a new environment."
      >
        <p>form fields go here</p>
      </ResourceSheet>,
    );
    expect(screen.getByText("Add environment")).toBeTruthy();
    expect(screen.getByText("Configure a new environment.")).toBeTruthy();
    expect(screen.getByText("form fields go here")).toBeTruthy();
  });

  test("renders no header when title is omitted", () => {
    render(
      <ResourceSheet open onOpenChange={() => {}}>
        <p>own header lives in children</p>
      </ResourceSheet>,
    );
    expect(screen.queryByRole("heading")).toBeNull();
  });

  test("renders a Docs link that opens in a new tab", () => {
    render(
      <ResourceSheet
        open
        onOpenChange={() => {}}
        title="Add environment"
        docsHref="https://docs.example.com/environments"
      >
        <p>fields</p>
      </ResourceSheet>,
    );
    const link = screen.getByRole("link", { name: /docs/i });
    expect(link.getAttribute("href")).toBe(
      "https://docs.example.com/environments",
    );
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  test("omits the Docs link when docsHref is not set", () => {
    render(
      <ResourceSheet open onOpenChange={() => {}} title="Add environment">
        <p>fields</p>
      </ResourceSheet>,
    );
    expect(screen.queryByRole("link", { name: /docs/i })).toBeNull();
  });

  test("expand toggle widens the panel and flips its label", () => {
    render(
      <ResourceSheet open onOpenChange={() => {}} title="Add environment">
        <p>fields</p>
      </ResourceSheet>,
    );
    const toggle = screen.getByRole("button", { name: "Expand panel" });
    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toInclude("sm:max-w-3xl");
    expect(dialog.className).not.toInclude("sm:max-w-none");

    fireEvent.click(toggle);

    expect(screen.getByRole("button", { name: "Collapse panel" })).toBeTruthy();
    expect(dialog.className).toInclude("sm:max-w-none");
    expect(dialog.className).toInclude("inset-x-4");
  });

  test("expandable=false hides the widen toggle", () => {
    render(
      <ResourceSheet
        open
        onOpenChange={() => {}}
        title="Add environment"
        expandable={false}
      >
        <p>fields</p>
      </ResourceSheet>,
    );
    expect(screen.queryByRole("button", { name: "Expand panel" })).toBeNull();
  });

  test("size selects the matching max-width class", () => {
    render(
      <ResourceSheet
        open
        onOpenChange={() => {}}
        title="Add environment"
        size="sm"
      >
        <p>fields</p>
      </ResourceSheet>,
    );
    expect(screen.getByRole("dialog").className).toInclude("sm:max-w-sm");
  });

  test("left side anchors to the left edge instead of the right", () => {
    render(
      <ResourceSheet
        open
        onOpenChange={() => {}}
        title="Add environment"
        side="left"
      >
        <p>fields</p>
      </ResourceSheet>,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.className).toInclude("left-4");
    expect(dialog.className).not.toInclude("right-4");
  });

  test("calling onOpenChange closes the sheet", () => {
    const onOpenChange = mock(() => {});
    render(
      <ResourceSheet open onOpenChange={onOpenChange} title="Add environment">
        <p>fields</p>
      </ResourceSheet>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
