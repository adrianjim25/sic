// The tool's one local process: it serves the Reader, and agent access at
// /mcp, over HTTP, bound to the local machine only (ADR 0001).

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";

import { agentAccess } from "./agent/access.ts";
import { formatAddress, formatIdentity } from "./library/address.ts";
import type { LibraryBuild } from "./library/build.ts";
import { findByNumber, searchWords } from "./library/query.ts";
import { sha256Of } from "./library/signed-base-text.ts";
import { runPoppler } from "./library/pdf.ts";
import type { Watch } from "./library/watch.ts";
import { heldAt, heldWithIdentity, openedBy, registersOf, type ProvisionLink } from "./library/served.ts";
import { anchorOf, renderJumpAnswer, renderOpenedNotice, renderReaderPage, renderSearchAnswer, supersededNoticesOf, withNotice } from "./reader/page.ts";

/** The only address the tool listens on. Nothing on the network can reach it. */
export const LOOPBACK = "127.0.0.1";

/** Where agents reach the Library over the Model Context Protocol. */
export const AGENT_PATH = "/mcp";

const STYLESHEET = new URL("./reader/reader.css", import.meta.url);
const SCRIPT = new URL("./reader/reader.js", import.meta.url);

export interface ServingTool {
  server: Server;
  url: string;
}

/** Serves the given build's Library, which must be the result of the build run at this start. */
export async function serve(build: LibraryBuild, watch: Watch, port: number): Promise<ServingTool> {
  const page = renderReaderPage(build, watch);
  const registers = registersOf(build);
  const notices = supersededNoticesOf(build);
  const stylesheet = await readFile(STYLESHEET, "utf8");
  const script = await readFile(SCRIPT, "utf8");
  const answerAgentRequest = agentAccess(build, watch);

  const answer = (request: IncomingMessage, response: ServerResponse) => {
    if (!fromThisMachine(request)) {
      send(response, 403, "text/plain; charset=utf-8", "This tool answers only on the local machine.\n");
      return;
    }
    if (request.url === AGENT_PATH || request.url?.startsWith(`${AGENT_PATH}?`)) {
      void toAgent(request, response);
      return;
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { allow: "GET, HEAD" }).end();
      return;
    }
    const target = targetOf(request.url);
    if (target === undefined) {
      send(response, 400, "text/plain; charset=utf-8", "Bad request\n");
      return;
    }
    const path = target.pathname;
    if (path === "/provision") {
      openProvision(build, target.searchParams, response);
    } else if (path.startsWith("/page/")) {
      void renderOfficialPage(build, path, response);
    } else if (path === "/jump") {
      jump(response, target.searchParams.get("to") ?? "");
    } else if (path === "/search") {
      send(response, 200, "text/html; charset=utf-8", renderSearchAnswer(searchWords(build.library, target.searchParams.get("q") ?? ""), registers, notices));
    } else if (path === "/") {
      // A link or jump that opened the Reader may come with a notice of a renumbering (ADR 0003).
      const notice = target.search === "" ? "" : renderOpenedNotice(build, linkOf(target.searchParams));
      send(response, 200, "text/html; charset=utf-8", withNotice(page, notice));
    } else if (path === "/reader.css") {
      send(response, 200, "text/css; charset=utf-8", stylesheet);
    } else if (path === "/reader.js") {
      send(response, 200, "text/javascript; charset=utf-8", script);
    } else {
      send(response, 404, "text/plain; charset=utf-8", "Not found\n");
    }
  };

  // Agent access takes JSON-RPC by POST and keeps no session, so it has no
  // stream to open by GET and none to close by DELETE. A request a web page
  // sends carries that page's origin, and is refused.
  const toAgent = async (request: IncomingMessage, response: ServerResponse) => {
    // The Reader links in agent answers start here. The Host header is safe to
    // use only because fromThisMachine, run before this, allows just this
    // machine's two names for the tool.
    const origin = `http://${request.headers.host}`;
    if (request.headers.origin !== undefined && request.headers.origin !== origin) {
      send(response, 403, "text/plain; charset=utf-8", "Agent access answers only programs on the local machine, not web pages.\n");
      return;
    }
    if (request.method !== "POST") {
      response.writeHead(405, { allow: "POST" }).end();
      return;
    }
    try {
      await answerAgentRequest(request, response, origin);
    } catch (error) {
      console.error(`An agent's request failed: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The tool could not answer this request.\n");
      else response.destroy();
    }
  };

  // A number held once goes straight to its card. Any other answer is a page
  // that says what was found, and never sends the lawyer to a near guess.
  const jump = (response: ServerResponse, typed: string) => {
    const found = findByNumber(build.library, typed);
    if (found.length === 1) {
      response.writeHead(303, { location: openingAt(build, { address: formatAddress(found[0].numbered.address) }, found[0].numbered.address) }).end();
    } else {
      send(response, found.length === 0 ? 404 : 200, "text/html; charset=utf-8", renderJumpAnswer(typed, found, registers));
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

/**
 * Opens the provision a link names: the Reader's page, at its card. A link
 * made by the tool names the identity, which a renumbering never changes, so
 * it still opens the same provision, with a notice of its former number. A
 * link that gives only an address opens today's provision with it, and says
 * so when the number once belonged to another provision (ADR 0003).
 */
function openProvision(build: LibraryBuild, query: URLSearchParams, response: ServerResponse) {
  const link = linkOf(query);
  if (link.identity === undefined && link.address === undefined) {
    send(response, 400, "text/plain; charset=utf-8", "A link to a provision must name its identity or its address.\n");
    return;
  }
  const held = link.identity !== undefined ? heldWithIdentity(build, link.identity) : link.address !== undefined ? heldAt(build, link.address) : undefined;
  // A number no provision holds today, which one held before a renumbering, opens that one, with the notice.
  const opened = held ?? (link.identity === undefined ? openedFormerHolder(build, link.address) : undefined);
  if (!opened) {
    const named = link.identity !== undefined ? `the identity ${link.identity}` : `the address ${link.address}`;
    send(response, 404, "text/plain; charset=utf-8", `No provision with ${named} is in the Library.\n`);
    return;
  }
  response.writeHead(303, { location: openingAt(build, link, opened.numbered.address), "cache-control": "no-store" }).end();
}

/** The provision that held a number no provision holds today, if a renumbering moved one off it. */
function openedFormerHolder(build: LibraryBuild, address: string | undefined) {
  const opened = openedBy(build, { address });
  return opened && "formerHolders" in opened ? opened.formerHolders[0]?.held : undefined;
}

/** Where a link or jump lands: the card, and the link itself when the Reader has a notice to show for it. */
function openingAt(build: LibraryBuild, link: ProvisionLink, address: { bodyOfLaw: string; number: string }): string {
  const anchor = `#${encodeURIComponent(anchorOf(address))}`;
  if (renderOpenedNotice(build, link) === "") return `/${anchor}`;
  const query = new URLSearchParams();
  if (link.identity !== undefined) query.set("identity", link.identity);
  if (link.address !== undefined) query.set("address", link.address);
  return `/?${query.toString().replace(/\+/g, "%20")}${anchor}`;
}

/** What a link names: an identity, an address, or both. */
function linkOf(query: URLSearchParams): ProvisionLink {
  const identity = query.get("identity") || undefined;
  const address = query.get("address") || undefined;
  return { ...(identity !== undefined ? { identity } : {}), ...(address !== undefined ? { address } : {}) };
}

// The size a page is rendered at: readable beside a card, under half a second to render.
const PAGE_RESOLUTION = "110";

/**
 * Renders one page of a body of law's base PDF, /page/<short name>/<page>.png,
 * when the Reader asks for it. It renders only from a PDF whose text is
 * served, and only from bytes that still have the signed fingerprint the
 * build verified. Nothing rendered is stored (ADR 0004).
 */
async function renderOfficialPage(build: LibraryBuild, path: string, response: ServerResponse) {
  try {
    const match = /^\/page\/([^/]+)\/([1-9]\d{0,4})\.png$/.exec(path);
    const report = match ? build.checkReport.bodiesOfLaw.find((r) => r.shortName === match[1] && r.check?.passed) : undefined;
    const pdf = report?.pdf;
    const signed = report?.signed;
    const page = match ? Number(match[2]) : 0;
    if (!pdf || !signed || page > pdf.pages) {
      send(response, 404, "text/plain; charset=utf-8", "No such official page.\n");
      return;
    }
    const bytes = await readFile(pdf.path);
    // The fingerprint the lawyer signed, which the build checked before reading the PDF (ADR 0004).
    if (sha256Of(bytes) !== signed.sha256) {
      send(
        response,
        409,
        "text/plain; charset=utf-8",
        "The base PDF has changed since the Library was built and verified, so no page of it is shown. Start the tool again to check it.\n",
      );
      return;
    }
    const image = await runPoppler("pdftoppm", ["-png", "-r", PAGE_RESOLUTION, "-f", String(page), "-l", String(page), "-singlefile", "-"], bytes);
    send(response, 200, "image/png", image);
  } catch (error) {
    console.error(`Rendering ${path} failed: ${error instanceof Error ? error.message : error}`);
    if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The page could not be rendered.\n");
    else response.destroy();
  }
}

/** What a request asks for, or undefined when its target is not a path at all. */
function targetOf(target: string | undefined): URL | undefined {
  if (!target?.startsWith("/")) return undefined;
  try {
    return new URL(target, "http://localhost");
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
  body: string | Uint8Array,
) {
  response.writeHead(status, {
    "content-type": contentType,
    "content-security-policy": "default-src 'self'",
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  });
  response.end(body);
}
