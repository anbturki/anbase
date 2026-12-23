import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, render, screen } from "@testing-library/react";
import { type ThemePort, ThemePortContext } from "../src/theme/theme-port";
import { Toaster, toast } from "../src/toast";

afterEach(() => {
  toast.dismiss();
  cleanup();
});

const DARK_PORT: ThemePort = {
  theme: "dark",
  setTheme: () => {},
  resolvedTheme: "dark",
  systemTheme: "light",
};

describe("Toaster", () => {
  test("renders a toast without a ThemeProvider, following the system theme", async () => {
    render(<Toaster />);
    act(() => {
      toast("Saved");
    });
    const message = await screen.findByText("Saved");
    const list = message.closest("[data-sonner-toaster]");
    expect(list?.getAttribute("data-sonner-theme")).not.toBe("dark");
  });

  test("takes its theme from the theme port", async () => {
    render(
      <ThemePortContext.Provider value={DARK_PORT}>
        <Toaster />
      </ThemePortContext.Provider>,
    );
    act(() => {
      toast("Deleted");
    });
    const message = await screen.findByText("Deleted");
    expect(
      message
        .closest("[data-sonner-toaster]")
        ?.getAttribute("data-sonner-theme"),
    ).toBe("dark");
  });
});
