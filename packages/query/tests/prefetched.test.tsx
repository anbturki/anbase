import { afterEach, describe, expect, test } from "bun:test";
import {
  type DehydratedState,
  HydrationBoundary,
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { isValidElement, type ReactElement } from "react";
import { edenTreatyUnwrapAdapter } from "../src/adapters/eden-treaty";
import { passthroughUnwrapAdapter } from "../src/adapters/passthrough";
import { ApiError } from "../src/response-unwrap-port";
import {
  Prefetched,
  type PrefetchSpec,
  type ServerFetchPort,
} from "../src/server";

afterEach(() => {
  cleanup();
});

function fetcherFrom(
  bodies: Record<string, () => Promise<unknown>>,
): ServerFetchPort & { calls: string[] } {
  const calls: string[] = [];
  return {
    calls,
    fetch(path: string) {
      calls.push(path);
      const body = bodies[path];
      if (body === undefined) {
        throw new Error(`unexpected path ${path}`);
      }
      return body();
    },
  };
}

function freshClient(): QueryClient {
  return new QueryClient();
}

function dehydratedState(element: ReactElement): DehydratedState {
  expect(element.type).toBe(HydrationBoundary);
  const props = element.props as { state: DehydratedState };
  return props.state;
}

function dehydratedKeys(state: DehydratedState): unknown[] {
  return state.queries.map((query) => query.queryKey);
}

describe("Prefetched", () => {
  test("dehydrates the queries that succeed and leaves out the one that fails, without throwing", async () => {
    const fetcher = fetcherFrom({
      "/api/me": async () => ({ id: "u1" }),
      "/api/projects": async () => {
        throw new ApiError("down", { status: 503 });
      },
    });

    const element = await Prefetched({
      fetcher,
      unwrap: passthroughUnwrapAdapter(),
      queries: [
        { queryKey: ["me"], path: "/api/me" },
        { queryKey: ["projects"], path: "/api/projects" },
      ],
      children: null,
      createQueryClient: freshClient,
    });

    const state = dehydratedState(element);
    expect(dehydratedKeys(state)).toEqual([["me"]]);
    expect(state.queries[0]?.state.data).toEqual({ id: "u1" });
    expect(fetcher.calls).toEqual(["/api/me", "/api/projects"]);
  });

  test("a fetcher that throws synchronously is isolated too", async () => {
    const fetcher = fetcherFrom({ "/api/me": async () => ({ id: "u1" }) });

    const element = await Prefetched({
      fetcher,
      unwrap: passthroughUnwrapAdapter(),
      queries: [
        { queryKey: ["missing"], path: "/api/missing" },
        { queryKey: ["me"], path: "/api/me" },
      ],
      children: null,
      createQueryClient: freshClient,
    });

    expect(dehydratedKeys(dehydratedState(element))).toEqual([["me"]]);
  });

  test("runs every prefetch in parallel", async () => {
    let started = 0;
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const waitForBoth = async (value: string) => {
      started += 1;
      if (started === 2) {
        release();
      }
      await gate;
      return value;
    };
    const fetcher = fetcherFrom({
      "/a": () => waitForBoth("a"),
      "/b": () => waitForBoth("b"),
    });

    const element = await Prefetched({
      fetcher,
      unwrap: passthroughUnwrapAdapter(),
      queries: [
        { queryKey: ["a"], path: "/a" },
        { queryKey: ["b"], path: "/b" },
      ],
      children: null,
      createQueryClient: freshClient,
    });

    expect(dehydratedKeys(dehydratedState(element))).toEqual([["a"], ["b"]]);
  });

  test("runs the response through the unwrap port", async () => {
    const fetcher = fetcherFrom({
      "/ok": async () => ({ data: { id: "1" }, error: null }),
      "/bad": async () => ({ data: null, error: { status: 404, value: "no" } }),
    });

    const element = await Prefetched({
      fetcher,
      unwrap: edenTreatyUnwrapAdapter(),
      queries: [
        { queryKey: ["ok"], path: "/ok" },
        { queryKey: ["bad"], path: "/bad" },
      ],
      children: null,
      createQueryClient: freshClient,
    });

    const state = dehydratedState(element);
    expect(dehydratedKeys(state)).toEqual([["ok"]]);
    expect(state.queries[0]?.state.data).toEqual({ id: "1" });
  });

  test("does not retry by default, even when the client defaults do, and retries when a query asks", async () => {
    let attempts = 0;
    const flaky = async () => {
      attempts += 1;
      if (attempts === 1) {
        throw new Error("first attempt fails");
      }
      return "second";
    };

    const retryingClient = new QueryClient({
      defaultOptions: { queries: { retry: 1, retryDelay: 0 } },
    });
    const noRetry = await Prefetched({
      fetcher: fetcherFrom({ "/f": flaky }),
      unwrap: passthroughUnwrapAdapter(),
      queries: [{ queryKey: ["f"], path: "/f" }],
      children: null,
      createQueryClient: () => retryingClient,
    });
    expect(attempts).toBe(1);
    expect(dehydratedKeys(dehydratedState(noRetry))).toEqual([]);

    attempts = 0;
    const spec: PrefetchSpec = { queryKey: ["f"], path: "/f", retry: 1 };
    const client = new QueryClient({
      defaultOptions: { queries: { retryDelay: 0 } },
    });
    const withRetry = await Prefetched({
      fetcher: fetcherFrom({ "/f": flaky }),
      unwrap: passthroughUnwrapAdapter(),
      queries: [spec],
      children: null,
      createQueryClient: () => client,
    });
    expect(attempts).toBe(2);
    expect(dehydratedState(withRetry).queries[0]?.state.data).toBe("second");
  });

  test("onPrefetchError hears each failed query once, with its spec", async () => {
    const failure = new ApiError("down", { status: 503 });
    const heard: Array<{ error: unknown; path: string }> = [];

    await Prefetched({
      fetcher: fetcherFrom({
        "/ok": async () => 1,
        "/down": async () => {
          throw failure;
        },
      }),
      unwrap: passthroughUnwrapAdapter(),
      queries: [
        { queryKey: ["ok"], path: "/ok" },
        { queryKey: ["down"], path: "/down" },
      ],
      children: null,
      createQueryClient: freshClient,
      onPrefetchError: (error, spec) => {
        heard.push({ error, path: spec.path });
      },
    });

    expect(heard).toEqual([{ error: failure, path: "/down" }]);
  });

  test("uses a fresh client per call by default on the server", async () => {
    const savedWindow = Reflect.get(globalThis, "window");
    Reflect.deleteProperty(globalThis, "window");
    try {
      const fetcher = fetcherFrom({
        "/a": async () => "a",
        "/b": async () => "b",
      });
      const unwrap = passthroughUnwrapAdapter();
      const first = await Prefetched({
        fetcher,
        unwrap,
        queries: [{ queryKey: ["a"], path: "/a" }],
        children: null,
      });
      const second = await Prefetched({
        fetcher,
        unwrap,
        queries: [{ queryKey: ["b"], path: "/b" }],
        children: null,
      });
      expect(dehydratedKeys(dehydratedState(first))).toEqual([["a"]]);
      expect(dehydratedKeys(dehydratedState(second))).toEqual([["b"]]);
    } finally {
      Object.defineProperty(globalThis, "window", {
        value: savedWindow,
        configurable: true,
        writable: true,
      });
    }
  });

  test("the browser hook reads the prefetched data under the same key without fetching", async () => {
    const element = await Prefetched({
      fetcher: fetcherFrom({ "/api/me": async () => ({ name: "Ada" }) }),
      unwrap: passthroughUnwrapAdapter(),
      queries: [{ queryKey: ["me"], path: "/api/me" }],
      children: <Name />,
      createQueryClient: freshClient,
    });
    expect(isValidElement(element)).toBe(true);

    render(
      <QueryClientProvider client={new QueryClient()}>
        {element}
      </QueryClientProvider>,
    );

    expect(screen.getByText("Ada")).toBeDefined();
  });
});

describe("Prefetched safety and configuration", () => {
  afterEach(() => {
    cleanup();
  });

  test("throws when two queries share a queryKey", async () => {
    const failure = await Prefetched({
      fetcher: fetcherFrom({
        "/a": async () => ({ x: 1 }),
        "/b": async () => ({ x: 2 }),
      }),
      unwrap: passthroughUnwrapAdapter(),
      queries: [
        { queryKey: ["dup"], path: "/a" },
        { queryKey: ["dup"], path: "/b" },
      ],
      children: null,
      createQueryClient: freshClient,
    }).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
  });

  test("dehydrateOptions reaches dehydrate()", async () => {
    const element = await Prefetched({
      fetcher: fetcherFrom({ "/api/me": async () => ({ name: "Ada" }) }),
      unwrap: passthroughUnwrapAdapter(),
      queries: [{ queryKey: ["me"], path: "/api/me" }],
      children: null,
      createQueryClient: freshClient,
      dehydrateOptions: { shouldDehydrateQuery: () => false },
    });

    expect(dehydratedKeys(dehydratedState(element))).toEqual([]);
  });

  test("onPrefetchError is awaited before the element is returned", async () => {
    let resolved = false;
    await Prefetched({
      fetcher: fetcherFrom({
        "/api/me": async () => {
          throw new Error("boom");
        },
      }),
      unwrap: passthroughUnwrapAdapter(),
      queries: [{ queryKey: ["me"], path: "/api/me" }],
      children: null,
      createQueryClient: freshClient,
      onPrefetchError: async () => {
        await Promise.resolve();
        resolved = true;
      },
    });

    expect(resolved).toBe(true);
  });
});

function Name() {
  const { data } = useQuery<{ name: string }>({
    queryKey: ["me"],
    queryFn: () => new Promise(() => {}),
  });
  return <span>{data?.name ?? "loading"}</span>;
}
