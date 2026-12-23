import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { GoogleIcon } from "../src/icons/google";

afterEach(cleanup);

describe("GoogleIcon", () => {
  test("renders Google's four brand colors and forwards className", () => {
    const { container } = render(<GoogleIcon className="size-5" />);
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute("class")).toBe("size-5");
    expect(svg?.getAttribute("viewBox")).toBe("0 0 48 48");

    const fills = Array.from(svg?.querySelectorAll("path[fill]") ?? []).map(
      (path) => path.getAttribute("fill"),
    );
    expect(fills).toEqual(["#FBBC05", "#EA4335", "#34A853", "#4285F4"]);
  });

  test("gives each rendered instance its own clip-path id", () => {
    const { container } = render(
      <div>
        <GoogleIcon />
        <GoogleIcon />
      </div>,
    );
    const clipPaths = container.querySelectorAll("clipPath");
    expect(clipPaths).toHaveLength(2);
    expect(clipPaths[0]?.id).not.toBe(clipPaths[1]?.id);
  });
});
