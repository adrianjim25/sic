// The tool's one local process: it serves the Reader over HTTP, bound to the
// local machine only (ADR 0001).

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";

import type { LibraryBuild } from "./library/build.ts";
import { renderReaderPage } from "./reader/page.ts";

/** The only address the tool listens on. Nothing on the network can reach it. */
export const LOOPBACK = "127.0.0.1";

const STYLESHEET = new URL("./reader/reader.css", import.meta.url);

export interface ServingTool {
  server: Server;
  url: string;
}

/** Serves the given build's Library, which must be the result of the build run at this start. */
export async function serve(build: LibraryBuild, port: number): Promise<ServingTool> {
  const page = renderReaderPage(build);
  const stylesheet = await readFile(STYLESHEET, "utf8");

  const answer = (request: IncomingMessage, response: ServerResponse) => {
    if (!fromThisMachine(request)) {
      send(response, 403, "text/plain; charset=utf-8", "This tool answers only on the local machine.\n");
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { allow: "GET, HEAD" }).end();
      return;
    }
    const path = pathOf(request.url);
    if (path === undefined) {
      send(response, 400, "text/plain; charset=utf-8", "Bad request\n");
    } else if (path === "/") {
      send(response, 200, "text/html; charset=utf-8", page);
    } else if (path === "/reader.css") {
      send(response, 200, "text/css; charset=utf-8", stylesheet);
    } else {
      send(response, 404, "text/plain; charset=utf-8", "Not found\n");
    }
  };

  // One bad request must never stop the Reader for every later one.
  const server = createServer((request, response) => {
    try {
      answer(request, response);
    } catch (error) {
      console.error(`A request to ${request.url} failed: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The tool could not answer this request.\n");
      else response.destroy();
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, LOOPBACK, () => resolve());
  });
  const address = server.address();
  const boundPort = typeof address === "object" && address ? address.port : port;
  return { server, url: `http://${LOOPBACK}:${boundPort}/` };
}

/** The path a request asks for, or undefined when its target is not a path at all. */
function pathOf(target: string | undefined): string | undefined {
  if (!target?.startsWith("/")) return undefined;
  try {
    return new URL(target, "http://localhost").pathname;
  } catch {
    return undefined;
  }
}

/**
 * Listening on loopback keeps out every other computer. Two more checks keep
 * out the rest: the connection must come from loopback, and the request must
 * name this machine. A web page open in the lawyer's browser can point a name
 * it controls at 127.0.0.1; its requests then arrive here naming that other
 * host, and are refused.
 */
function fromThisMachine(request: IncomingMessage): boolean {
  const remote = request.socket.remoteAddress ?? "";
  if (!["127.0.0.1", "::ffff:127.0.0.1", "::1"].includes(remote)) return false;

  const host = request.headers.host ?? "";
  const port = request.socket.localPort;
  return host === `${LOOPBACK}:${port}` || host === `localhost:${port}`;
}

function send(
  response: ServerResponse,
  status: number,
  contentType: string,
  body: string,
) {
  response.writeHead(status, {
    "content-type": contentType,
    "content-security-policy": "default-src 'self'",
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  });
  response.end(body);
}
