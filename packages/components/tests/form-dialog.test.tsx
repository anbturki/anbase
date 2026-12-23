import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { FormDialog } from "../src/form-dialog";

afterEach(cleanup);

describe("FormDialog", () => {
  test("renders title, description, and children when open", () => {
    render(
      <FormDialog
        open
        onOpenChange={() => {}}
        title="Add member"
        description="Invite someone to this team."
        formId="add-member"
      >
        <p>form fields go here</p>
      </FormDialog>,
    );
    expect(screen.getByText("Add member")).toBeTruthy();
    expect(screen.getByText("Invite someone to this team.")).toBeTruthy();
    expect(screen.getByText("form fields go here")).toBeTruthy();
  });

  test("the scroll body bleeds through --dialog-padding, the content's own padding", () => {
    render(
      <FormDialog
        open
        onOpenChange={() => {}}
        title="Add member"
        formId="add-member"
      >
        <p>fields</p>
      </FormDialog>,
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog.className.split(" ")).toContain("p-(--dialog-padding)");
    expect(dialog.className.split(" ")).toContain(
      "max-h-[var(--form-dialog-max-height,90vh)]",
    );
    expect(dialog.className.split(" ")).not.toContain("max-h-[90vh]");
    const body = screen.getByText("fields").parentElement;
    const classes = body?.className.split(" ") ?? [];
    expect(classes).toContain("-mx-(--dialog-padding)");
    expect(classes).toContain("px-(--dialog-padding)");
    expect(classes).not.toContain("-mx-6");
    expect(classes).not.toContain("px-6");
  });

  test("submit button targets the given formId, not a wrapping form", () => {
    render(
      <FormDialog
        open
        onOpenChange={() => {}}
        title="Add member"
        formId="add-member"
      >
        <p>fields</p>
      </FormDialog>,
    );
    const submit = screen.getByRole("button", { name: "Save" });
    expect(submit.getAttribute("form")).toBe("add-member");
    expect(submit.getAttribute("type")).toBe("submit");
  });

  test("cancel button calls onOpenChange(false)", () => {
    const onOpenChange = mock(() => {});
    render(
      <FormDialog
        open
        onOpenChange={onOpenChange}
        title="Add member"
        formId="add-member"
      >
        <p>fields</p>
      </FormDialog>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  test("shows pendingLabel and disables both buttons while pending", () => {
    render(
      <FormDialog
        open
        onOpenChange={() => {}}
        title="Add member"
        formId="add-member"
        pending
        pendingLabel="Saving..."
      >
        <p>fields</p>
      </FormDialog>,
    );
    const submit = screen.getByRole("button", { name: "Saving..." });
    expect(submit.hasAttribute("disabled")).toBe(true);
    expect(
      screen.getByRole("button", { name: "Cancel" }).hasAttribute("disabled"),
    ).toBe(true);
  });

  test("submitDisabled disables submit without disabling cancel", () => {
    render(
      <FormDialog
        open
        onOpenChange={() => {}}
        title="Add member"
        formId="add-member"
        submitDisabled
      >
        <p>fields</p>
      </FormDialog>,
    );
    expect(
      screen.getByRole("button", { name: "Save" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "Cancel" }).hasAttribute("disabled"),
    ).toBe(false);
  });

  test("submit is enabled by default", () => {
    render(
      <FormDialog
        open
        onOpenChange={() => {}}
        title="Add member"
        formId="add-member"
      >
        <p>fields</p>
      </FormDialog>,
    );
    expect(
      screen.getByRole("button", { name: "Save" }).hasAttribute("disabled"),
    ).toBe(false);
  });

  test("hideSubmit omits the submit button and keeps cancel", () => {
    render(
      <FormDialog
        open
        onOpenChange={() => {}}
        title="Add member"
        formId="add-member"
        hideSubmit
      >
        <p>fields</p>
      </FormDialog>,
    );
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeTruthy();
  });

  test("trigger opens an uncontrolled dialog and cancel closes it", () => {
    const onOpenChange = mock(() => {});
    render(
      <FormDialog
        trigger={<button type="button">New member</button>}
        onOpenChange={onOpenChange}
        title="Add member"
        formId="add-member"
      >
        <p>fields</p>
      </FormDialog>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "New member" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(onOpenChange).toHaveBeenCalledWith(true);

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  test("trigger works without onOpenChange", () => {
    render(
      <FormDialog
        trigger={<button type="button">New member</button>}
        title="Add member"
        formId="add-member"
      >
        <p>fields</p>
      </FormDialog>,
    );
    fireEvent.click(screen.getByRole("button", { name: "New member" }));
    expect(screen.getByText("Add member")).toBeTruthy();
  });
});
