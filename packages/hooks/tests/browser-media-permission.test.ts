import { afterEach, describe, expect, mock, test } from "bun:test";
import { browserMediaPermission } from "../src/browser-media-permission";

class FakePermissionStatus extends EventTarget {
  state: PermissionState;

  constructor(state: PermissionState) {
    super();
    this.state = state;
  }

  change(nextState: PermissionState): void {
    this.state = nextState;
    this.dispatchEvent(new Event("change"));
  }
}

function fakeTrack() {
  return { stop: mock(() => {}) };
}

function stubMediaDevices(overrides: {
  getUserMedia?: (constraints?: MediaStreamConstraints) => Promise<unknown>;
}) {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia:
        overrides.getUserMedia ?? (async () => ({ getTracks: () => [] })),
    },
  });
}

function stubPermissions(
  status: FakePermissionStatus | (() => Promise<never>),
) {
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: {
      query:
        typeof status === "function" ? mock(status) : mock(async () => status),
    },
  });
}

const originalMediaDevices = navigator.mediaDevices;
const originalPermissions = navigator.permissions;

afterEach(() => {
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: originalMediaDevices,
  });
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: originalPermissions,
  });
});

describe("browserMediaPermission.read", () => {
  test("returns unavailable when mediaDevices does not exist", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: undefined,
    });

    const port = browserMediaPermission();
    expect(await port.read("microphone")).toBe("unavailable");
  });

  test("reflects the queried permission state", async () => {
    stubMediaDevices({});
    stubPermissions(new FakePermissionStatus("granted"));

    const port = browserMediaPermission();
    expect(await port.read("microphone")).toBe("granted");
  });

  test("treats a query() rejection as prompt, not a thrown error", async () => {
    stubMediaDevices({});
    stubPermissions(() => Promise.reject(new TypeError("unsupported name")));

    const port = browserMediaPermission();
    await expect(port.read("camera")).resolves.toBe("prompt");
  });

  test("treats a missing Permissions API as prompt", async () => {
    stubMediaDevices({});
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: undefined,
    });

    const port = browserMediaPermission();
    expect(await port.read("microphone")).toBe("prompt");
  });
});

describe("browserMediaPermission.request", () => {
  test("returns unavailable when mediaDevices does not exist", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: undefined,
    });

    const port = browserMediaPermission();
    expect(await port.request("microphone")).toBe("unavailable");
  });

  test("returns granted and stops every track", async () => {
    const track = fakeTrack();
    stubMediaDevices({
      getUserMedia: async () => ({ getTracks: () => [track] }),
    });

    const port = browserMediaPermission();
    expect(await port.request("microphone")).toBe("granted");
    expect(track.stop).toHaveBeenCalledTimes(1);
  });

  test("maps NotAllowedError to denied", async () => {
    stubMediaDevices({
      getUserMedia: async () => {
        throw new DOMException("denied by user", "NotAllowedError");
      },
    });

    const port = browserMediaPermission();
    expect(await port.request("microphone")).toBe("denied");
  });

  test("maps NotFoundError to no-device", async () => {
    stubMediaDevices({
      getUserMedia: async () => {
        throw new DOMException("no matching device", "NotFoundError");
      },
    });

    const port = browserMediaPermission();
    expect(await port.request("camera")).toBe("no-device");
  });

  test("maps an unrecognized rejection to failed", async () => {
    stubMediaDevices({
      getUserMedia: async () => {
        throw new DOMException("device busy", "NotReadableError");
      },
    });

    const port = browserMediaPermission();
    expect(await port.request("microphone")).toBe("failed");
  });

  test("maps a non-DOMException rejection to failed", async () => {
    stubMediaDevices({
      getUserMedia: async () => {
        throw new Error("something else went wrong");
      },
    });

    const port = browserMediaPermission();
    expect(await port.request("microphone")).toBe("failed");
  });
});

describe("browserMediaPermission.watch", () => {
  test("calls onChange when the permission status changes", async () => {
    stubMediaDevices({});
    const status = new FakePermissionStatus("prompt");
    stubPermissions(status);

    const port = browserMediaPermission();
    const onChange = mock((_state: string) => {});
    const unwatch = await port.watch("microphone", onChange);

    status.change("granted");

    expect(onChange).toHaveBeenCalledWith("granted");
    unwatch();
  });

  test("stops calling onChange after unwatching", async () => {
    stubMediaDevices({});
    const status = new FakePermissionStatus("prompt");
    stubPermissions(status);

    const port = browserMediaPermission();
    const onChange = mock((_state: string) => {});
    const unwatch = await port.watch("microphone", onChange);
    unwatch();

    status.change("granted");

    expect(onChange).not.toHaveBeenCalled();
  });

  test("returns a no-op unsubscribe when mediaDevices does not exist", async () => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: undefined,
    });

    const port = browserMediaPermission();
    const unwatch = await port.watch("microphone", () => {});
    expect(() => unwatch()).not.toThrow();
  });
});
