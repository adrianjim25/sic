// Test place two: opening a suggested case (issue #71, spec #4), on the
// running tool with the invented fixture bodies of law. An agent leaves a
// suggested case through agent access; the lawyer opens it from its card's
// tray, and the tool fetches the opinion's PDF, keeps it, and shows it beside
// the provision. The tool fetches only from the Judiciary's site or
// CourtListener (ADR 0001); here a stand-in on this machine answers for both,
// as the tool is told by LEX_WORKBENCH_OPINION_STAND_IN. Expected values are
// written by hand from the fixture and the spec; a fingerprint is worked out
// here with Node's own SHA-256, never by the tool.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { createServer as createSocketServer } from "node:net";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { cardOf, unescapeHtml, visibleText } from "./cards.ts";
import { inventedPdf, withRevision } from "./opinion-pdf.ts";
import { startTool, type RunningTool } from "./tool.ts";

const FROM_THE_READER = (url: string) => ({ origin: new URL(url).origin, "sec-fetch-site": "same-origin" });

/** An invented opinion, as small as a whole PDF can be. */
const OPINION = inventedPdf("Comunidad Los Huertos v. Junta de Riego, opinión inventada");
const OPINION_SHA256 = createHash("sha256").update(OPINION).digest("hex");

const OPINION_PATH = "/ts/2026/2026tspr41.pdf";
const JUDICIARY_LINK = `https://dts.poderjudicial.pr${OPINION_PATH}`;
const COURTLISTENER_LINK = "https://www.courtlistener.com/opinion/1234567/comunidad-los-huertos-v-junta-de-riego/";

const IDENTITY = "huertos 6 from compilacion-2025";

/** A suggested case as an agent leaves it on huertos 6, linking to the opinion on the Judiciary's site. */
const A_CASE = {
  kind: "case",
  address: "huertos 6",
  agent: "Claude Code",
  case_name: "Comunidad Los Huertos v. Junta de Riego",
  citation: "2026 TSPR 41",
  court: "Tribunal Supremo de Puerto Rico",
  decided: "2026-03-12",
  opinion_link: JUDICIARY_LINK,
  why_it_matters: "Aplica el quórum del artículo 4-A a la revocación de un permiso.",
  citation_check: "CourtListener's citation check found 2026 TSPR 41 and resolved it to this case.",
};

const CANNOT_BE_ACCEPTED = "This suggestion cannot be accepted until its opinion has been seen.";
const NO_LONGER_MATCHES = "The kept copy no longer matches the fingerprint recorded when it was fetched, so it is not shown: it may not be the copy you saw.";

interface StandIn {
  origin: string;
  /** What the stand-in answers for each path; a test may change it between requests. */
  answers: Record<string, Answer>;
  requests: { path: string; headers: IncomingHttpHeaders }[];
}

/** What the stand-in answers for a path: a PDF, a web page, or a PDF sent only once `after` settles. */
type Answer = Buffer | string | { after: Promise<void>; pdf: Buffer };

/** A stand-in for the Judiciary's site and CourtListener, on this machine: what it is given for each path, and 404 to the rest. */
async function standIn(t: TestContext, answers: Record<string, Answer>): Promise<StandIn> {
  const requests: StandIn["requests"] = [];
  const server = createServer((request, response) => {
    requests.push({ path: request.url ?? "", headers: request.headers });
    const answer = answers[request.url ?? ""];
    if (answer === undefined) response.writeHead(404, { "content-type": "text/plain" }).end("No encontrado\n");
    else if (typeof answer === "string") response.writeHead(200, { "content-type": "text/html" }).end(answer);
    else if (Buffer.isBuffer(answer)) response.writeHead(200, { "content-type": "application/pdf" }).end(answer);
    else void answer.after.then(() => response.writeHead(200, { "content-type": "application/pdf" }).end(answer.pdf));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert.ok(typeof address === "object" && address);
  return { origin: `http://127.0.0.1:${address.port}`, answers, requests };
}

async function toolWith(t: TestContext, site: StandIn, library?: string): Promise<{ tool: RunningTool; library: string }> {
  const folder = library ?? (await copyOfFixture());
  const tool = await startTool(folder, { env: { LEX_WORKBENCH_OPINION_STAND_IN: site.origin } });
  t.after(() => tool.stop());
  return { tool, library: folder };
}

/** Leaves a suggested case through agent access, as Claude Code does. */
async function suggest(tool: RunningTool, t: TestContext, changes: Record<string, string> = {}): Promise<void> {
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => client.close());
  const result = await client.callTool({ name: "leave_suggestion", arguments: { ...A_CASE, ...changes } });
  assert.notEqual(result.isError, true, JSON.stringify(result.content));
}

async function readerPage(tool: RunningTool, path = "/"): Promise<string> {
  const response = await fetch(new URL(path, tool.url));
  assert.equal(response.status, 200);
  return response.text();
}

/** A card's tray of suggestions: whether it is open, and what it holds, as HTML and as visible text. */
function trayOf(card: string): { open: boolean; detail: string; html: string } {
  // The tray holds details of its own, so it is read up to the end of its list.
  const match = /<details\b([^>]*)class="suggestions"([^>]*)>\s*<summary\b[^>]*>[\s\S]*?<\/summary>([\s\S]*?<\/ul>)\s*<\/details>/.exec(card);
  assert.ok(match, "the card has a tray of suggestions");
  return { open: /\bopen\b/.test(`${match[1]}${match[2]}`), detail: visibleText(match[3]), html: match[3] };
}

/** A suggested case's form in a tray, the one that opens it or the one that dismisses it (#70): its action and its hidden fields. */
function openFormIn(tray: string, kind: "open-suggestion" | "dismiss-suggestion" = "open-suggestion"): { action: string; fields: URLSearchParams } {
  const form = new RegExp(`<form\\b[^>]*class="${kind}"[^>]*>([\\s\\S]*?)<\\/form>`).exec(tray);
  assert.ok(form, `the suggestion has a form of class ${kind}`);
  assert.match(form[0], /method="post"/);
  const action = /action="([^"]*)"/.exec(form[0])?.[1];
  assert.ok(action);
  const fields = new URLSearchParams();
  for (const [input] of form[1].matchAll(/<input\b[^>]*type="hidden"[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(input)?.[1];
    if (name !== undefined) fields.set(name, unescapeHtml(/value="([^"]*)"/.exec(input)?.[1] ?? ""));
  }
  return { action: unescapeHtml(action), fields };
}

/** Opens the suggested case on huertos 6 as the lawyer does, from its tray, with the headers a browser sends from the Reader's page. */
async function open(tool: RunningTool, headers: Record<string, string> = FROM_THE_READER(tool.url)): Promise<Response> {
  const form = openFormIn(trayOf(cardOf(await readerPage(tool), "huertos 6")).html);
  return fetch(new URL(form.action, tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
    body: form.fields,
    redirect: "manual",
  });
}

/** The suggested cases in a body of law's suggestions file, as written. */
async function storedCases(library: string): Promise<Record<string, unknown>[]> {
  return (JSON.parse(await readFile(join(library, "suggestions", "huertos.json"), "utf8")) as { cases: Record<string, unknown>[] }).cases;
}

function todayHere(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

test("opening a suggested case fetches its PDF from the Judiciary's site, shows it beside the provision, and records the copy's address, date and fingerprint", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(tool, t);
  assert.equal(site.requests.length, 0, "leaving a suggestion fetches nothing");

  // Before it is opened, the tray says what opening does.
  const before = trayOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(before.detail.includes("Opening fetches the opinion's PDF from the link above and keeps it here with this suggestion. Only the opinion's address is sent."), before.detail);

  const response = await open(tool);
  assert.equal(response.status, 303);
  const location = response.headers.get("location") ?? "";
  assert.equal(location, `/?shown=${OPINION_SHA256}#huertos-6`);

  // Only the opinion's address went out: one request, for that path, carrying nothing about the lawyer.
  assert.deepEqual(site.requests.map((r) => r.path), [OPINION_PATH]);
  for (const header of ["cookie", "referer", "origin", "authorization"]) assert.equal(site.requests[0].headers[header], undefined, header);

  // Shown beside the provision: the tray is open, and so is the copy, in the Reader's own page.
  const card = cardOf(await readerPage(tool, location), "huertos 6");
  const tray = trayOf(card);
  assert.equal(tray.open, true, "the tray that holds the opened suggestion is open");
  assert.ok(tray.detail.includes(`Kept copy fetched on ${todayHere()} from ${JUDICIARY_LINK} , with the fingerprint ${OPINION_SHA256} .`), tray.detail);
  assert.match(tray.html, new RegExp(`<details class="kept-copy" open>[\\s\\S]*?<iframe\\b[^>]*src="/opinion/${OPINION_SHA256}\\.pdf"`), "the PDF just fetched is shown");
  assert.match(tray.html, new RegExp(`<a\\b[^>]*href="/opinion/${OPINION_SHA256}\\.pdf"[^>]*>Open the kept copy</a>`));
  assert.ok(tray.detail.includes("An agent's suggestion, unchecked."), "still the agent's suggestion");
  const pinned = /<div class="pinned-cases addition"[^>]*>([\s\S]*?)<details class="pin-case-form">/.exec(card)?.[1] ?? "";
  assert.ok(!pinned.includes("2026 TSPR 41"), "opening does not pin it");

  // The copy itself is served while the suggestion waits, inside the Reader's own page only.
  const copy = await fetch(new URL(`/opinion/${OPINION_SHA256}.pdf`, tool.url));
  assert.equal(copy.status, 200);
  assert.equal(copy.headers.get("content-type"), "application/pdf");
  assert.match(copy.headers.get("content-security-policy") ?? "", /frame-ancestors 'self'/);
  assert.deepEqual(Buffer.from(await copy.arrayBuffer()), OPINION);

  // Kept beside the additions, named by its fingerprint, and recorded on the suggestion.
  assert.deepEqual(await readFile(join(library, "additions", "opinions", `${OPINION_SHA256}.pdf`)), OPINION);
  const [stored] = await storedCases(library);
  assert.deepEqual(stored.keptCopy, { from: JUDICIARY_LINK, fetchedOn: todayHere(), sha256: OPINION_SHA256 });
  assert.equal(stored.noCopyBecause, undefined);
  assert.equal(stored.link, JUDICIARY_LINK, "the agent's link stays as the agent gave it");
  await assert.rejects(readFile(join(library, "additions", "huertos.json")), "nothing is written to the additions file");

  // A tool started again still shows it.
  await tool.stop();
  const again = await startTool(library, { env: { LEX_WORKBENCH_OPINION_STAND_IN: site.origin } });
  t.after(() => again.stop());
  assert.match(trayOf(cardOf(await readerPage(again), "huertos 6")).html, /Open the kept copy/);
  assert.equal(site.requests.length, 1);
});

test("opening a suggested case again shows the kept copy without fetching it a second time", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool } = await toolWith(t, site);
  await suggest(tool, t);
  assert.equal((await open(tool)).status, 303);

  // Once its copy is kept, the tray shows the copy instead of the button; the same request sent again from an older page fetches nothing.
  const tray = trayOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.equal(tray.open, false, "an ordinary page keeps the tray collapsed");
  assert.doesNotMatch(tray.html, /<button\b[^>]*>Open the opinion<\/button>/);
  const response = await fetch(new URL("/suggestions/open", tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...FROM_THE_READER(tool.url) },
    body: new URLSearchParams({ identity: IDENTITY, citation: "2026 tspr 41" }),
    redirect: "manual",
  });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), `/?shown=${OPINION_SHA256}#huertos-6`);
  assert.equal(site.requests.length, 1, "fetched once only");
});

test("when the site cannot supply the PDF, the tray says so with the reason and that the suggestion cannot be accepted unseen, and the lawyer can try again", async (t) => {
  // The stand-in answers 404 to every path, as the Judiciary's site does for an opinion it has moved.
  const answers: Record<string, Answer> = {};
  const site = await standIn(t, answers);
  const { tool, library } = await toolWith(t, site);
  await suggest(tool, t);

  const response = await open(tool);
  assert.equal(response.status, 502);
  const answer = visibleText(await response.text());
  assert.ok(answer.includes(`The opinion's PDF could not be fetched: the site answered 404 Not Found. ${CANNOT_BE_ACCEPTED}`), answer);
  assert.ok(answer.includes("Back to the card"), answer);
  assert.deepEqual(site.requests.map((r) => r.path), [OPINION_PATH]);

  const tray = trayOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(
    tray.detail.includes(
      `The opinion's PDF could not be fetched: the site answered 404 Not Found. ${CANNOT_BE_ACCEPTED} Try again, dismiss it, or read the opinion elsewhere and pin the case by hand.`,
    ),
    tray.detail,
  );
  assert.match(tray.html, /<button\b[^>]*>Try again<\/button>/);
  assert.match(tray.html, /<form\b[^>]*class="dismiss-suggestion"/, "it can be dismissed instead");
  assert.doesNotMatch(tray.html, /Open the kept copy|<iframe/);
  const [stored] = await storedCases(library);
  assert.equal(stored.noCopyBecause, "the site answered 404 Not Found.");
  assert.equal(stored.keptCopy, undefined);
  await assert.rejects(readdir(join(library, "additions", "opinions")), "no copy is kept");

  // The site has the opinion now: trying again fetches and keeps it, and the reason is gone.
  answers[OPINION_PATH] = OPINION;
  const retried = await open(tool);
  assert.equal(retried.headers.get("location"), `/?shown=${OPINION_SHA256}#huertos-6`);
  const [kept] = await storedCases(library);
  assert.deepEqual(kept.keptCopy, { from: JUDICIARY_LINK, fetchedOn: todayHere(), sha256: OPINION_SHA256 });
  assert.equal(kept.noCopyBecause, undefined);
  assert.ok(!trayOf(cardOf(await readerPage(tool), "huertos 6")).detail.includes(CANNOT_BE_ACCEPTED));
});

test("a suggested case whose link leads to a web page and not to a PDF says plainly that no opinion file was fetched", async (t) => {
  // An older opinion cited only to P.R. Dec. may have no PDF on CourtListener: the agent can link only to the case's page.
  const site = await standIn(t, { "/opinion/1234567/comunidad-los-huertos-v-junta-de-riego/": "<!doctype html><title>CourtListener</title>" });
  const { tool, library } = await toolWith(t, site);
  await suggest(tool, t, { opinion_link: COURTLISTENER_LINK });

  assert.equal((await open(tool)).status, 502);
  const tray = trayOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(
    tray.detail.includes(
      `The opinion's PDF could not be fetched: what the site sent is not a PDF, so there is no opinion file at that address: it may be a page about the case, not the opinion itself. ${CANNOT_BE_ACCEPTED}`,
    ),
    tray.detail,
  );
  await assert.rejects(readdir(join(library, "additions", "opinions")), "nothing is kept");
});

test("a suggestion whose link is on any other host, written into the file by hand, is not fetched", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const library = await copyOfFixture();
  await mkdir(join(library, "suggestions"));
  const elsewhere = [`https://evil.example${OPINION_PATH}`, `https://dts.poderjudicial.pr.evil.example${OPINION_PATH}`, `${site.origin}${OPINION_PATH}`];
  for (const link of elsewhere) {
    const written = {
      cases: [
        {
          identity: IDENTITY,
          addressAtTheTime: "huertos 6",
          name: A_CASE.case_name,
          citation: A_CASE.citation,
          court: A_CASE.court,
          decided: A_CASE.decided,
          link,
          whyItMatters: A_CASE.why_it_matters,
          citationCheck: A_CASE.citation_check,
          agent: A_CASE.agent,
          leftAt: "2026-11-28T14:05:00.000Z",
        },
      ],
    };
    await writeFile(join(library, "suggestions", "huertos.json"), `${JSON.stringify(written, null, 2)}\n`);
    const tool = await startTool(library, { env: { LEX_WORKBENCH_OPINION_STAND_IN: site.origin } });
    t.after(() => tool.stop());

    // The file is reported, and the suggestion is neither shown nor opened.
    assert.match(tool.output(), /The suggestions file for huertos could not be read: case 1 in "cases" cannot be read: The link to the opinion must be an https address on courtlistener\.com or poderjudicial\.pr\./);
    assert.doesNotMatch(cardOf(await readerPage(tool), "huertos 6"), /class="suggestions"/);
    const response = await fetch(new URL("/suggestions/open", tool.url), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", ...FROM_THE_READER(tool.url) },
      body: new URLSearchParams({ identity: IDENTITY, citation: A_CASE.citation }),
      redirect: "manual",
    });
    assert.equal(response.status, 404, link);
    assert.match(visibleText(await response.text()), /No suggestion of 2026 TSPR 41 waits on huertos 6\. Nothing was fetched\./);
    await tool.stop();
  }
  assert.equal(site.requests.length, 0, "nothing was fetched");
});

test("a suggestion whose link is changed by hand to another host while the tool runs is not fetched", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(tool, t);
  const page = await readerPage(tool);
  const file = join(library, "suggestions", "huertos.json");
  await writeFile(file, (await readFile(file, "utf8")).replace(JUDICIARY_LINK, `https://evil.example${OPINION_PATH}`));

  // The open button on the page shown before the change is pressed: the file is read again, and its link refused.
  const form = openFormIn(trayOf(cardOf(page, "huertos 6")).html);
  const response = await fetch(new URL(form.action, tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...FROM_THE_READER(tool.url) },
    body: form.fields,
    redirect: "manual",
  });
  assert.equal(response.status, 404);
  assert.match(visibleText(await response.text()), /No suggestion of 2026 TSPR 41 waits on huertos 6\. Nothing was fetched\./);
  assert.equal(site.requests.length, 0, "nothing was fetched");
  assert.match(await readerPage(tool), /The agents' suggestions file for this body of law could not be read/);
});

test("a kept copy changed on disk is not shown, and the Reader says it no longer matches its fingerprint", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(tool, t);
  await open(tool);
  const kept = join(library, "additions", "opinions", `${OPINION_SHA256}.pdf`);
  await writeFile(kept, Buffer.from("%PDF-1.4\n% otra opinión, puesta en su lugar\n%%EOF\n", "latin1"));

  const tray = trayOf(cardOf(await readerPage(tool, `/?shown=${OPINION_SHA256}`), "huertos 6"));
  assert.ok(tray.detail.includes(`${NO_LONGER_MATCHES} Restore it from git. The link above still opens the opinion on its site. ${CANNOT_BE_ACCEPTED}`), tray.detail);
  assert.doesNotMatch(tray.html, /Open the kept copy|<iframe/);
  const opened = await fetch(new URL(`/opinion/${OPINION_SHA256}.pdf`, tool.url));
  assert.equal(opened.status, 409);
  assert.match(await opened.text(), /no longer matches the fingerprint recorded when it was fetched/);

  // Opening it again does not fetch a replacement over the copy the lawyer saw.
  await fetch(new URL("/suggestions/open", tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...FROM_THE_READER(tool.url) },
    body: new URLSearchParams({ identity: IDENTITY, citation: A_CASE.citation }),
    redirect: "manual",
  });
  assert.equal(site.requests.length, 1);

  // Started again, the tool says so at once.
  await tool.stop();
  const again = await startTool(library, { env: { LEX_WORKBENCH_OPINION_STAND_IN: site.origin } });
  t.after(() => again.stop());
  assert.match(again.output(), new RegExp(`The kept copy of an opinion, ${OPINION_SHA256}\\.pdf, no longer matches its fingerprint\\.`));

  // Put back as it was, it is shown again.
  await writeFile(kept, OPINION);
  assert.match(trayOf(cardOf(await readerPage(again), "huertos 6")).html, /Open the kept copy/);
});

test("a kept copy is served only while a pending suggestion or a pinned case names it", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(tool, t);
  await open(tool);
  assert.equal((await fetch(new URL(`/opinion/${OPINION_SHA256}.pdf`, tool.url))).status, 200);

  // The suggestion is taken out of the file by hand: the copy stays on disk, and is no longer served.
  await writeFile(join(library, "suggestions", "huertos.json"), `${JSON.stringify({ cases: [] })}\n`);
  await readerPage(tool);
  const response = await fetch(new URL(`/opinion/${OPINION_SHA256}.pdf`, tool.url));
  assert.equal(response.status, 404);
  assert.equal(await response.text(), "No pinned case or suggestion keeps that copy.\n");
  assert.deepEqual(await readFile(join(library, "additions", "opinions", `${OPINION_SHA256}.pdf`)), OPINION);
});

test("an open request that does not come from the Reader's pages, or comes from another origin, is refused and fetches nothing", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(tool, t);
  const before = await readFile(join(library, "suggestions", "huertos.json"), "utf8");

  const refused: Record<string, string>[] = [
    {},
    { origin: "https://evil.example" },
    { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
    { origin: new URL(tool.url).origin, "sec-fetch-site": "cross-site" },
    { origin: `http://localhost:${new URL(tool.url).port}`, "sec-fetch-site": "same-site" },
  ];
  for (const headers of refused) {
    const response = await open(tool, headers);
    assert.equal(response.status, 403, JSON.stringify(headers));
    assert.equal(await response.text(), "Writing is refused unless it comes from the Reader's own pages. Nothing was fetched.\n");
  }
  // Only by POST.
  assert.equal((await fetch(new URL("/suggestions/open", tool.url))).status, 405);

  assert.equal(site.requests.length, 0, "nothing was fetched");
  assert.equal(await readFile(join(library, "suggestions", "huertos.json"), "utf8"), before, "the suggestions file is unchanged");
  await assert.rejects(readdir(join(library, "additions", "opinions")), "nothing is kept");
});


test("a PDF that arrives without its end, though the answer is complete, is not kept: the tray says why, and the lawyer can try again", async (t) => {
  // The site answers with a complete HTTP response whose file stops partway: it starts as a PDF and has no end-of-file mark.
  const answers: Record<string, Answer> = { [OPINION_PATH]: Buffer.from("%PDF-1.7\ntruncated", "latin1") };
  const site = await standIn(t, answers);
  const { tool, library } = await toolWith(t, site);
  await suggest(tool, t);

  assert.equal((await open(tool)).status, 502);
  const tray = trayOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(
    tray.detail.includes(`The opinion's PDF could not be fetched: the file the site sent is not a whole PDF: its end is missing or cut short. ${CANNOT_BE_ACCEPTED}`),
    tray.detail,
  );
  assert.match(tray.html, /<button\b[^>]*>Try again<\/button>/);
  await assert.rejects(readdir(join(library, "additions", "opinions")), "nothing is kept");
  assert.equal((await storedCases(library))[0].keptCopy, undefined);

  // A whole PDF may have a little after its end-of-file mark, such as a line break: it is kept.
  answers[OPINION_PATH] = Buffer.concat([OPINION, Buffer.from("\r\n\n", "latin1")]);
  assert.match((await open(tool)).headers.get("location") ?? "", /^\/\?shown=[0-9a-f]{64}#huertos-6$/);
});

test("an answer that ends before the length it announced is not kept, and the tray says it was cut short", async (t) => {
  // A raw stand-in announces 1000 bytes, sends fewer, and closes the connection.
  const requests: string[] = [];
  const server = createSocketServer((socket) => {
    socket.once("data", (data) => {
      requests.push(String(data).split(" ")[1] ?? "");
      socket.end("HTTP/1.1 200 OK\r\nContent-Type: application/pdf\r\nContent-Length: 1000\r\nConnection: close\r\n\r\n%PDF-1.7\n% cortado\n%%EOF\n");
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert.ok(typeof address === "object" && address);
  const site: StandIn = { origin: `http://127.0.0.1:${address.port}`, answers: {}, requests: [] };
  const { tool, library } = await toolWith(t, site);
  await suggest(tool, t);

  assert.equal((await open(tool)).status, 502);
  assert.deepEqual(requests, [OPINION_PATH]);
  const tray = trayOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(
    tray.detail.includes(`The opinion's PDF could not be fetched: the site's answer was cut short: fewer bytes arrived than it said it would send. ${CANNOT_BE_ACCEPTED}`),
    tray.detail,
  );
  await assert.rejects(readdir(join(library, "additions", "opinions")), "nothing is kept");
});

test("a fetch that ends after the suggestion's link was corrected by hand is not attached to it, and the next open fetches the corrected link", async (t) => {
  let release = () => {};
  const after = new Promise<void>((resolve) => (release = resolve));
  const CORRECTED_PATH = "/ts/2026/2026tspr41-corregida.pdf";
  const CORRECTED = inventedPdf("la opinión corregida");
  const CORRECTED_SHA256 = createHash("sha256").update(CORRECTED).digest("hex");
  const site = await standIn(t, { [OPINION_PATH]: { after, pdf: OPINION }, [CORRECTED_PATH]: CORRECTED });
  const { tool, library } = await toolWith(t, site);
  await suggest(tool, t);

  // The lawyer opens it; while the site is slow to answer, the link is corrected by hand in the suggestions file.
  const opening = open(tool);
  while (site.requests.length === 0) await new Promise((resolve) => setTimeout(resolve, 10));
  const file = join(library, "suggestions", "huertos.json");
  await writeFile(file, (await readFile(file, "utf8")).replace(JUDICIARY_LINK, `https://dts.poderjudicial.pr${CORRECTED_PATH}`));
  release();

  const response = await opening;
  assert.equal(response.status, 409);
  assert.match(visibleText(await response.text()), /The suggestion of 2026 TSPR 41 was changed while its opinion was being fetched, so what was fetched is not recorded on it\. Open it again\./);
  const [stale] = await storedCases(library);
  assert.equal(stale.keptCopy, undefined, "the old document is not attached to the corrected suggestion");
  assert.deepEqual(await readdir(join(library, "additions", "opinions")).catch(() => []), [], "nothing fetched for it is left on disk");
  assert.equal(stale.noCopyBecause, undefined);
  assert.equal((await fetch(new URL(`/opinion/${OPINION_SHA256}.pdf`, tool.url))).status, 404, "the stale copy is not served");

  // Opened again, it fetches the corrected link.
  const again = await open(tool);
  assert.equal(again.headers.get("location"), `/?shown=${CORRECTED_SHA256}#huertos-6`);
  assert.deepEqual(site.requests.map((r) => r.path), [OPINION_PATH, CORRECTED_PATH]);
  const [kept] = await storedCases(library);
  assert.deepEqual(kept.keptCopy, { from: `https://dts.poderjudicial.pr${CORRECTED_PATH}`, fetchedOn: todayHere(), sha256: CORRECTED_SHA256 });
  assert.deepEqual(await readdir(join(library, "additions", "opinions")), [`${CORRECTED_SHA256}.pdf`], "only the copy recorded is kept");
});

test("a PDF is kept only when its last revision ends whole: its last startxref leads to a cross-reference section, then %%EOF", async (t) => {
  const answers: Record<string, Answer> = {};
  const site = await standIn(t, answers);
  const { tool, library } = await toolWith(t, site);

  const twoRevisions = withRevision(withRevision(inventedPdf("una opinión revisada dos veces"), "table"), "stream");
  const lastSection = twoRevisions.lastIndexOf("2 0 obj");
  const cases: { what: string; pdf: Buffer; kept: boolean }[] = [
    { what: "several revisions, the last with a cross-reference stream", pdf: twoRevisions, kept: true },
    { what: "a revision with a cross-reference table", pdf: withRevision(inventedPdf("una opinión revisada"), "table"), kept: true },
    { what: "spaces, line breaks and NUL bytes after %%EOF", pdf: Buffer.concat([inventedPdf("una opinión con espacio al final"), Buffer.from(" \r\n\0\0\n", "latin1")]), kept: true },
    { what: "its last revision cut off in its cross-reference section", pdf: twoRevisions.subarray(0, lastSection + 20), kept: false },
    { what: "its last %%EOF missing", pdf: twoRevisions.subarray(0, twoRevisions.lastIndexOf("%%EOF")), kept: false },
    { what: "its last startxref leading to no cross-reference section", pdf: Buffer.from(twoRevisions.toString("latin1").replace(/startxref\n\d+\n%%EOF\n$/, "startxref\n5\n%%EOF\n"), "latin1"), kept: false },
    { what: "its last startxref leading past its end", pdf: Buffer.from(twoRevisions.toString("latin1").replace(/startxref\n\d+\n%%EOF\n$/, "startxref\n999999\n%%EOF\n"), "latin1"), kept: false },
  ];
  for (const [i, { what, pdf, kept }] of cases.entries()) {
    const path = `/ts/2026/2026tspr${50 + i}.pdf`;
    answers[path] = pdf;
    const citation = `2026 TSPR ${50 + i}`;
    await suggest(tool, t, { citation, opinion_link: `https://dts.poderjudicial.pr${path}` });
    const response = await fetch(new URL("/suggestions/open", tool.url), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", ...FROM_THE_READER(tool.url) },
      body: new URLSearchParams({ identity: IDENTITY, citation }),
      redirect: "manual",
    });
    const stored = (await storedCases(library)).find((c) => c.citation === citation);
    if (kept) {
      const sha256 = createHash("sha256").update(pdf).digest("hex");
      assert.equal(response.headers.get("location"), `/?shown=${sha256}#huertos-6`, what);
      assert.deepEqual(await readFile(join(library, "additions", "opinions", `${sha256}.pdf`)), pdf, what);
    } else {
      assert.equal(response.status, 502, what);
      assert.equal(stored?.noCopyBecause, "the file the site sent is not a whole PDF: its end is missing or cut short.", what);
      assert.equal(stored?.keptCopy, undefined, what);
    }
  }
  assert.equal((await readdir(join(library, "additions", "opinions"))).length, 3, "only the three whole PDFs are kept");
});

/** Dismisses the suggested case on huertos 6 from its tray, as the lawyer does (#70), using the form on `page`. */
async function dismiss(tool: RunningTool, page: string): Promise<Response> {
  const form = openFormIn(trayOf(cardOf(page, "huertos 6")).html, "dismiss-suggestion");
  return fetch(new URL(form.action, tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...FROM_THE_READER(tool.url) },
    body: form.fields,
    redirect: "manual",
  });
}

test("a suggestion whose copy is kept can still be dismissed: its copy is no longer served, and opening it does not bring it back", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(tool, t);
  await open(tool);

  assert.equal((await dismiss(tool, await readerPage(tool))).status, 303);
  assert.doesNotMatch(cardOf(await readerPage(tool), "huertos 6"), /class="suggestions"/, "the tray is gone, and with it the open button");
  const [dismissed] = await storedCases(library);
  assert.deepEqual(dismissed.decision, { made: "dismissed", on: todayHere() });
  assert.deepEqual(dismissed.keptCopy, { from: JUDICIARY_LINK, fetchedOn: todayHere(), sha256: OPINION_SHA256 }, "the record of what was seen stays in the file");
  assert.equal((await fetch(new URL(`/opinion/${OPINION_SHA256}.pdf`, tool.url))).status, 404, "no waiting suggestion names the copy");

  // An open button on a page shown before the dismissal is refused, and fetches nothing.
  const before = await readFile(join(library, "suggestions", "huertos.json"), "utf8");
  const response = await fetch(new URL("/suggestions/open", tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...FROM_THE_READER(tool.url) },
    body: new URLSearchParams({ identity: IDENTITY, citation: A_CASE.citation }),
    redirect: "manual",
  });
  assert.equal(response.status, 404);
  assert.equal(site.requests.length, 1);
  assert.equal(await readFile(join(library, "suggestions", "huertos.json"), "utf8"), before, "still dismissed, nothing changed");
});

test("a suggestion dismissed while its opinion is being fetched stays dismissed, and nothing fetched for it is kept", async (t) => {
  let release = () => {};
  const after = new Promise<void>((resolve) => (release = resolve));
  const site = await standIn(t, { [OPINION_PATH]: { after, pdf: OPINION } });
  const { tool, library } = await toolWith(t, site);
  await suggest(tool, t);
  const page = await readerPage(tool);

  const opening = open(tool);
  while (site.requests.length === 0) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal((await dismiss(tool, page)).status, 303, "it can be dismissed while the site is answering");
  release();

  const response = await opening;
  assert.equal(response.status, 409);
  assert.match(visibleText(await response.text()), new RegExp(`The suggestion of 2026 TSPR 41 was dismissed on ${todayHere()} while its opinion was being fetched, so what was fetched is not recorded on it\\.`));
  const [stored] = await storedCases(library);
  assert.deepEqual(stored.decision, { made: "dismissed", on: todayHere() });
  assert.equal(stored.keptCopy, undefined);
  assert.equal(stored.noCopyBecause, undefined);
  assert.deepEqual(await readdir(join(library, "additions", "opinions")).catch(() => []), [], "nothing fetched for it is left on disk");
  assert.doesNotMatch(cardOf(await readerPage(tool), "huertos 6"), /class="suggestions"/);
});
