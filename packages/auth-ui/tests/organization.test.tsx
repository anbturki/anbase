import { afterEach, describe, expect, test } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import {
  type ActiveOrganizationState,
  type AuthPort,
  AuthPortProvider,
  type OrganizationPort,
  useActiveOrganization,
  useOrganizationPort,
} from "../src/index";

afterEach(cleanup);

const ACTIVE: ActiveOrganizationState = {
  organization: { id: "org_1", name: "Acme", slug: "acme" },
  isPending: false,
};

const ok = async () => ({ error: null });

const ORGANIZATION: OrganizationPort = {
  useActive: () => ACTIVE,
  setActive: ok,
  acceptInvitation: ok,
  rejectInvitation: ok,
};

function wrapperFor(port: AuthPort) {
  return ({ children }: { children: ReactNode }) => (
    <AuthPortProvider value={port}>{children}</AuthPortProvider>
  );
}

describe("useActiveOrganization", () => {
  test("returns the adapter's active organization state", () => {
    const { result } = renderHook(() => useActiveOrganization(), {
      wrapper: wrapperFor({ organization: ORGANIZATION }),
    });
    expect(result.current).toEqual(ACTIVE);
  });

  test("useOrganizationPort returns the group", () => {
    const { result } = renderHook(() => useOrganizationPort(), {
      wrapper: wrapperFor({ organization: ORGANIZATION }),
    });
    expect(result.current).toBe(ORGANIZATION);
  });

  test("throws when the port has no organization group", () => {
    const { result } = renderHook(
      () => {
        try {
          // biome-ignore lint/correctness/useHookAtTopLevel: the only hook call in this render, asserting it throws without the group.
          useActiveOrganization();
          return null;
        } catch (error) {
          return error;
        }
      },
      { wrapper: wrapperFor({}) },
    );
    expect(String(result.current)).toContain("no organization group");
  });
});
