import type { AnyElysia } from "elysia";

export function serveBun<App extends AnyElysia>(app: App, port: number): App {
  return app.listen(port);
}
