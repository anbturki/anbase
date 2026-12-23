import type { ReverseProxyPort } from "@anbase/reverse-proxy";
import { createSentLinks } from "../src";

export const WEB = "http://localhost:3000";
export const API = "http://localhost:8080";

export const TABLE = {
  magicLinkVerify: {
    published: "/auth/sign-in-link",
    internal: "/api/auth/magic-link/verify",
  },
  oauthCallback: {
    published: "/auth/callback/:provider",
    internal: "/api/auth/callback/:provider",
  },
  errorPage: {
    published: "/auth/error",
    internal: null,
  },
  invitation: {
    published: "/auth/invitation",
    internal: null,
    query: "id",
  },
} as const;

export const links = createSentLinks(TABLE);

export interface RecordingProxy extends ReverseProxyPort {
  readonly forwarded: Request[];
}

/** A port that records what it was handed and answers with `response`. */
export function recordingProxy(response: () => Response): RecordingProxy {
  const forwarded: Request[] = [];
  return {
    kind: "fetch",
    forwarded,
    async forward(request) {
      forwarded.push(request);
      return response();
    },
  };
}

export function redirectTo(location: string): () => Response {
  return () => new Response(null, { status: 302, headers: { location } });
}

export const COOKIES = [
  "better-auth.session_token=abc; Path=/",
  "better-auth.state=; Max-Age=0; Path=/",
];

export function upstreamHeaders(): Headers {
  const headers = new Headers({
    location: `${WEB}/dashboard`,
    "content-type": "text/plain",
    "x-internal": "leak",
  });
  for (const cookie of COOKIES) headers.append("set-cookie", cookie);
  return headers;
}
