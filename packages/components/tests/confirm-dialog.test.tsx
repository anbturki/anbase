import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ConfirmDialog } from "../src/confirm-dialog";

afterEach(cleanup);

describe("ConfirmDialog", () => {
  test("renders title/description when open", () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Delete project?"
        description="This cannot be undone."
        onConfirm={() => {}}
      />,
    );
    expect(screen.getByText("Delete project?")).toBeTruthy();
    expect(screen.getByText("This cannot be undone.")).toBeTruthy();
  });

  test("calls onConfirm when the confirm button is clicked", () => {
    const onConfirm = mock(() => {});
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Delete?"
        onConfirm={onConfirm}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Confirm" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  test("uses destructive button styling when variant is destructive", () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Delete?"
        variant="destructive"
        onConfirm={() => {}}
      />,
    );
    const confirm = screen.getByRole("button", { name: "Confirm" });
    expect(confirm.className).toInclude("bg-destructive");
  });

  test("shows the error alert when error is set", () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Delete?"
        error="Something went wrong"
        onConfirm={() => {}}
      />,
    );
    expect(screen.getByText("Something went wrong")).toBeTruthy();
  });

  test("shows pendingLabel and disables buttons while pending", () => {
    render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Delete?"
        pending
        pendingLabel="Deleting..."
        onConfirm={() => {}}
      />,
    );
    const confirm = screen.getByRole("button", { name: "Deleting..." });
    expect(confirm.hasAttribute("disabled")).toBe(true);
    expect(
      screen.getByRole("button", { name: "Cancel" }).hasAttribute("disabled"),
    ).toBe(true);
  });

  test("blocks dismissal (e.g. Escape) while pending", () => {
    const onOpenChange = mock(() => {});
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Delete?"
        pending
        onConfirm={() => {}}
      />,
    );
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(onOpenChange).not.toHaveBeenCalled();
  });
});
