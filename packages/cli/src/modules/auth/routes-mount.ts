import { mountRoutes } from "../routes-barrel";
import { AUTH_ROUTE_FILE } from "./files";

/** Mounts the auth routes on the backend's routes barrel; null when the barrel no longer has the generated chain. */
export function mountAuthRoutes(source: string): string | null {
  return mountRoutes(source, AUTH_ROUTE_FILE);
}
