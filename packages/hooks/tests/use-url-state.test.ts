import { beforeEach, describe, expect, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { useUrlState } from "../src/use-url-state";

type DetachedWindowApi = { setURL(url: string): void };

function setLocation(url: string): void {
  (window as unknown as { happyDOM: DetachedWindowApi }).happyDOM.setURL(url);
}

beforeEach(() => {
  setLocation("http://localhost/");
});

describe("useUrlState", () => {
  test("returns the default value when the param is absent", () => {
    const { result } = renderHook(() => useUrlState<string>("tab", "overview"));
    expect(result.current[0]).toBe("overview");
  });

  test("reads an existing param from the URL on mount", () => {
    setLocation("http://localhost/?tab=settings");
    const { result } = renderHook(() => useUrlState<string>("tab", "overview"));
    expect(result.current[0]).toBe("settings");
  });

  test("writes the param to the URL via history.replaceState", () => {
    const { result } = renderHook(() => useUrlState<string>("tab", "overview"));

    act(() => {
      result.current[1]("billing");
    });

    expect(result.current[0]).toBe("billing");
    expect(window.location.search).toBe("?tab=billing");
  });

  test("preserves other params and the hash when writing", () => {
    setLocation("http://localhost/?keep=me#section");
    const { result } = renderHook(() => useUrlState<string>("tab", "overview"));

    act(() => {
      result.current[1]("billing");
    });

    expect(window.location.search).toContain("keep=me");
    expect(window.location.search).toContain("tab=billing");
    expect(window.location.hash).toBe("#section");
  });
});
