// Test place two: pinned cases with the kept opinion PDF (issue #24), on the
// running tool with the invented fixture bodies of law. The tool fetches an
// opinion's PDF only from the Judiciary's site or CourtListener (ADR 0001);
// here a stand-in on this machine answers for both, as the tool is told by
// LEX_WORKBENCH_OPINION_STAND_IN. Expected values are written by hand from the
// fixture and the spec; a fingerprint is worked out here with Node's own
// SHA-256, never by the tool.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { mkdir, readFile, rm, truncate, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { cardOf, unescapeHtml, visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const FROM_THE_READER = (url: string) => ({ origin: new URL(url).origin, "sec-fetch-site": "same-origin" });

/** An invented opinion, as small as a PDF can be and still start like one. */
const OPINION = Buffer.from("%PDF-1.4\n% Comunidad Los Huertos v. Junta de Riego, opinión inventada\n%%EOF\n", "latin1");
const OPINION_SHA256 = createHash("sha256").update(OPINION).digest("hex");

const JUDICIARY_LINK = "https://dts.poderjudicial.pr/ts/2026/2026tspr41.pdf";
const COURTLISTENER_LINK = "https://www.courtlistener.com/opinion/1234567/comunidad-los-huertos-v-junta-de-riego/";

const THE_CASE = {
  name: "Comunidad Los Huertos v. Junta de Riego",
  citation: "2026 TSPR 41",
  court: "Tribunal Supremo de Puerto Rico",
  decided: "2026-03-12",
  courtListener: COURTLISTENER_LINK,
  judiciary: JUDICIARY_LINK,
  holds: "La revocación de un permiso exige el quórum del artículo 4-A.",
};

const NOT_VOUCHED_FOR = "The tool does not know whether this case is still good law, or whether the court has corrected the opinion since this copy was kept.";

interface StandIn {
  origin: string;
  requests: { path: string; headers: IncomingHttpHeaders }[];
}

/** A stand-in for the Judiciary's site and CourtListener, on this machine, answering each path it is given and 404 to the rest. */
async function standIn(t: TestContext, answers: Record<string, Buffer | { redirect: string }>): Promise<StandIn> {
  const requests: StandIn["requests"] = [];
  const server = createServer((request, response) => {
    requests.push({ path: request.url ?? "", headers: request.headers });
    const answer = answers[request.url ?? ""];
    if (answer === undefined) response.writeHead(404, { "content-type": "text/plain" }).end("No encontrado\n");
    else if ("redirect" in answer) response.writeHead(302, { location: answer.redirect }).end();
    else response.writeHead(200, { "content-type": "application/pdf" }).end(answer);
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert.ok(typeof address === "object" && address);
  return { origin: `http://127.0.0.1:${address.port}`, requests };
}

async function toolWith(t: TestContext, site: StandIn, library?: string): Promise<{ tool: RunningTool; library: string }> {
  const folder = library ?? (await copyOfFixture());
  const tool = await startTool(folder, { env: { LEX_WORKBENCH_OPINION_STAND_IN: site.origin } });
  t.after(() => tool.stop());
  return { tool, library: folder };
}

async function readerPage(tool: RunningTool, path = "/"): Promise<string> {
  return (await fetch(new URL(path, tool.url))).text();
}

/** The form that pins a case on a card: its action and its hidden fields. */
function pinFormOn(card: string): { action: string; fields: URLSearchParams } {
  const form = /<form\b[^>]*class="pin-case"[^>]*>([\s\S]*?)<\/form>/.exec(card);
  assert.ok(form, "the card has a form that pins a case");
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

/** Pins a case on a card as the lawyer does, filling the form with what is typed. */
async function pin(tool: RunningTool, address: string, typed: Record<string, string>): Promise<Response> {
  const form = pinFormOn(cardOf(await readerPage(tool), address));
  const body = new URLSearchParams(form.fields);
  for (const [name, value] of Object.entries(typed)) body.set(name, value);
  return fetch(new URL(form.action, tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...FROM_THE_READER(tool.url) },
    body,
    redirect: "manual",
  });
}

/** The pinned cases on a card, as visible text, or "" when there are none. */
function pinnedOf(card: string): string {
  const block = /<div\b[^>]*class="pinned-cases[^"]*"[^>]*>([\s\S]*?)<details class="pin-case-form">/.exec(card)?.[1];
  return block === undefined ? "" : visibleText(block);
}

function todayHere(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

test("pinning a case fetches its PDF from the Judiciary's site, shows it beside the provision, and keeps it with its address, date and fingerprint", async (t) => {
  const site = await standIn(t, { "/ts/2026/2026tspr41.pdf": OPINION });
  const { tool, library } = await toolWith(t, site);

  const response = await pin(tool, "huertos 6", THE_CASE);
  assert.equal(response.status, 303);
  const location = response.headers.get("location") ?? "";
  assert.equal(location, `/?shown=${OPINION_SHA256}#huertos-6`);

  // Only the opinion's address went out: one request, for that path, carrying nothing about the lawyer.
  assert.deepEqual(site.requests.map((r) => r.path), ["/ts/2026/2026tspr41.pdf"]);
  for (const header of ["cookie", "referer", "origin", "authorization"]) assert.equal(site.requests[0].headers[header], undefined, header);

  const card = cardOf(await readerPage(tool, location), "huertos 6");
  const pinned = pinnedOf(card);
  for (const shown of ["Comunidad Los Huertos v. Junta de Riego", "2026 TSPR 41", "Tribunal Supremo de Puerto Rico", "2026-03-12", THE_CASE.holds, NOT_VOUCHED_FOR]) {
    assert.ok(pinned.includes(shown), `${shown} in: ${pinned}`);
  }
  assert.ok(pinned.includes(`Kept copy fetched on ${todayHere()} from ${JUDICIARY_LINK} , with the fingerprint ${OPINION_SHA256} .`), pinned);
  assert.match(card, new RegExp(`<a\\b[^>]*href="${COURTLISTENER_LINK}"[^>]*>CourtListener</a>`));
  assert.match(card, new RegExp(`<a\\b[^>]*href="${JUDICIARY_LINK}"[^>]*>The Judiciary's copy</a>`));
  assert.match(card, new RegExp(`<a\\b[^>]*href="/opinion/${OPINION_SHA256}\\.pdf"[^>]*>Open the kept copy</a>`), "the kept copy opens in one click");
  assert.match(card, new RegExp(`<details class="kept-copy" open>[\\s\\S]*?<iframe\\b[^>]*src="/opinion/${OPINION_SHA256}\\.pdf"`), "the PDF just fetched is shown beside the provision");
  assert.match(card, /<div\b[^>]*class="pinned-cases addition"[^>]*data-whose="lawyer"/);
  assert.ok(card.indexOf('class="pinned-cases') < card.indexOf('<div class="text">'), "the pinned case is above the provision's words");
  assert.doesNotMatch(cardOf(await readerPage(tool), "huertos 6"), /<details class="kept-copy" open>/, "the Reader's own page keeps the copy closed until asked");

  const opened = await fetch(new URL(`/opinion/${OPINION_SHA256}.pdf`, tool.url));
  assert.equal(opened.status, 200);
  assert.equal(opened.headers.get("content-type"), "application/pdf");
  assert.deepEqual(Buffer.from(await opened.arrayBuffer()), OPINION);

  const stored = JSON.parse(await readFile(join(library, "additions", "huertos.json"), "utf8")) as { pinnedCases: unknown };
  assert.deepEqual(stored.pinnedCases, [
    {
      identity: "huertos 6 from compilacion-2025",
      addressAtTheTime: "huertos 6",
      ...THE_CASE,
      pinnedOn: todayHere(),
      keptCopy: { from: JUDICIARY_LINK, fetchedOn: todayHere(), sha256: OPINION_SHA256 },
    },
  ]);
  assert.deepEqual(await readFile(join(library, "additions", "opinions", `${OPINION_SHA256}.pdf`)), OPINION, "the PDF is kept in the repository, beside the additions");
});

test("when the site cannot supply the PDF, the case is kept with its links only and says that no copy is kept", async (t) => {
  // The stand-in answers 404 to every path, as the Judiciary's site does for an opinion it has moved.
  const site = await standIn(t, {});
  const { tool, library } = await toolWith(t, site);

  const response = await pin(tool, "huertos 6", THE_CASE);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/#huertos-6");
  assert.deepEqual(site.requests.map((r) => r.path), ["/ts/2026/2026tspr41.pdf"]);

  const card = cardOf(await readerPage(tool), "huertos 6");
  const pinned = pinnedOf(card);
  assert.ok(pinned.includes("No copy of the opinion is kept; this case has its links only. The opinion's PDF could not be fetched: the site answered 404 Not Found."), pinned);
  assert.ok(pinned.includes("2026 TSPR 41") && pinned.includes(NOT_VOUCHED_FOR), pinned);
  assert.match(card, new RegExp(`<a\\b[^>]*href="${JUDICIARY_LINK}"[^>]*>The Judiciary's copy</a>`));
  assert.doesNotMatch(card, /Open the kept copy/);

  const stored = JSON.parse(await readFile(join(library, "additions", "huertos.json"), "utf8")) as { pinnedCases: unknown };
  assert.deepEqual(stored.pinnedCases, [
    {
      identity: "huertos 6 from compilacion-2025",
      addressAtTheTime: "huertos 6",
      ...THE_CASE,
      pinnedOn: todayHere(),
      keptCopy: null,
      noCopyBecause: "the site answered 404 Not Found.",
    },
  ]);
  await assert.rejects(readFile(join(library, "additions", "opinions")), "no copy is kept");
});

test("a PDF that arrives without its end is not kept: the case is kept with its links only, and says why", async (t) => {
  const site = await standIn(t, { "/ts/2026/2026tspr41.pdf": Buffer.from("%PDF-1.7\ntruncated", "latin1") });
  const { tool, library } = await toolWith(t, site);

  const response = await pin(tool, "huertos 6", THE_CASE);
  assert.equal(response.headers.get("location"), "/#huertos-6");
  const pinned = pinnedOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(
    pinned.includes("No copy of the opinion is kept; this case has its links only. The opinion's PDF could not be fetched: the file the site sent is not a whole PDF: it does not end with a PDF's end-of-file mark."),
    pinned,
  );
  await assert.rejects(readFile(join(library, "additions", "opinions")), "no copy is kept");
});

test("a link to any other host is not fetched: the pin is refused, and a site that sends the tool elsewhere is not followed", async (t) => {
  const site = await standIn(t, {
    "/ts/2026/2026tspr41.pdf": { redirect: "https://evil.example/2026tspr41.pdf" },
    "/ts/2026/2026tspr42.pdf": { redirect: "/ts/2026/2026tspr42-corregida.pdf" },
    "/ts/2026/2026tspr42-corregida.pdf": OPINION,
  });
  const { tool, library } = await toolWith(t, site);

  const elsewhere = [
    { judiciary: "https://evil.example/ts/2026/2026tspr41.pdf" },
    { judiciary: "https://poderjudicial.pr.evil.example/ts/2026/2026tspr41.pdf" },
    { judiciary: "http://dts.poderjudicial.pr/ts/2026/2026tspr41.pdf" },
    { judiciary: "https://dts.poderjudicial.pr:8443/ts/2026/2026tspr41.pdf" },
    { judiciary: `${site.origin}/ts/2026/2026tspr41.pdf` },
    { judiciary: "", courtListener: "https://courtlistener.example/opinion/1/" },
    { judiciary: COURTLISTENER_LINK, courtListener: "" },
  ];
  for (const links of elsewhere) {
    const response = await pin(tool, "huertos 6", { ...THE_CASE, ...links });
    assert.equal(response.status, 400, JSON.stringify(links));
    assert.match(visibleText(await response.text()), /must be an https address on (poderjudicial\.pr|courtlistener\.com)\. The tool fetches from nowhere else, so nothing was fetched\. Nothing was changed\./);
  }
  assert.equal(site.requests.length, 0, "nothing was fetched");
  await assert.rejects(readFile(join(library, "additions", "huertos.json")), "nothing was pinned");

  // The Judiciary's site sends the tool to another host: the case is kept with its links only.
  assert.equal((await pin(tool, "huertos 6", THE_CASE)).status, 303);
  assert.deepEqual(site.requests.map((r) => r.path), ["/ts/2026/2026tspr41.pdf"], "the other host was not asked");
  assert.ok(
    pinnedOf(cardOf(await readerPage(tool), "huertos 6")).includes(
      "The opinion's PDF could not be fetched: the site sent the tool on to https://evil.example/2026tspr41.pdf, which is not on the Judiciary's site or CourtListener, so it was not fetched.",
    ),
  );

  // A move within the Judiciary's own site is followed.
  const moved = await pin(tool, "huertos 6", { ...THE_CASE, citation: "2026 TSPR 42", judiciary: "https://dts.poderjudicial.pr/ts/2026/2026tspr42.pdf" });
  assert.equal(moved.headers.get("location"), `/?shown=${OPINION_SHA256}#huertos-6`);
  // The kept copy names the address it actually came from; the link the lawyer gave stays the case's Judiciary link.
  const corrected = "https://dts.poderjudicial.pr/ts/2026/2026tspr42-corregida.pdf";
  const stored = JSON.parse(await readFile(join(library, "additions", "huertos.json"), "utf8")) as { pinnedCases: { citation: string; judiciary: string; keptCopy: { from: string } | null }[] };
  const second = stored.pinnedCases.find((c) => c.citation === "2026 TSPR 42");
  assert.equal(second?.judiciary, "https://dts.poderjudicial.pr/ts/2026/2026tspr42.pdf");
  assert.equal(second?.keptCopy?.from, corrected);
  assert.ok(pinnedOf(cardOf(await readerPage(tool), "huertos 6")).includes(`Kept copy fetched on ${todayHere()} from ${corrected} ,`));
});

test("a kept PDF changed on disk is reported as no longer matching its fingerprint, and is not shown", async (t) => {
  const site = await standIn(t, { "/ts/2026/2026tspr41.pdf": OPINION });
  const { tool, library } = await toolWith(t, site);
  await pin(tool, "huertos 6", THE_CASE);
  const kept = join(library, "additions", "opinions", `${OPINION_SHA256}.pdf`);
  await writeFile(kept, Buffer.from("%PDF-1.4\n% otra opinión, puesta en su lugar\n%%EOF\n", "latin1"));

  const NO_LONGER_MATCHES = "The kept copy no longer matches the fingerprint recorded when it was fetched, so it is not shown: it may not be the copy you saw.";
  const card = cardOf(await readerPage(tool), "huertos 6");
  assert.ok(pinnedOf(card).includes(NO_LONGER_MATCHES), pinnedOf(card));
  assert.doesNotMatch(card, /Open the kept copy|<iframe/);
  const opened = await fetch(new URL(`/opinion/${OPINION_SHA256}.pdf`, tool.url));
  assert.equal(opened.status, 409);
  assert.match(await opened.text(), /no longer matches the fingerprint recorded when it was fetched/);

  // Started again, the tool says so at once.
  const again = await startTool(library, { env: { LEX_WORKBENCH_OPINION_STAND_IN: site.origin } });
  t.after(() => again.stop());
  assert.match(again.output(), new RegExp(`The kept copy of an opinion, ${OPINION_SHA256}\\.pdf, no longer matches its fingerprint\\.`));
  assert.ok(pinnedOf(cardOf(await readerPage(again), "huertos 6")).includes(NO_LONGER_MATCHES));

  // Put back as it was, it is shown again.
  await writeFile(kept, OPINION);
  assert.ok(pinnedOf(cardOf(await readerPage(again), "huertos 6")).includes("Open the kept copy"));
});

test("an agent receives a provision's pinned cases labelled as the lawyer's judgment, with the notice that nothing is vouched for", async (t) => {
  const site = await standIn(t, { "/ts/2026/2026tspr41.pdf": OPINION });
  const { tool } = await toolWith(t, site);
  await pin(tool, "huertos 6", THE_CASE);
  await pin(tool, "huertos 6", { ...THE_CASE, citation: "2026 TSPR 99", judiciary: "https://dts.poderjudicial.pr/ts/2026/2026tspr99.pdf" });

  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  assert.match(agent.getInstructions() ?? "", /pinned cases[^.]*as the lawyer's judgment/);
  const { tools } = await agent.listTools();
  assert.ok(!tools.some((tool) => /pin/.test(tool.name)), "no tool pins a case");

  const result = await agent.callTool({ name: "get_provision", arguments: { address: "huertos 6" } });
  const content = Array.isArray(result.content) ? result.content : [];
  const fetched = JSON.parse(String(content[0]?.text)) as { lawyersAdditions: { statement: string; pinnedCases: unknown[] } };
  assert.match(fetched.lawyersAdditions.statement, /the lawyer's own judgment, not the text of the law/);
  const origin = new URL(tool.url).origin;
  assert.deepEqual(fetched.lawyersAdditions.pinnedCases, [
    {
      name: "Comunidad Los Huertos v. Junta de Riego",
      citation: "2026 TSPR 41",
      court: "Tribunal Supremo de Puerto Rico",
      decided: "2026-03-12",
      courtListener: COURTLISTENER_LINK,
      judiciary: JUDICIARY_LINK,
      holds: THE_CASE.holds,
      pinnedOn: todayHere(),
      keptCopy: { from: JUDICIARY_LINK, fetchedOn: todayHere(), sha256: OPINION_SHA256, matchesFingerprint: true, readerLink: `${origin}/opinion/${OPINION_SHA256}.pdf` },
      notVouchedFor: NOT_VOUCHED_FOR,
    },
    {
      name: "Comunidad Los Huertos v. Junta de Riego",
      citation: "2026 TSPR 99",
      court: "Tribunal Supremo de Puerto Rico",
      decided: "2026-03-12",
      courtListener: COURTLISTENER_LINK,
      judiciary: "https://dts.poderjudicial.pr/ts/2026/2026tspr99.pdf",
      holds: THE_CASE.holds,
      pinnedOn: todayHere(),
      keptCopy: null,
      noCopyBecause: "the site answered 404 Not Found.",
      notVouchedFor: NOT_VOUCHED_FOR,
    },
  ]);

  const other = await agent.callTool({ name: "get_provision", arguments: { address: "huertos 5" } });
  const otherContent = Array.isArray(other.content) ? other.content : [];
  assert.deepEqual((JSON.parse(String(otherContent[0]?.text)) as { lawyersAdditions: { pinnedCases: unknown[] } }).lawyersAdditions.pinnedCases, []);
});

test("a fetch that fails with a very long reason still leaves an additions file the tool can read", async (t) => {
  // The Judiciary's site sends the tool to another host, with a very long address.
  const far = `https://evil.example/${"a".repeat(700)}.pdf`;
  const site = await standIn(t, { "/ts/2026/2026tspr41.pdf": { redirect: far } });
  const { tool, library } = await toolWith(t, site);
  assert.equal((await pin(tool, "huertos 6", THE_CASE)).status, 303);
  await tool.stop();

  const again = await startTool(library, { env: { LEX_WORKBENCH_OPINION_STAND_IN: site.origin } });
  t.after(() => again.stop());
  const page = await readerPage(again);
  assert.doesNotMatch(visibleText(page), /could not be read/);
  const pinned = pinnedOf(cardOf(page, "huertos 6"));
  assert.ok(pinned.includes("No copy of the opinion is kept") && pinned.includes("evil.example"), pinned);
  assert.equal((await pin(again, "huertos 6", { ...THE_CASE, citation: "2026 TSPR 42" })).status, 303, "the next addition can still be written");
});

test("the same opinion pinned to two provisions at once is kept for both", async (t) => {
  const site = await standIn(t, { "/ts/2026/2026tspr41.pdf": OPINION });
  const { tool } = await toolWith(t, site);
  const responses = await Promise.all(["huertos 5", "huertos 6"].map((address) => pin(tool, address, THE_CASE)));
  assert.deepEqual(responses.map((r) => r.status), [303, 303]);
  const page = await readerPage(tool);
  for (const address of ["huertos 5", "huertos 6"]) assert.ok(pinnedOf(cardOf(page, address)).includes("Open the kept copy"), address);
});

test("when two copies of the tool pin the same case at once, the one refused leaves the other's kept copy in place", async (t) => {
  const site = await standIn(t, { "/ts/2026/2026tspr41.pdf": OPINION });
  const library = await copyOfFixture();
  const env = { LEX_WORKBENCH_OPINION_STAND_IN: site.origin };
  const [first, second] = await Promise.all([startTool(library, { env }), startTool(library, { env })]);
  t.after(() => Promise.all([first.stop(), second.stop()]).then(() => undefined));

  const statuses = (await Promise.all([pin(first, "huertos 6", THE_CASE), pin(second, "huertos 6", THE_CASE)])).map((r) => r.status).sort();
  assert.deepEqual(statuses, [303, 409]);
  assert.deepEqual(await readFile(join(library, "additions", "opinions", `${OPINION_SHA256}.pdf`)), OPINION, "the pinned case's copy is still kept");
  for (const tool of [first, second]) assert.equal((await fetch(new URL(`/opinion/${OPINION_SHA256}.pdf`, tool.url))).status, 200);
});

test("a kept copy replaced by a special file or an oversized one is set aside, and the Reader, the copy's link and agents still answer at once", async (t) => {
  const site = await standIn(t, { "/ts/2026/2026tspr41.pdf": OPINION });
  const { tool, library } = await toolWith(t, site);
  await pin(tool, "huertos 6", THE_CASE);
  const kept = join(library, "additions", "opinions", `${OPINION_SHA256}.pdf`);
  const quickly = { signal: AbortSignal.timeout(5_000) };

  // A named pipe, which a plain read would wait on for ever.
  await rm(kept);
  execFileSync("mkfifo", [kept]);
  const page = await (await fetch(tool.url, quickly)).text();
  assert.ok(pinnedOf(cardOf(page, "huertos 6")).includes("The kept copy could not be read, so it is not shown"), pinnedOf(cardOf(page, "huertos 6")));
  assert.equal((await fetch(new URL(`/opinion/${OPINION_SHA256}.pdf`, tool.url), quickly)).status, 500);
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  const result = await agent.callTool({ name: "get_provision", arguments: { address: "huertos 6" } }, undefined, { timeout: 5_000 });
  const content = Array.isArray(result.content) ? result.content : [];
  const fetched = JSON.parse(String(content[0]?.text)) as { lawyersAdditions: { pinnedCases: { keptCopy: { matchesFingerprint: boolean } }[] } };
  assert.equal(fetched.lawyersAdditions.pinnedCases[0].keptCopy.matchesFingerprint, false);

  // Larger than any opinion the tool keeps: it is not read at all.
  await rm(kept);
  await writeFile(kept, "");
  await truncate(kept, 50 * 1024 * 1024 + 1);
  const larger = await (await fetch(tool.url, quickly)).text();
  assert.ok(pinnedOf(cardOf(larger, "huertos 6")).includes("no longer matches the fingerprint recorded when it was fetched"), pinnedOf(cardOf(larger, "huertos 6")));
  assert.equal((await fetch(new URL(`/opinion/${OPINION_SHA256}.pdf`, tool.url), quickly)).status, 409);

  // Started again with the pipe in place, the tool still starts.
  await rm(kept);
  execFileSync("mkfifo", [kept]);
  await tool.stop();
  const again = await startTool(library, { env: { LEX_WORKBENCH_OPINION_STAND_IN: site.origin }, startLimitMs: 20_000 });
  t.after(() => again.stop());
  assert.match(again.output(), new RegExp(`The kept copy of an opinion, ${OPINION_SHA256}\\.pdf, could not be read\\.`));
});

test("a pinned case written by hand whose kept copy names no address is reported, and the tool still starts and serves", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "additions"));
  const written = JSON.stringify({
    pinnedCases: [
      {
        identity: "huertos 6 from compilacion-2025",
        addressAtTheTime: "huertos 6",
        ...THE_CASE,
        pinnedOn: "2026-11-28",
        keptCopy: { from: { toString: null }, fetchedOn: "2026-11-28", sha256: OPINION_SHA256 },
      },
    ],
  });
  await writeFile(join(library, "additions", "huertos.json"), written);
  const site = await standIn(t, {});
  const { tool } = await toolWith(t, site, library);

  const page = await readerPage(tool);
  assert.match(visibleText(page), /Your additions file for this body of law could not be read: case 1 in "pinnedCases" has a "keptCopy" that is neither null nor/);
  assert.ok(cardOf(page, "huertos 5"), "the rest of the Library is served");
  assert.equal(await readFile(join(library, "additions", "huertos.json"), "utf8"), written, "the file is left as it is");
});
