import { afterEach, describe, expect, mock, test } from "bun:test";
import { cleanup, render, renderHook, screen } from "@testing-library/react";
import type { AuthPort } from "../src/auth-port";
import { AuthPortProvider, useAuthPort } from "../src/auth-port";

afterEach(cleanup);

const FAKE_PORT: AuthPort = {
  password: {
    signIn: mock(async (): Promise<{ error: null }> => ({ error: null })),
    signUp: mock(async (): Promise<{ error: null }> => ({ error: null })),
  },
  emailCode: {
    send: mock(async (): Promise<{ error: null }> => ({ error: null })),
    verify: mock(async (): Promise<{ error: null }> => ({ error: null })),
  },
  emailLink: {
    send: mock(async (): Promise<{ error: null }> => ({ error: null })),
  },
  social: {
    start: mock(async (): Promise<{ error: null }> => ({ error: null })),
  },
};

function PortConsumer() {
  const port = useAuthPort();
  return <div data-testid="has-port">{String(Boolean(port))}</div>;
}

describe("useAuthPort", () => {
  test("throws outside an AuthPortProvider", () => {
    const { result } = renderHook(() => {
      try {
        // biome-ignore lint/correctness/useHookAtTopLevel: the only hook call in this render, asserting it throws outside a provider.
        useAuthPort();
        return null;
      } catch (error) {
        return error;
      }
    });
    expect(result.current).toBeInstanceOf(Error);
  });

  test("returns the supplied port inside a provider", () => {
    render(
      <AuthPortProvider value={FAKE_PORT}>
        <PortConsumer />
      </AuthPortProvider>,
    );
    expect(screen.getByTestId("has-port").textContent).toBe("true");
  });
});
