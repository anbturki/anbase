import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
} from "../src/field";

afterEach(cleanup);

describe("Field", () => {
  test("renders with its orientation as a data attribute", () => {
    render(<Field orientation="horizontal">content</Field>);
    expect(screen.getByRole("group").getAttribute("data-orientation")).toBe(
      "horizontal",
    );
  });

  test("FieldSet/FieldLegend/FieldGroup compose without throwing", () => {
    render(
      <FieldSet>
        <FieldLegend>Profile</FieldLegend>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="name">Name</FieldLabel>
            <FieldDescription>Shown on invoices.</FieldDescription>
          </Field>
        </FieldGroup>
      </FieldSet>,
    );
    expect(screen.getByText("Profile")).toBeTruthy();
    expect(screen.getByText("Shown on invoices.")).toBeTruthy();
  });
});

describe("FieldGroup labelWidth", () => {
  test("sets no label-width variable or marker by default", () => {
    render(<FieldGroup data-testid="group" />);
    const group = screen.getByTestId("group");
    expect(group.hasAttribute("data-label-width")).toBe(false);
    expect(group.style.getPropertyValue("--field-label-width")).toBe("");
  });

  test("exposes the width as a CSS variable and keeps the caller's style", () => {
    render(
      <FieldGroup
        data-testid="group"
        labelWidth="8rem"
        style={{ marginTop: "4px" }}
      />,
    );
    const group = screen.getByTestId("group");
    expect(group.getAttribute("data-label-width")).toBe("8rem");
    expect(group.style.getPropertyValue("--field-label-width")).toBe("8rem");
    expect(group.style.marginTop).toBe("4px");
  });

  test("horizontal fields size a direct label from the group's variable, vertical fields do not", () => {
    render(
      <FieldGroup labelWidth="8rem">
        <Field orientation="horizontal" data-testid="horizontal">
          <FieldLabel>Trigger</FieldLabel>
        </Field>
        <Field data-testid="vertical">
          <FieldLabel>Event</FieldLabel>
        </Field>
      </FieldGroup>,
    );
    const widthClass =
      "group-data-[label-width]/field-group:[&>[data-slot=field-label]]:w-(--field-label-width)";
    expect(screen.getByTestId("horizontal").className).toInclude(widthClass);
    expect(screen.getByTestId("vertical").className).not.toInclude(widthClass);
  });
});

describe("FieldError", () => {
  test("renders explicit children over errors", () => {
    render(<FieldError errors={[{ message: "ignored" }]}>shown</FieldError>);
    expect(screen.getByRole("alert").textContent).toBe("shown");
  });

  test("collapses a single error to its own message", () => {
    render(<FieldError errors={[{ message: "Required" }]} />);
    expect(screen.getByRole("alert").textContent).toBe("Required");
  });

  test("dedupes and lists multiple distinct error messages", () => {
    render(
      <FieldError
        errors={[
          { message: "Too short" },
          { message: "Too short" },
          { message: "Must be unique" },
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem").map((li) => li.textContent);
    expect(items).toEqual(["Too short", "Must be unique"]);
  });

  test("renders nothing when there are no errors or children", () => {
    render(<FieldError data-testid="empty" />);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("FieldSeparator", () => {
  test("renders optional label content", () => {
    render(<FieldSeparator>or</FieldSeparator>);
    expect(screen.getByText("or")).toBeTruthy();
  });
});
