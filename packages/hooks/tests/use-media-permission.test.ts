import { describe, expect, mock, test } from "bun:test";
import { act, renderHook, waitFor } from "@testing-library/react";
import type {
  MediaPermissionKind,
  MediaPermissionPort,
  MediaPermissionState,
} from "../src/media-permission-port";
import { useMediaPermission } from "../src/use-media-permission";

function fakePort(
  overrides: Partial<MediaPermissionPort> = {},
): MediaPermissionPort {
  return {
    read: mock(async (): Promise<MediaPermissionState> => "prompt"),
    request: mock(async (): Promise<MediaPermissionState> => "granted"),
    watch: mock(async () => () => {}),
    ...overrides,
  };
}

describe("useMediaPermission", () => {
  test("starts checking, then adopts the port's read() result", async () => {
    const port = fakePort({
      read: mock(async (): Promise<MediaPermissionState> => "granted"),
    });
    const { result } = renderHook(() =>
      useMediaPermission("microphone", { port }),
    );

    expect(result.current.state).toBe("checking");

    await waitFor(() => expect(result.current.state).toBe("granted"));
  });

  test("canRequest is true only for prompt, no-device and failed", async () => {
    for (const [state, expected] of [
      ["prompt", true],
      ["no-device", true],
      ["failed", true],
      ["granted", false],
      ["denied", false],
      ["unavailable", false],
    ] as const satisfies readonly (readonly [
      MediaPermissionState,
      boolean,
    ])[]) {
      const port = fakePort({ read: mock(async () => state) });
      const { result } = renderHook(() =>
        useMediaPermission("microphone", { port }),
      );

      await waitFor(() => expect(result.current.state).toBe(state));
      expect(result.current.canRequest).toBe(expected);
    }
  });

  test("request() calls the port and adopts the result", async () => {
    const port = fakePort({
      read: mock(async (): Promise<MediaPermissionState> => "prompt"),
      request: mock(async (): Promise<MediaPermissionState> => "granted"),
    });
    const { result } = renderHook(() =>
      useMediaPermission("microphone", { port }),
    );
    await waitFor(() => expect(result.current.state).toBe("prompt"));

    act(() => result.current.request());

    expect(result.current.isRequesting).toBe(true);
    await waitFor(() => expect(result.current.isRequesting).toBe(false));
    expect(result.current.state).toBe("granted");
    expect(port.request).toHaveBeenCalledWith("microphone");
  });

  test("adopts a state pushed by the port's watch() subscription", async () => {
    let pushChange: ((state: MediaPermissionState) => void) | undefined;
    const port = fakePort({
      read: mock(async (): Promise<MediaPermissionState> => "prompt"),
      watch: mock(async (_kind, onChange) => {
        pushChange = onChange;
        return () => {};
      }),
    });
    const { result } = renderHook(() =>
      useMediaPermission("microphone", { port }),
    );
    await waitFor(() => expect(result.current.state).toBe("prompt"));

    act(() => pushChange?.("denied"));

    expect(result.current.state).toBe("denied");
  });

  test("unwatches on unmount", async () => {
    const unwatch = mock(() => {});
    const port = fakePort({ watch: mock(async () => unwatch) });
    const { unmount } = renderHook(() =>
      useMediaPermission("microphone", { port }),
    );

    await waitFor(() => expect(port.watch).toHaveBeenCalled());
    unmount();

    expect(unwatch).toHaveBeenCalledTimes(1);
  });

  test("re-reads when the requested kind changes", async () => {
    const read = mock(
      async (kind: MediaPermissionKind): Promise<MediaPermissionState> =>
        kind === "camera" ? "denied" : "prompt",
    );
    const port = fakePort({ read });
    const { result, rerender } = renderHook(
      ({ kind }: { kind: MediaPermissionKind }) =>
        useMediaPermission(kind, { port }),
      { initialProps: { kind: "microphone" } },
    );
    await waitFor(() => expect(result.current.state).toBe("prompt"));

    rerender({ kind: "camera" });

    await waitFor(() => expect(result.current.state).toBe("denied"));
    expect(read).toHaveBeenCalledWith("camera");
  });
});
