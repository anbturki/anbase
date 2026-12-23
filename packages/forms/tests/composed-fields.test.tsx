import { afterEach, describe, expect, mock, test } from "bun:test";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { z } from "zod";
import { FormInputField } from "../src/form-input-field";
import { FormProvider } from "../src/form-provider";
import { FormSelectField } from "../src/form-select-field";
import { FormTextareaField } from "../src/form-textarea-field";
import { useZodForm } from "../src/use-zod-form";

const schema = z.object({
  name: z.string().min(1, "Name is required"),
  bio: z.string(),
  role: z.string().min(1, "Pick a role"),
});

type ProfileValues = z.output<typeof schema>;

const ROLE_OPTIONS = [
  { value: "admin", label: "Admin" },
  { value: "viewer", label: "Viewer" },
] as const;

function ProfileForm({
  onSubmit = () => {},
  defaultRole = "",
  disabled,
}: {
  onSubmit?: (values: ProfileValues) => void;
  defaultRole?: string;
  disabled?: boolean;
}) {
  const form = useZodForm(schema, {
    defaultValues: { name: "", bio: "", role: defaultRole },
  });

  return (
    <FormProvider {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)}>
        <FormInputField
          control={form.control}
          name="name"
          label="Name"
          description="Shown on invoices."
          placeholder="Support triage"
          disabled={disabled}
        />
        <FormTextareaField
          control={form.control}
          name="bio"
          label="Bio"
          rows={3}
        />
        <FormSelectField
          control={form.control}
          name="role"
          label="Role"
          placeholder="Choose a role"
          options={ROLE_OPTIONS}
        />
        <button type="submit">Submit</button>
      </form>
    </FormProvider>
  );
}

afterEach(cleanup);

describe("FormInputField", () => {
  test("wires label, control and description through one id chain", () => {
    render(<ProfileForm />);
    const input = screen.getByPlaceholderText("Support triage");
    const label = screen.getByText("Name");
    const description = screen.getByText("Shown on invoices.");

    expect(label.getAttribute("for")).toBe(input.id);
    expect(input.getAttribute("aria-describedby")).toBe(description.id);
    expect(input.getAttribute("name")).toBe("name");
  });

  test("renders the schema error and marks the control invalid on failed submit", async () => {
    render(<ProfileForm />);
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));

    await waitFor(() => screen.getByText("Name is required"));
    const input = screen.getByPlaceholderText("Support triage");
    expect(input.getAttribute("aria-invalid")).toBe("true");
  });

  test("forwards the control's own props and disabled", () => {
    render(<ProfileForm disabled />);
    const input = screen.getByPlaceholderText(
      "Support triage",
    ) as HTMLInputElement;
    expect(input.disabled).toBe(true);
  });

  test("omits the description node when none is given", () => {
    render(<ProfileForm />);
    const bio = screen.getByRole("textbox", { name: "Bio" });
    expect(bio.parentElement?.querySelector("p")).toBeNull();
    expect(bio.hasAttribute("aria-describedby")).toBe(false);
  });

  test("references the description and the error message together on failed submit", async () => {
    render(<ProfileForm />);
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));

    const message = await waitFor(() => screen.getByText("Name is required"));
    const description = screen.getByText("Shown on invoices.");
    const input = screen.getByPlaceholderText("Support triage");
    expect(input.getAttribute("aria-describedby")).toBe(
      `${description.id} ${message.id}`,
    );
  });

  test("server render references the description on first paint", () => {
    const html = renderToString(<ProfileForm />);
    const describedBy = html.match(/aria-describedby="([^"]+)"/g) ?? [];
    expect(describedBy).toHaveLength(1);
    expect(describedBy[0]).toMatch(/-form-item-description"$/);
  });
});

describe("FormTextareaField", () => {
  test("renders a labelled textarea bound to the form value", async () => {
    const onSubmit = mock((_values: ProfileValues) => {});
    render(<ProfileForm onSubmit={onSubmit} defaultRole="admin" />);

    fireEvent.change(screen.getByPlaceholderText("Support triage"), {
      target: { value: "Ada" },
    });
    const bio = screen.getByRole("textbox", { name: "Bio" });
    expect(bio.tagName).toBe("TEXTAREA");
    expect(bio.getAttribute("rows")).toBe("3");
    fireEvent.change(bio, { target: { value: "Analyst" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0]?.[0]).toEqual({
      name: "Ada",
      bio: "Analyst",
      role: "admin",
    });
  });
});

describe("FormSelectField", () => {
  test("shows the placeholder while the value is empty", () => {
    render(<ProfileForm />);
    const trigger = screen.getByRole("combobox");
    expect(trigger.textContent).toInclude("Choose a role");
    expect(screen.getByText("Role").getAttribute("for")).toBe(trigger.id);
  });

  test("shows the selected option's label for the current value", () => {
    render(<ProfileForm defaultRole="viewer" />);
    expect(screen.getByRole("combobox").textContent).toInclude("Viewer");
  });

  test("renders the schema error on the trigger when nothing is chosen", async () => {
    render(<ProfileForm />);
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));

    await waitFor(() => screen.getByText("Pick a role"));
    expect(screen.getByRole("combobox").getAttribute("aria-invalid")).toBe(
      "true",
    );
  });
});

describe("composed field typing", () => {
  test("name is checked against the form's field paths", () => {
    function TypedForm() {
      const form = useZodForm(schema, {
        defaultValues: { name: "", bio: "", role: "" },
      });
      return (
        <FormProvider {...form}>
          {/* @ts-expect-error "missing" is not a field of the schema */}
          <FormInputField control={form.control} name="missing" label="X" />
        </FormProvider>
      );
    }
    expect(TypedForm).toBeDefined();
  });

  test("accepts a control whose output type differs from its input type", () => {
    const transformed = z.object({
      count: z.string().transform((value) => Number(value)),
    });
    function TransformedForm() {
      const form = useZodForm(transformed, {
        defaultValues: { count: "1" },
      });
      return (
        <FormProvider {...form}>
          <FormInputField control={form.control} name="count" label="Count" />
        </FormProvider>
      );
    }
    render(<TransformedForm />);
    expect(
      (screen.getByRole("textbox", { name: "Count" }) as HTMLInputElement)
        .value,
    ).toBe("1");
  });
});
