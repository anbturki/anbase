import { describe, expect, mock, test } from "bun:test";
import { act, renderHook } from "@testing-library/react";
import { useStoreSelector, useStoreValue } from "../src/use-value-store";
import { createValueStore } from "../src/value-store";

describe("createValueStore", () => {
  test("get returns the latest value and getInitial the first", () => {
    const store = createValueStore(1);
    store.set(2);
    expect(store.get()).toBe(2);
    expect(store.getInitial()).toBe(1);
  });

  test("notifies subscribers only when Object.is reports a change", () => {
    const store = createValueStore<number>(0);
    const listener = mock(() => {});
    store.subscribe(listener);

    store.set(0);
    expect(listener).toHaveBeenCalledTimes(0);

    store.set(1);
    expect(listener).toHaveBeenCalledTimes(1);

    store.set(Number.NaN);
    store.set(Number.NaN);
    expect(listener).toHaveBeenCalledTimes(2);

    store.set(-0);
    store.set(0);
    expect(listener).toHaveBeenCalledTimes(4);
  });

  test("an unsubscribed listener is not called again", () => {
    const store = createValueStore(0);
    const listener = mock(() => {});
    const unsubscribe = store.subscribe(listener);

    unsubscribe();
    store.set(1);

    expect(listener).toHaveBeenCalledTimes(0);
  });

  test("a custom equals replaces Object.is for notification", () => {
    const shallowEqual = (a: { x: number }, b: { x: number }) => a.x === b.x;
    const store = createValueStore({ x: 0 }, { equals: shallowEqual });
    const listener = mock(() => {});
    store.subscribe(listener);

    store.set({ x: 0 });
    expect(listener).toHaveBeenCalledTimes(0);

    store.set({ x: 1 });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("useStoreValue", () => {
  test("re-renders with every new value", () => {
    const store = createValueStore(0);
    const { result } = renderHook(() => useStoreValue(store));
    expect(result.current).toBe(0);

    act(() => {
      store.set(7);
    });

    expect(result.current).toBe(7);
  });

  test("unsubscribes from the store on unmount", () => {
    const store = createValueStore(0);
    const unsubscribe = mock(() => {});
    const wrapped = {
      ...store,
      subscribe: (listener: () => void) => {
        const release = store.subscribe(listener);
        return () => {
          unsubscribe();
          release();
        };
      },
    };
    const { unmount } = renderHook(() => useStoreValue(wrapped));

    unmount();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  test("hydrates with the initial value, then moves to the current one", () => {
    const store = createValueStore(0);
    store.set(5);
    const rendered: number[] = [];

    renderHook(
      () => {
        const value = useStoreValue(store);
        rendered.push(value);
        return value;
      },
      { hydrate: true },
    );

    expect(rendered[0]).toBe(0);
    expect(rendered.at(-1)).toBe(5);
  });
});

describe("useStoreSelector", () => {
  test("re-renders only when the selected value changes", () => {
    const store = createValueStore(0);
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useStoreSelector(store, (frame) => frame >= 10);
    });
    const rendersAfterMount = renders;

    act(() => {
      for (let frame = 1; frame < 10; frame += 1) {
        store.set(frame);
      }
    });

    expect(result.current).toBe(false);
    expect(renders).toBe(rendersAfterMount);

    act(() => {
      store.set(10);
    });

    expect(result.current).toBe(true);
    expect(renders).toBe(rendersAfterMount + 1);
  });

  test("selectors on one store re-render independently", () => {
    const store = createValueStore({ x: 0, y: 0 });
    let xRenders = 0;
    let yRenders = 0;
    const x = renderHook(() => {
      xRenders += 1;
      return useStoreSelector(store, (point) => point.x);
    });
    const y = renderHook(() => {
      yRenders += 1;
      return useStoreSelector(store, (point) => point.y);
    });
    const xBefore = xRenders;
    const yBefore = yRenders;

    act(() => {
      store.set({ x: 3, y: 0 });
    });

    expect(x.result.current).toBe(3);
    expect(y.result.current).toBe(0);
    expect(xRenders).toBe(xBefore + 1);
    expect(yRenders).toBe(yBefore);
  });

  test("an inline selector reads the latest props without resubscribing", () => {
    const store = createValueStore(4);
    const subscribe = mock(store.subscribe);
    const wrapped = { ...store, subscribe };
    const { result, rerender } = renderHook(
      ({ offset }) => useStoreSelector(wrapped, (value) => value + offset),
      { initialProps: { offset: 1 } },
    );
    expect(result.current).toBe(5);

    rerender({ offset: 10 });
    expect(result.current).toBe(14);

    act(() => {
      store.set(6);
    });

    expect(result.current).toBe(16);
    expect(subscribe).toHaveBeenCalledTimes(1);
  });

  test("a custom isEqual keeps a stable object selection across unrelated changes", () => {
    const store = createValueStore({ x: 0, y: 0, frame: 0 });
    const shallowEqual = (
      a: { x: number; y: number },
      b: { x: number; y: number },
    ) => a.x === b.x && a.y === b.y;
    let renders = 0;
    const { result } = renderHook(() => {
      renders += 1;
      return useStoreSelector(
        store,
        (state) => ({ x: state.x, y: state.y }),
        shallowEqual,
      );
    });
    const firstSelection = result.current;
    const rendersAfterMount = renders;

    act(() => {
      store.set({ x: 0, y: 0, frame: 1 });
    });

    expect(result.current).toBe(firstSelection);
    expect(renders).toBe(rendersAfterMount);

    act(() => {
      store.set({ x: 1, y: 0, frame: 1 });
    });

    expect(result.current).toEqual({ x: 1, y: 0 });
    expect(renders).toBe(rendersAfterMount + 1);
  });

  test("hydrates with the selection of the initial value", () => {
    const store = createValueStore(0);
    store.set(20);
    const rendered: boolean[] = [];

    renderHook(
      () => {
        const late = useStoreSelector(store, (frame) => frame > 10);
        rendered.push(late);
        return late;
      },
      { hydrate: true },
    );

    expect(rendered[0]).toBe(false);
    expect(rendered.at(-1)).toBe(true);
  });
});
