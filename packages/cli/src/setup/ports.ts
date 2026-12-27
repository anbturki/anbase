import { connect } from "node:net";

const LOOPBACK = ["127.0.0.1", "::1"] as const;
const TIMEOUT_MS = 1_000;

function answers(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host, port });
    const settle = (open: boolean) => {
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(TIMEOUT_MS, () => settle(false));
    socket.once("connect", () => settle(true));
    socket.once("error", () => settle(false));
  });
}

/** Whether something already listens on the local port, over IPv4 or IPv6. */
export async function portInUse(port: number): Promise<boolean> {
  const found = await Promise.all(LOOPBACK.map((host) => answers(host, port)));
  return found.includes(true);
}
