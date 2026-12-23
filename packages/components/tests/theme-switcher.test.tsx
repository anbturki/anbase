import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ThemeProvider } from "../src/theme/next-themes-adapter";
import { ThemeSwitcher } from "../src/theme-switcher";

afterEach(cleanup);

describe("ThemeSwitcher", () => {
  test("marks the active mode and switches the document class on click", async () => {
    render(
      <ThemeProvider defaultTheme="light" enableSystem={false}>
        <ThemeSwitcher />
      </ThemeProvider>,
    );

    const light = await screen.findByRole("radio", { name: "Light" });
    expect(light.getAttribute("data-state")).toBe("on");

    fireEvent.click(screen.getByRole("radio", { name: "Dark" }));

    const dark = await screen.findByRole("radio", { name: "Dark" });
    expect(dark.getAttribute("data-state")).toBe("on");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});
