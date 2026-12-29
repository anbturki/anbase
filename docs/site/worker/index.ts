import { mcpFetchHandler } from "@anbase/mcp/http";
import { docsContentRoute, docsRoute, markdownFile } from "../lib/shared";
import { type Assets, docsEndpoint } from "./docs-mcp";

type Env = { ASSETS: Assets };

const MARKDOWN = "text/markdown";
const HTML = "text/html";
const MCP_PATH = "/mcp";

let mcp: ReturnType<typeof mcpFetchHandler> | undefined;

const isDocs = (path: string) =>
  path === docsRoute || path.startsWith(`${docsRoute}/`);

/** The Markdown file behind a docs address, `.md` or not. */
function contentPath(path: string): string {
  const route = path.replace(/\.md$/, "").replace(/\/+$/, "");
  return `${docsContentRoute}${route.slice(docsRoute.length)}/content.md`;
}

function missing(origin: string): Response {
  return new Response(
    `No page at this address. Every page is listed in ${origin}/llms.txt\n`,
    { status: 404, headers: { "content-type": `${MARKDOWN}; charset=utf-8` } },
  );
}

async function markdown(
  request: Request,
  env: Env,
  path: string,
): Promise<Response> {
  const url = new URL(path, request.url);
  const file = await env.ASSETS.fetch(new Request(url, request));
  if (file.status === 404) return missing(url.origin);
  const answer = new Response(file.body, file);
  answer.headers.set("content-type", `${MARKDOWN}; charset=utf-8`);
  answer.headers.set("vary", "Accept");
  return answer;
}

/** Tells an agent that opened the HTML where the Markdown is. */
async function html(request: Request, env: Env, path: string) {
  const page = await env.ASSETS.fetch(request);
  if (!page.headers.get("content-type")?.startsWith(HTML)) return page;
  const answer = new Response(page.body, page);
  answer.headers.set("vary", "Accept");
  if (page.ok && isDocs(path)) {
    answer.headers.set(
      "link",
      `<${markdownFile(path)}>; rel="alternate"; type="${MARKDOWN}"`,
    );
  }
  return answer;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.protocol === "http:") {
      url.protocol = "https:";
      return Response.redirect(url.href, 301);
    }

    const path = url.pathname;
    if (path === MCP_PATH) {
      mcp ??= mcpFetchHandler(docsEndpoint(env.ASSETS), { path: MCP_PATH });
      return mcp.fetch(request);
    }

    const wantsMarkdown = request.headers.get("accept")?.includes(MARKDOWN);
    if (isDocs(path.replace(/\.md$/, ""))) {
      if (wantsMarkdown || path.endsWith(".md")) {
        return markdown(request, env, contentPath(path));
      }
    } else if (path === "/" && wantsMarkdown) {
      return markdown(request, env, "/llms.txt");
    }
    return html(request, env, path);
  },
};
