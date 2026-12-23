import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import {
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { ThemeProvider } from "../src/theme/next-themes-adapter";
import { useThemePort } from "../src/theme/theme-port";

// next-themes persists the chosen theme to localStorage and prefers it over
// defaultTheme, and writes its class onto <html>; both outlive a test.
function resetThemeState(): void {
  localStorage.clear();
  document.documentElement.className = "";
  document.documentElement.removeAttribute("style");
}

beforeEach(resetThemeState);

afterEach(() => {
  cleanup();
  resetThemeState();
});

function ThemeConsumer() {
  const { theme, resolvedTheme, setTheme } = useThemePort();
  return (
    <div>
      <span data-testid="theme">{theme}</span>
      <span data-testid="resolved">{resolvedTheme}</span>
      <button type="button" onClick={() => setTheme("dark")}>
        go dark
      </button>
    </div>
  );
}

describe("useThemePort", () => {
  test("throws outside a ThemeProvider", () => {
    const { result } = renderHook(() => {
      try {
        // biome-ignore lint/correctness/useHookAtTopLevel: the only hook call in this render, asserting it throws outside a provider - there is no second hook whose order could be disrupted.
        useThemePort();
        return null;
      } catch (error) {
        return error;
      }
    });
    expect(result.current).toBeInstanceOf(Error);
  });

  test("reflects next-themes state and setTheme updates the document class", async () => {
    render(
      <ThemeProvider defaultTheme="light" enableSystem={false}>
        <ThemeConsumer />
      </ThemeProvider>,
    );

    expect((await screen.findByTestId("theme")).textContent).toBe("light");
    expect(document.documentElement.classList.contains("light")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "go dark" }));

    expect((await screen.findByTestId("resolved")).textContent).toBe("dark");
    expect(screen.getByTestId("theme").textContent).toBe("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });
});
