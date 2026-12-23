export interface ServerFetchPort {
  /** Fetches one API path with the incoming request's credentials and resolves to the parsed body. */
  fetch(path: string): Promise<unknown>;
}
