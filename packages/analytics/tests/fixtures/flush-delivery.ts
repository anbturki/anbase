import { posthogAnalytics } from "../../src/adapters/posthog";

type BatchEvent = { event: string; distinct_id: string };

const UNAVAILABLE_KEY = "phc_unavailable";

const received: BatchEvent[] = [];
let unavailableAttempts = 0;

async function readBatch(
  request: Request,
): Promise<{ api_key: string; batch: BatchEvent[] }> {
  const bytes = new Uint8Array(await request.arrayBuffer());
  const gzipped = request.headers.get("content-encoding") === "gzip";
  const text = new TextDecoder().decode(
    gzipped ? Bun.gunzipSync(bytes) : bytes,
  );
  return JSON.parse(text);
}

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    if (new URL(request.url).pathname !== "/batch/") {
      return Response.json({ status: 1 });
    }
    const body = await readBatch(request);
    if (body.api_key === UNAVAILABLE_KEY) {
      unavailableAttempts += 1;
      return new Response("unavailable", { status: 503 });
    }
    received.push(...body.batch);
    return Response.json({ status: 1 });
  },
});

const port = posthogAnalytics({
  apiKey: "phc_test",
  host: server.url.origin,
  flushAt: 100,
  flushInterval: 60_000,
  environmentProperty: { name: "environment", value: "test" },
});

port.capture({ event: "held", distinctId: "u1" });
await Bun.sleep(50);
const beforeFlush = received.map((event) => event.event);

await port.flush();
const afterFlush = received.map((event) => event.event);

port.capture({ event: "late", distinctId: "u2" });
await port.flush();
const afterImmediateFlush = received.map((event) => event.event);

await port.shutdown();

const unavailable = posthogAnalytics({
  apiKey: UNAVAILABLE_KEY,
  host: server.url.origin,
  flushAt: 100,
  flushInterval: 60_000,
  fetchRetryCount: 1,
  fetchRetryDelay: 10,
  environmentProperty: { name: "environment", value: "test" },
});
unavailable.capture({ event: "refused", distinctId: "u3" });
const unavailableFlushRejected = await unavailable.flush().then(
  () => false,
  () => true,
);

await server.stop(true);

process.stdout.write(
  JSON.stringify({
    beforeFlush,
    afterFlush,
    afterImmediateFlush,
    unavailableAttempts,
    unavailableFlushRejected,
  }),
);
