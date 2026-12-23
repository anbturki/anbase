import { describe, expect, test } from "bun:test";
import { createLazySingleton } from "../src/index";

describe("createLazySingleton", () => {
  test("does not call the factory until a property is accessed", () => {
    let calls = 0;
    createLazySingleton(() => {
      calls += 1;
      return { value: 1 };
    });
    expect(calls).toBe(0);
  });

  test("calls the factory once on first access and reuses the instance", () => {
    let calls = 0;
    const proxy = createLazySingleton(() => {
      calls += 1;
      return { value: calls };
    });
    expect(proxy.value).toBe(1);
    expect(proxy.value).toBe(1);
    expect(calls).toBe(1);
  });

  test("binds methods to the real instance", () => {
    const proxy = createLazySingleton(() => ({
      count: 0,
      increment() {
        this.count += 1;
        return this.count;
      },
    }));
    const increment = proxy.increment;
    expect(increment()).toBe(1);
    expect(increment()).toBe(2);
  });

  test("a callable property keeps its own properties and its call", () => {
    const client = Object.assign((prefix: string) => `${prefix}-called`, {
      options: { max: 5 },
    });
    const proxy = createLazySingleton(() => ({ client }));
    expect(proxy.client("x")).toBe("x-called");
    expect(proxy.client.options.max).toBe(5);
    expect("options" in proxy.client).toBe(true);
    expect(Object.keys(proxy.client)).toEqual(["options"]);
  });

  test("writes through a callable property reach the real value", () => {
    const client = Object.assign(() => undefined, { options: { max: 5 } });
    const proxy = createLazySingleton(() => ({ client }));
    proxy.client.options.max = 9;
    expect(client.options.max).toBe(9);
  });

  test("a callable property's methods run with the callable as this", () => {
    const client = Object.assign(() => undefined, {
      calls: 0,
      record() {
        this.calls += 1;
        return this.calls;
      },
    });
    const proxy = createLazySingleton(() => ({ client }));
    const record = proxy.client.record;
    expect(record()).toBe(1);
    expect(proxy.client.record()).toBe(2);
    expect(client.calls).toBe(2);
  });

  test("returns the same wrapper for a callable on every access", () => {
    const proxy = createLazySingleton(() => ({ run: () => 1 }));
    expect(proxy.run).toBe(proxy.run);
  });

  test("constructs a class-valued property", () => {
    class Point {
      constructor(readonly x: number) {}
    }
    const proxy = createLazySingleton(() => ({ Point }));
    const point = new proxy.Point(3);
    expect(point.x).toBe(3);
    expect(point).toBeInstanceOf(Point);
  });

  test("reads a frozen function-valued property without breaking the proxy invariant", () => {
    const helper = () => "helper";
    const client = Object.freeze(Object.assign(() => undefined, { helper }));
    const proxy = createLazySingleton(() => ({ client }));
    expect(proxy.client.helper).toBe(helper);
  });
});
