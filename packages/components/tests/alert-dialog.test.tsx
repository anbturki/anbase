import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "../src/alert-dialog";

afterEach(cleanup);

describe("AlertDialog", () => {
  test("renders a trigger and stays closed until opened", () => {
    render(
      <AlertDialog>
        <AlertDialogTrigger>Delete</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogTitle>Are you sure?</AlertDialogTitle>
          <AlertDialogDescription>
            This cannot be undone.
          </AlertDialogDescription>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction>Confirm</AlertDialogAction>
        </AlertDialogContent>
      </AlertDialog>,
    );
    expect(screen.getByRole("button", { name: "Delete" })).toBeTruthy();
    expect(screen.queryByText("Are you sure?")).toBeNull();
  });

  test("defaultOpen renders the action/cancel buttons styled as buttons", () => {
    render(
      <AlertDialog defaultOpen>
        <AlertDialogContent>
          <AlertDialogTitle>Are you sure?</AlertDialogTitle>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction>Confirm</AlertDialogAction>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const confirm = screen.getByRole("button", { name: "Confirm" });
    expect(confirm.className).toInclude("bg-primary");
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel.className).toInclude("border-(--button-outline-border)");
  });

  test("content surface uses the popover token, not background", () => {
    render(
      <AlertDialog defaultOpen>
        <AlertDialogContent>
          <AlertDialogTitle>Are you sure?</AlertDialogTitle>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.className).toInclude("bg-popover");
    expect(dialog.className).toInclude("text-popover-foreground");
    expect(dialog.className).not.toInclude("bg-background");
  });

  test("padding reads --dialog-padding, the same token as DialogContent", () => {
    render(
      <AlertDialog defaultOpen>
        <AlertDialogContent>
          <AlertDialogTitle>Are you sure?</AlertDialogTitle>
        </AlertDialogContent>
      </AlertDialog>,
    );
    const classes = screen.getByRole("alertdialog").className.split(" ");
    expect(classes).toContain("p-(--dialog-padding)");
    expect(classes).not.toContain("p-6");
  });

  test("overlay defaults to the overlay token", () => {
    const { baseElement } = render(
      <AlertDialog defaultOpen>
        <AlertDialogContent>
          <AlertDialogTitle>Are you sure?</AlertDialogTitle>
        </AlertDialogContent>
      </AlertDialog>,
    );

    const overlay = baseElement.querySelector(".fixed.inset-0") as HTMLElement;
    expect(overlay.className).toInclude("bg-overlay/80");
  });

  test("overlayClassName reaches the overlay and overrides its default background", () => {
    const { baseElement } = render(
      <AlertDialog defaultOpen>
        <AlertDialogContent overlayClassName="bg-black/90">
          <AlertDialogTitle>Are you sure?</AlertDialogTitle>
        </AlertDialogContent>
      </AlertDialog>,
    );

    const overlay = baseElement.querySelector(".fixed.inset-0") as HTMLElement;
    expect(overlay.className).toInclude("bg-black/90");
    expect(overlay.className).not.toInclude("bg-overlay/80");
  });
});

describe("AlertDialogHeader and AlertDialogFooter", () => {
  test("render with the shared header/footer layout classes", () => {
    render(
      <AlertDialogHeader data-testid="header">
        <AlertDialogFooter data-testid="footer" />
      </AlertDialogHeader>,
    );

    const header = screen.getByTestId("header");
    expect(header.className).toInclude("flex-col");
    expect(header.getAttribute("data-slot")).toBe("alert-dialog-header");

    const footer = screen.getByTestId("footer");
    expect(footer.className).toInclude("flex-col-reverse");
    expect(footer.className).toInclude("sm:flex-row");
    expect(footer.getAttribute("data-slot")).toBe("alert-dialog-footer");
  });
});
