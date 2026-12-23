import { afterEach, describe, expect, test } from "bun:test";
import { Input } from "@anbase/components";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { renderToString } from "react-dom/server";
import { z } from "zod";
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
  FormProvider,
} from "../src/index";
import { useZodForm } from "../src/use-zod-form";

const schema = z.object({
  email: z.email("Invalid email"),
});

function EmailForm({
  fallbackMessage,
  withDescription = true,
  declareDescription,
}: {
  fallbackMessage?: string;
  withDescription?: boolean;
  declareDescription?: boolean;
}) {
  const form = useZodForm(schema, { defaultValues: { email: "" } });

  return (
    <FormProvider {...form}>
      <form onSubmit={form.handleSubmit(() => {})}>
        <FormField
          control={form.control}
          name="email"
          render={({ field }) => (
            <FormItem hasDescription={declareDescription}>
              <FormLabel>Email</FormLabel>
              <FormControl>
                <Input {...field} />
              </FormControl>
              {withDescription ? (
                <FormDescription>
                  We will never share your email.
                </FormDescription>
              ) : null}
              <FormMessage>{fallbackMessage}</FormMessage>
            </FormItem>
          )}
        />
        <button type="submit">Submit</button>
      </form>
    </FormProvider>
  );
}

afterEach(cleanup);

describe("Form compound API", () => {
  test("FormLabel/FormControl/FormDescription share one id chain from FormItem's useId", () => {
    render(<EmailForm />);
    const input = screen.getByRole("textbox");
    const label = screen.getByText("Email");
    const description = screen.getByText("We will never share your email.");

    expect(label.getAttribute("for")).toBe(input.id);
    expect(input.id).toBe(
      description.id.replace("-form-item-description", "-form-item"),
    );
    expect(input.getAttribute("aria-describedby")).toBe(description.id);
    expect(input.getAttribute("aria-invalid")).toBe("false");
  });

  test("FormMessage renders its static children while the field is valid", () => {
    render(<EmailForm fallbackMessage="Optional helper text" />);
    expect(screen.getByText("Optional helper text")).toBeTruthy();
  });

  test("FormMessage renders nothing when the field is valid and has no children", () => {
    render(<EmailForm />);
    expect(screen.queryByText(/invalid email/i)).toBeNull();
  });

  test("FormMessage renders the schema's error text after failed validation, and aria-invalid/aria-describedby update", async () => {
    render(<EmailForm fallbackMessage="Optional helper text" />);
    const input = screen.getByRole("textbox");

    fireEvent.change(input, { target: { value: "not-an-email" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));

    const message = await waitFor(() => screen.getByText("Invalid email"));
    const description = screen.getByText("We will never share your email.");

    expect(screen.queryByText("Optional helper text")).toBeNull();
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(input.getAttribute("aria-describedby")).toBe(
      `${description.id} ${message.id}`,
    );
  });
});

describe("FormControl aria-describedby", () => {
  test("points at nothing when no FormDescription renders", () => {
    render(<EmailForm withDescription={false} />);
    const input = screen.getByRole("textbox");
    expect(input.hasAttribute("aria-describedby")).toBe(false);
  });

  test("points at only the message id on error when no FormDescription renders", async () => {
    render(<EmailForm withDescription={false} />);
    const input = screen.getByRole("textbox");

    fireEvent.change(input, { target: { value: "not-an-email" } });
    fireEvent.click(screen.getByRole("button", { name: "Submit" }));

    const message = await waitFor(() => screen.getByText("Invalid email"));
    expect(input.getAttribute("aria-describedby")).toBe(message.id);
  });

  test("drops the description id when the FormDescription unmounts", () => {
    const { rerender } = render(<EmailForm />);
    const input = screen.getByRole("textbox");
    expect(input.getAttribute("aria-describedby")).toMatch(
      /-form-item-description$/,
    );

    rerender(<EmailForm withDescription={false} />);
    expect(input.hasAttribute("aria-describedby")).toBe(false);
  });

  test("server render references the description when FormItem declares it", () => {
    const html = renderToString(<EmailForm declareDescription />);
    const describedBy = html.match(/aria-describedby="([^"]+)"/)?.[1];
    expect(describedBy).toMatch(/-form-item-description$/);
    expect(html).toContain(`id="${describedBy}"`);
  });

  test("server render of an undeclared FormDescription defers the reference to hydration", () => {
    const html = renderToString(<EmailForm />);
    expect(html).not.toContain("aria-describedby");
  });
});
