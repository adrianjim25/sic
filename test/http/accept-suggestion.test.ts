// Test place two: accepting a suggested case as a pinned case (issue #72,
// spec #4), on the running tool with the invented fixture bodies of law. An
// agent leaves a suggested case through agent access; the lawyer opens it, so
// its opinion is fetched and shown (issue #71), and then accepts it from its
// tray with the pin-a-case form, filled with the agent's details and with the
// note on what the case holds left empty. The tool fetches only from the
// Judiciary's site or CourtListener (ADR 0001); here a stand-in on this
// machine answers for both. Expected values are written by hand from the
// fixture and the spec; a fingerprint is worked out here with Node's own
// SHA-256, never by the tool.
//
// This file keeps its own small helpers rather than sharing those of
// open-suggestion.test.ts: a test file cannot be imported without running its
// tests.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { access, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { NOTE_ON_A_HEADING, copyOfFixtureWithNotes } from "../fixtures/huertos-notes.ts";
import { cardOf, unescapeHtml, visibleText } from "./cards.ts";
import { inventedPdf } from "./opinion-pdf.ts";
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

/** The lawyer's own note on what the case holds. */
const HOLDS = "La revocación de un permiso exige el quórum del artículo 4-A.";

const NOT_VOUCHED_FOR = "The tool does not know whether this case is still good law, or whether the court has corrected the opinion since this copy was kept.";
const CANNOT_BE_ACCEPTED = "This suggestion cannot be accepted until its opinion has been seen.";

interface StandIn {
  origin: string;
  requests: string[];
}

/** A stand-in for the Judiciary's site and CourtListener, on this machine, answering each path it is given and 404 to the rest. */
async function standIn(t: TestContext, answers: Record<string, Buffer>): Promise<StandIn> {
  const requests: string[] = [];
  const server = createServer((request, response) => {
    requests.push(request.url ?? "");
    const answer = answers[request.url ?? ""];
    if (answer === undefined) response.writeHead(404, { "content-type": "text/plain" }).end("No encontrado\n");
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

async function connect(tool: RunningTool, t: TestContext): Promise<Client> {
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => client.close());
  return client;
}

/** Leaves a suggested case through agent access, as Claude Code does, and returns what the agent was told. */
async function suggest(agent: Client, changes: Record<string, string> = {}): Promise<string> {
  const result = await agent.callTool({ name: "leave_suggestion", arguments: { ...A_CASE, ...changes } });
  assert.notEqual(result.isError, true, JSON.stringify(result.content));
  const content = Array.isArray(result.content) ? result.content : [];
  return String(content[0]?.text);
}

/** What an agent receives for a provision. */
async function provisionForAgent(agent: Client, address: string): Promise<{ text: string; pinnedCases: unknown[] }> {
  const result = await agent.callTool({ name: "get_provision", arguments: { address } });
  const content = Array.isArray(result.content) ? result.content : [];
  const text = String(content[0]?.text);
  return { text, pinnedCases: (JSON.parse(text) as { lawyersAdditions: { pinnedCases: unknown[] } }).lawyersAdditions.pinnedCases };
}

async function readerPage(tool: RunningTool, path = "/"): Promise<string> {
  const response = await fetch(new URL(path, tool.url));
  assert.equal(response.status, 200);
  return response.text();
}

/** A card's tray of suggestions as HTML, read up to the end of its list; undefined when the card has none. */
function trayOf(card: string): string | undefined {
  return /<details\b[^>]*class="suggestions"[^>]*>\s*<summary\b[^>]*>[\s\S]*?<\/summary>([\s\S]*?<\/ul>)\s*<\/details>/.exec(card)?.[1];
}

/** The pinned cases on a card, as visible text, or "" when there are none. */
function pinnedOf(card: string): string {
  const block = /<div\b[^>]*class="pinned-cases[^"]*"[^>]*>([\s\S]*?)<details class="pin-case-form">/.exec(card)?.[1];
  return block === undefined ? "" : visibleText(block);
}

/** The line at the top of the Reader that counts the suggestions waiting, as visible text; undefined when there is none. */
function waitingOf(page: string): string | undefined {
  const match = /<p\b[^>]*class="suggestions-waiting"[^>]*>([\s\S]*?)<\/p>/.exec(page);
  return match ? visibleText(match[1]) : undefined;
}

/** A form of a suggested case in a tray: its action, every field as the page fills it, and its HTML. */
function formIn(tray: string, kind: "open-suggestion" | "accept-suggestion"): { action: string; fields: URLSearchParams; html: string } {
  const form = new RegExp(`<form\\b[^>]*class="${kind}"[^>]*>([\\s\\S]*?)<\\/form>`).exec(tray);
  assert.ok(form, `the suggestion has a form of class ${kind}`);
  assert.match(form[0], /method="post"/);
  const action = /action="([^"]*)"/.exec(form[0])?.[1];
  assert.ok(action);
  const fields = new URLSearchParams();
  for (const [input] of form[1].matchAll(/<input\b[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(input)?.[1];
    if (name !== undefined) fields.set(name, unescapeHtml(/value="([^"]*)"/.exec(input)?.[1] ?? ""));
  }
  return { action: unescapeHtml(action), fields, html: form[0] };
}

async function post(tool: RunningTool, action: string, fields: URLSearchParams, headers: Record<string, string> = FROM_THE_READER(tool.url)): Promise<Response> {
  return fetch(new URL(action, tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
    body: fields,
    redirect: "manual",
  });
}

/** Opens the suggested case on huertos 6 from its tray, so its opinion is fetched and kept (issue #71). */
async function open(tool: RunningTool): Promise<void> {
  const tray = trayOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(tray, "huertos 6 has a tray");
  const form = formIn(tray, "open-suggestion");
  assert.equal((await post(tool, form.action, form.fields)).status, 303);
}

/** The accept form of the suggestion on huertos 6, as the Reader shows it now. */
async function acceptForm(tool: RunningTool): Promise<{ action: string; fields: URLSearchParams; html: string }> {
  const tray = trayOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(tray, "huertos 6 has a tray");
  return formIn(tray, "accept-suggestion");
}

/** Accepts the suggestion on huertos 6 with the form as the page fills it, and what the lawyer types over it. */
async function accept(tool: RunningTool, typed: Record<string, string> = { holds: HOLDS }, headers?: Record<string, string>): Promise<Response> {
  const form = await acceptForm(tool);
  for (const [name, value] of Object.entries(typed)) form.fields.set(name, value);
  return post(tool, form.action, form.fields, headers);
}

/** An accept request typed by hand, as no page of the Reader shows it, for a suggestion the page offers no form for. */
function acceptByHand(tool: RunningTool, headers?: Record<string, string>): Promise<Response> {
  const fields = new URLSearchParams({
    identity: IDENTITY,
    suggestedCitation: A_CASE.citation,
    keptCopy: OPINION_SHA256,
    name: A_CASE.case_name,
    citation: A_CASE.citation,
    court: A_CASE.court,
    decided: A_CASE.decided,
    judiciary: JUDICIARY_LINK,
    holds: HOLDS,
  });
  return post(tool, "/suggestions/accept", fields, headers);
}

/** What the files the tool writes for a body of law hold, so a test can see that nothing was written. */
async function written(library: string): Promise<{ additions: string | undefined; suggestions: string | undefined; opinions: string[] }> {
  const read = (path: string) => readFile(path, "utf8").catch(() => undefined);
  return {
    additions: await read(join(library, "additions", "huertos.json")),
    suggestions: await read(join(library, "suggestions", "huertos.json")),
    opinions: await readdir(join(library, "additions", "opinions")).catch(() => []),
  };
}

async function storedSuggestions(library: string): Promise<Record<string, unknown>[]> {
  return (JSON.parse(await readFile(join(library, "suggestions", "huertos.json"), "utf8")) as { cases: Record<string, unknown>[] }).cases;
}

async function storedPinnedCases(library: string): Promise<Record<string, unknown>[]> {
  return (JSON.parse(await readFile(join(library, "additions", "huertos.json"), "utf8")) as { pinnedCases: Record<string, unknown>[] }).pinnedCases;
}

function todayHere(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

test("accepting an opened suggested case pins it with its kept copy, the lawyer's note and where it came from, and the Reader shows that", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  const agent = await connect(tool, t);
  await suggest(agent);
  await suggest(agent, { address: "riego 3" });

  // Before it is opened, the tray offers no way to accept it.
  const unopened = trayOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(unopened);
  assert.doesNotMatch(unopened, /class="accept-suggestion"/);

  await open(tool);
  const [left] = await storedSuggestions(library);

  // The accept form is the pin-a-case form, filled with the agent's details, and with the note on what it holds left empty.
  const form = await acceptForm(tool);
  assert.equal(form.action, "/suggestions/accept");
  assert.deepEqual(Object.fromEntries(form.fields), {
    identity: IDENTITY,
    suggestedCitation: "2026 TSPR 41",
    keptCopy: OPINION_SHA256,
    name: "Comunidad Los Huertos v. Junta de Riego",
    citation: "2026 TSPR 41",
    court: "Tribunal Supremo de Puerto Rico",
    decided: "2026-03-12",
    courtListener: "",
    judiciary: JUDICIARY_LINK,
    holds: "",
  });
  assert.match(form.html, /<input\b[^>]*name="holds"[^>]*required/, "the note is required");
  assert.ok(!form.html.includes(A_CASE.why_it_matters), "the agent's line on why it matters is never put in the note");

  // The lawyer corrects the court's name and writes the note.
  const response = await accept(tool, { court: "Tribunal Supremo de Puerto Rico (Sala de Despacho)", holds: HOLDS });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), `/?shown=${OPINION_SHA256}#huertos-6`);
  assert.deepEqual(site.requests, [OPINION_PATH], "accepting fetches nothing: it keeps the copy fetched when the suggestion was opened");

  // The pinned case holds the PDF's address, date and fingerprint, the lawyer's note, and the agent and moment of the suggestion.
  assert.deepEqual(await storedPinnedCases(library), [
    {
      identity: IDENTITY,
      addressAtTheTime: "huertos 6",
      name: "Comunidad Los Huertos v. Junta de Riego",
      citation: "2026 TSPR 41",
      court: "Tribunal Supremo de Puerto Rico (Sala de Despacho)",
      decided: "2026-03-12",
      judiciary: JUDICIARY_LINK,
      holds: HOLDS,
      pinnedOn: todayHere(),
      keptCopy: { from: JUDICIARY_LINK, fetchedOn: todayHere(), sha256: OPINION_SHA256 },
      suggestedBy: { agent: "Claude Code", leftAt: left.leftAt },
    },
  ]);
  assert.deepEqual(await readFile(join(library, "additions", "opinions", `${OPINION_SHA256}.pdf`)), OPINION);

  // The Reader shows the pinned case, its kept copy open, and that it began as an agent's suggestion.
  const page = await readerPage(tool, response.headers.get("location") ?? "/");
  const card = cardOf(page, "huertos 6");
  const pinned = pinnedOf(card);
  assert.ok(pinned.includes(`Comunidad Los Huertos v. Junta de Riego , 2026 TSPR 41 ( Tribunal Supremo de Puerto Rico (Sala de Despacho) , 2026-03-12 ) ${HOLDS}`), pinned);
  assert.ok(pinned.includes(`Kept copy fetched on ${todayHere()} from ${JUDICIARY_LINK} , with the fingerprint ${OPINION_SHA256} .`), pinned);
  assert.match(pinned, new RegExp(`Began as a suggestion left by Claude Code at \\d{4}-\\d{2}-\\d{2} \\d{2}:\\d{2} ; you accepted it on ${todayHere()}\\.`));
  assert.match(card, new RegExp(`<time datetime="${left.leftAt}">`));
  assert.ok(pinned.includes(NOT_VOUCHED_FOR), pinned);
  assert.ok(!pinned.includes(A_CASE.why_it_matters), "the agent's line is not on the pinned case");
  assert.match(card, new RegExp(`<details class="kept-copy" open>[\\s\\S]*?<iframe\\b[^>]*src="/opinion/${OPINION_SHA256}\\.pdf"`));
  assert.equal((await fetch(new URL(`/opinion/${OPINION_SHA256}.pdf`, tool.url))).status, 200, "the copy is still served, now for the pinned case");

  // The suggestion leaves the tray and the counts, and the file keeps it, marked as accepted with the date.
  assert.equal(trayOf(card), undefined, "huertos 6 has no tray once its one suggestion is accepted");
  assert.equal(waitingOf(page), "1 suggestion from an agent is waiting, unchecked. Go to the first");
  const [kept] = await storedSuggestions(library);
  assert.deepEqual(kept, { ...left, decision: { made: "accepted", on: todayHere() } });

  // Leaving the same case again, in other capitals, does not bring it back.
  const before = await written(library);
  assert.equal(await suggest(agent, { citation: "2026 tspr 41", agent: "Codex" }), "The suggestion was received.");
  assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 6")), undefined);
  assert.deepEqual(await written(library), before);

  // Once the tool is started again, both files are read back as they were written.
  await agent.close();
  await tool.stop();
  const again = await startTool(library, { env: { LEX_WORKBENCH_OPINION_STAND_IN: site.origin } });
  t.after(() => again.stop());
  assert.doesNotMatch(again.output(), /could not be read/);
  const restarted = cardOf(await readerPage(again), "huertos 6");
  assert.equal(trayOf(restarted), undefined);
  assert.match(pinnedOf(restarted), /Began as a suggestion left by Claude Code/);
});

test("the note on what the case holds starts empty, and accepting with no note is refused and writes nothing", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(await connect(tool, t));
  await open(tool);
  const before = await written(library);

  for (const holds of ["", "   "]) {
    const response = await accept(tool, { holds });
    assert.equal(response.status, 400, JSON.stringify(holds));
    assert.match(visibleText(await response.text()), /A pinned case needs a note of one line, up to 300 characters, on what it holds\. Nothing was accepted\./);
  }
  assert.deepEqual(await written(library), before, "nothing was written");
  assert.ok(trayOf(cardOf(await readerPage(tool), "huertos 6")), "the suggestion still waits");
});

test("a suggestion whose opinion was not fetched cannot be accepted: the tray offers no form, and a request typed by hand is refused and writes nothing", async (t) => {
  // The stand-in has no opinion at the suggestion's link, so opening it fails.
  const site = await standIn(t, {});
  const { tool, library } = await toolWith(t, site);
  await suggest(await connect(tool, t));

  // Never opened.
  const unopened = await written(library);
  const refused = await acceptByHand(tool);
  assert.equal(refused.status, 409);
  assert.match(visibleText(await refused.text()), new RegExp(`${CANNOT_BE_ACCEPTED} Open it from its card first\\. Nothing was accepted\\.`));
  assert.deepEqual(await written(library), unopened);

  // Opened, and the PDF could not be fetched.
  const tray = trayOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(tray);
  const opening = formIn(tray, "open-suggestion");
  assert.equal((await post(tool, opening.action, opening.fields)).status, 502);
  const failed = trayOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(failed);
  assert.doesNotMatch(failed, /class="accept-suggestion"/);
  const before = await written(library);
  const again = await acceptByHand(tool);
  assert.equal(again.status, 409);
  assert.match(visibleText(await again.text()), new RegExp(`${CANNOT_BE_ACCEPTED} Open it from its card first\\. Nothing was accepted\\.`));
  assert.deepEqual(await written(library), before);
  assert.equal(before.additions, undefined, "no additions file was made");
});

test("a suggestion whose kept copy has changed on disk cannot be accepted: the tray offers no form, and a request is refused and writes nothing", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(await connect(tool, t));
  await open(tool);
  const form = await acceptForm(tool);
  const kept = join(library, "additions", "opinions", `${OPINION_SHA256}.pdf`);
  await writeFile(kept, Buffer.from("%PDF-1.4\n% otra opinión, puesta en su lugar\n%%EOF\n", "latin1"));

  // The page shown before the change still holds the form; sent from it, the accept is refused.
  form.fields.set("holds", HOLDS);
  const before = await written(library);
  const response = await post(tool, form.action, form.fields);
  assert.equal(response.status, 409);
  assert.match(
    visibleText(await response.text()),
    /The kept copy of the opinion no longer matches the fingerprint recorded when it was fetched, so it may not be the copy you saw\. Restore it from git before you accept the suggestion\. Nothing was accepted\./,
  );
  assert.deepEqual(await written(library), before, "nothing was written");

  const tray = trayOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(tray, "the suggestion still waits");
  assert.doesNotMatch(tray, /class="accept-suggestion"/);

  // Put back as it was, it can be accepted.
  await writeFile(kept, OPINION);
  assert.equal((await accept(tool)).status, 303);
});

test("a suggestion whose kept copy was put in another's place since the page was shown is not accepted with it, and nothing is written", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(await connect(tool, t));
  await open(tool);
  const shown = await acceptForm(tool);
  shown.fields.set("holds", HOLDS);

  // By hand, or by another program, the suggestion is made to name another copy, which matches its own fingerprint.
  const other = inventedPdf("Otra opinión, que el abogado no vio");
  const otherSha256 = createHash("sha256").update(other).digest("hex");
  await writeFile(join(library, "additions", "opinions", `${otherSha256}.pdf`), other);
  const file = join(library, "suggestions", "huertos.json");
  await writeFile(file, (await readFile(file, "utf8")).replace(OPINION_SHA256, otherSha256));
  const before = await written(library);

  const response = await post(tool, shown.action, shown.fields);
  assert.equal(response.status, 409);
  assert.match(visibleText(await response.text()), /The kept copy of 2026 TSPR 41 has changed since this page showed it\. Read it again before you accept the suggestion\. Nothing was accepted\./);
  assert.deepEqual(await written(library), before, "nothing was written");
});

test("two requests to accept the same suggestion at once, with different citations, pin it once, and the one refused leaves nothing written", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(await connect(tool, t));
  await open(tool);
  const first = await acceptForm(tool);
  const second = await acceptForm(tool);
  first.fields.set("holds", HOLDS);
  second.fields.set("holds", HOLDS);
  // Corrected differently in two tabs, so the pinned cases alone would not refuse the second.
  second.fields.set("citation", "2026 TSPR 41A");

  const answers = await Promise.all([post(tool, first.action, first.fields), post(tool, second.action, second.fields)]);
  const statuses = answers.map((answer) => answer.status).sort();
  assert.equal(statuses[0], 303, "one is accepted");
  assert.ok(statuses[1] === 404 || statuses[1] === 409, `the other is refused: ${statuses[1]}`);

  // Whichever was refused, exactly one case is pinned, and the suggestion is marked as accepted once.
  const pinned = await storedPinnedCases(library);
  assert.equal(pinned.length, 1, JSON.stringify(pinned));
  assert.ok(["2026 TSPR 41", "2026 TSPR 41A"].includes(String(pinned[0].citation)));
  const [kept] = await storedSuggestions(library);
  assert.deepEqual(kept.decision, { made: "accepted", on: todayHere() });
});

test("a suggestion whose citation is already pinned to that provision cannot be accepted, and nothing is written", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(await connect(tool, t));
  await open(tool);

  // The lawyer pins the same case by hand, written in small letters.
  const pinForm = new URLSearchParams({
    identity: IDENTITY,
    name: A_CASE.case_name,
    citation: "2026 tspr 41",
    court: A_CASE.court,
    decided: A_CASE.decided,
    courtListener: COURTLISTENER_LINK,
    holds: HOLDS,
  });
  assert.equal((await post(tool, "/additions/pinned/add", pinForm)).status, 303);
  const before = await written(library);

  const response = await accept(tool);
  assert.equal(response.status, 409);
  assert.match(visibleText(await response.text()), /2026 TSPR 41 is already pinned to huertos 6\. Nothing was accepted\./);
  assert.deepEqual(await written(library), before, "nothing was written");
  assert.ok(trayOf(cardOf(await readerPage(tool), "huertos 6")), "the suggestion still waits, for the lawyer to dismiss");
});

test("a suggestion already accepted or dismissed is not accepted again from a page shown before, and nothing is written", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(await connect(tool, t));
  await open(tool);
  const shownBefore = await acceptForm(tool);
  shownBefore.fields.set("holds", HOLDS);
  // Corrected to another citation, so only the decision on the suggestion stops a second pinned case.
  shownBefore.fields.set("citation", "2026 TSPR 41A");
  assert.equal((await accept(tool)).status, 303);
  const before = await written(library);

  const again = await post(tool, shownBefore.action, shownBefore.fields);
  assert.equal(again.status, 404);
  assert.match(visibleText(await again.text()), /No suggestion of 2026 TSPR 41 waits on huertos 6\. Nothing was accepted\./);
  assert.deepEqual(await written(library), before);

  // A dismissed one, the same.
  const other = await copyOfFixture();
  const second = await toolWith(t, site, other);
  await suggest(await connect(second.tool, t));
  await open(second.tool);
  const form = await acceptForm(second.tool);
  form.fields.set("holds", HOLDS);
  const tray = trayOf(cardOf(await readerPage(second.tool), "huertos 6"));
  assert.ok(tray);
  const dismiss = /<form\b[^>]*class="dismiss-suggestion"[^>]*action="([^"]*)"[^>]*>([\s\S]*?)<\/form>/.exec(tray);
  assert.ok(dismiss);
  assert.equal((await post(second.tool, dismiss[1], new URLSearchParams({ identity: IDENTITY, citation: A_CASE.citation }))).status, 303);
  const dismissed = await written(other);
  const refused = await post(second.tool, form.action, form.fields);
  assert.equal(refused.status, 404);
  assert.deepEqual(await written(other), dismissed, "it stays dismissed, and nothing is pinned");
});

test("a run stopped after the case was pinned and before the suggestion was marked leaves no stuck state: the suggestion counts as accepted", async (t) => {
  // The two files as such a run leaves them, written directly: the suggestion opened and still undecided, and the
  // case pinned from it, with its agent, the moment it was left and its kept copy.
  const library = await copyOfFixture();
  await mkdir(join(library, "suggestions"));
  await mkdir(join(library, "additions", "opinions"), { recursive: true });
  await writeFile(join(library, "additions", "opinions", `${OPINION_SHA256}.pdf`), OPINION);
  const leftAt = "2026-11-28T14:05:00.000Z";
  const keptCopy = { from: JUDICIARY_LINK, fetchedOn: "2026-11-28", sha256: OPINION_SHA256 };
  const suggestion = {
    identity: IDENTITY,
    addressAtTheTime: "huertos 6",
    name: A_CASE.case_name,
    citation: A_CASE.citation,
    court: A_CASE.court,
    decided: A_CASE.decided,
    link: JUDICIARY_LINK,
    whyItMatters: A_CASE.why_it_matters,
    citationCheck: A_CASE.citation_check,
    agent: "Claude Code",
    leftAt,
    keptCopy,
  };
  const pinned = {
    identity: IDENTITY,
    addressAtTheTime: "huertos 6",
    name: A_CASE.case_name,
    citation: A_CASE.citation,
    court: A_CASE.court,
    decided: A_CASE.decided,
    judiciary: JUDICIARY_LINK,
    holds: HOLDS,
    pinnedOn: "2026-11-28",
    keptCopy,
    suggestedBy: { agent: "Claude Code", leftAt },
  };
  // A second suggestion of the same case on riego 3, from the same agent at the same moment, whose case is not pinned there.
  const elsewhere = { ...suggestion, identity: "riego 3 from reglamento-2025", addressAtTheTime: "riego 3" };
  await writeFile(join(library, "suggestions", "huertos.json"), JSON.stringify({ cases: [suggestion] }));
  await writeFile(join(library, "suggestions", "riego.json"), JSON.stringify({ cases: [elsewhere] }));
  await writeFile(join(library, "additions", "huertos.json"), JSON.stringify({ pinnedCases: [pinned] }));
  const site = await standIn(t, {});
  const { tool } = await toolWith(t, site, library);
  assert.doesNotMatch(tool.output(), /could not be read/);
  const before = await written(library);

  // The suggestion is out of the tray and the counts, as if the run had ended; the pinned case shows where it came from.
  const page = await readerPage(tool);
  const card = cardOf(page, "huertos 6");
  assert.equal(trayOf(card), undefined, "the suggestion whose case is pinned from it waits no longer");
  assert.match(pinnedOf(card), /Began as a suggestion left by Claude Code/);
  assert.equal(waitingOf(page), "1 suggestion from an agent is waiting, unchecked. Go to the first", "only the one on riego 3 is counted");
  // riego is read on its own page (issue #58).
  assert.ok(trayOf(cardOf(await readerPage(tool, "/?body=riego"), "riego 3")), "a case pinned on another provision settles nothing here");
  assert.equal((await fetch(new URL(`/opinion/${OPINION_SHA256}.pdf`, tool.url))).status, 200, "the copy is served for the pinned case");

  // It is not dismissed from a page shown before the run stopped: it was accepted.
  const dismissed = await post(tool, "/suggestions/dismiss", new URLSearchParams({ identity: IDENTITY, citation: A_CASE.citation }));
  assert.equal(dismissed.status, 409);
  assert.match(visibleText(await dismissed.text()), /That suggestion was already accepted: its case is pinned from it\. Nothing was changed\./);

  // Leaving it again does not bring it back.
  assert.equal(await suggest(await connect(tool, t)), "The suggestion was received.");
  assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 6")), undefined);
  // The suggestions file may be written again in the tool's own layout, holding the same.
  const after = await written(library);
  assert.equal(after.additions, before.additions, "the additions file is unchanged");
  assert.deepEqual(after.opinions, before.opinions);
  assert.deepEqual(await storedSuggestions(library), [suggestion], "the suggestion is as it was, and not marked");

  // Accepting it again, from a page shown before the run stopped, completes the decision: the suggestion is marked,
  // and the case pinned from it stays as it was, with the lawyer's first note, and is not pinned twice.
  const retried = await acceptByHand(tool);
  assert.equal(retried.status, 303);
  assert.deepEqual(await storedSuggestions(library), [{ ...suggestion, decision: { made: "accepted", on: todayHere() } }]);
  assert.deepEqual(await storedPinnedCases(library), [pinned]);
});

test("a dismissal sent while an acceptance waits for the additions file's lock is refused, so no pinned case has a dismissed suggestion", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(await connect(tool, t));
  await open(tool);
  const form = await acceptForm(tool);
  form.fields.set("holds", HOLDS);

  // Another copy of the tool, still running, holds the additions file's lock: this process's own id names a live one.
  await mkdir(join(library, "additions"), { recursive: true });
  const additionsLock = join(library, "additions", "huertos.json.lock");
  await writeFile(additionsLock, String(process.pid));
  const accepting = post(tool, form.action, form.fields);
  // The acceptance takes the suggestions file's lock first, and holds it while it waits for the additions file's.
  const suggestionsLock = join(library, "suggestions", "huertos.json.lock");
  for (let tries = 0; await access(suggestionsLock).then(() => false, () => true); tries++) {
    assert.ok(tries < 200, "the acceptance holds the suggestions file's lock");
    await wait(10);
  }
  const dismissing = post(tool, "/suggestions/dismiss", new URLSearchParams({ identity: IDENTITY, citation: A_CASE.citation }));
  await wait(200);
  await rm(additionsLock);

  const [accepted, dismissed] = await Promise.all([accepting, dismissing]);
  assert.equal(accepted.status, 303);
  assert.equal(dismissed.status, 409);
  assert.match(visibleText(await dismissed.text()), new RegExp(`That suggestion was already accepted on ${todayHere()}\\. Nothing was changed\\.`));
  const [kept] = await storedSuggestions(library);
  assert.deepEqual(kept.decision, { made: "accepted", on: todayHere() });
  assert.equal((await storedPinnedCases(library)).length, 1);
});

test("a second copy of the tool on the same Library does not dismiss a suggestion whose case the first pinned before it stopped", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool: first, library } = await toolWith(t, site);
  await suggest(await connect(first, t));
  await open(first);
  const [left] = await storedSuggestions(library);
  // The second copy starts now, so what it holds of the additions file says nothing is pinned.
  const { tool: second } = await toolWith(t, site, library);

  // The first copy pinned the case and stopped before it marked the suggestion: the additions file as it left it.
  const pinned = {
    identity: IDENTITY,
    addressAtTheTime: "huertos 6",
    name: A_CASE.case_name,
    citation: A_CASE.citation,
    court: A_CASE.court,
    decided: A_CASE.decided,
    judiciary: JUDICIARY_LINK,
    holds: HOLDS,
    pinnedOn: todayHere(),
    keptCopy: left.keptCopy,
    suggestedBy: { agent: left.agent, leftAt: left.leftAt },
  };
  await writeFile(join(library, "additions", "huertos.json"), JSON.stringify({ pinnedCases: [pinned] }));
  const before = await written(library);

  // Dismissed from the second copy, from a page it showed before: refused, as the file on disk says the case is pinned from it.
  const dismissed = await post(second, "/suggestions/dismiss", new URLSearchParams({ identity: IDENTITY, citation: A_CASE.citation }));
  assert.equal(dismissed.status, 409);
  assert.match(visibleText(await dismissed.text()), /That suggestion was already accepted: its case is pinned from it\. Nothing was changed\./);
  assert.deepEqual(await written(library), before, "nothing was written");

  // Accepting it again from the second copy completes the decision.
  assert.equal((await acceptByHand(second)).status, 303);
  assert.deepEqual((await storedSuggestions(library))[0].decision, { made: "accepted", on: todayHere() });
  assert.deepEqual(await storedPinnedCases(library), [pinned]);
});

test("a kept copy changed or removed while an acceptance waits for the locks is checked again, and neither file is written", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  for (const what of ["changed", "removed"] as const) {
    const { tool, library } = await toolWith(t, site);
    await suggest(await connect(tool, t));
    await open(tool);
    const form = await acceptForm(tool);
    form.fields.set("holds", HOLDS);
    const files = async () => ({ additions: (await written(library)).additions, suggestions: (await written(library)).suggestions });
    const before = await files();

    // Another copy of the tool, still running, holds the additions file's lock while the acceptance waits for it.
    const additionsLock = join(library, "additions", "huertos.json.lock");
    await writeFile(additionsLock, String(process.pid));
    const accepting = post(tool, form.action, form.fields);
    const suggestionsLock = join(library, "suggestions", "huertos.json.lock");
    for (let tries = 0; await access(suggestionsLock).then(() => false, () => true); tries++) {
      assert.ok(tries < 200, "the acceptance holds the suggestions file's lock");
      await wait(10);
    }
    const kept = join(library, "additions", "opinions", `${OPINION_SHA256}.pdf`);
    if (what === "changed") await writeFile(kept, Buffer.from("%PDF-1.4\n% otra opinión, puesta en su lugar\n%%EOF\n", "latin1"));
    else await rm(kept);
    await rm(additionsLock);

    const response = await accepting;
    assert.equal(response.status, 409, what);
    const reason = what === "changed" ? "no longer matches the fingerprint recorded when it was fetched" : "is missing from the additions folder";
    assert.match(visibleText(await response.text()), new RegExp(`The kept copy of the opinion ${reason}, so it may not be the copy you saw\\. Restore it from git before you accept the suggestion\\. Nothing was accepted\\.`));
    assert.deepEqual(await files(), before, `neither file is written when the copy was ${what}`);
    await tool.stop();
  }
});

test("a card with a compiler's note shows the note apart and a case accepted from a suggestion with where it came from", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  // The main fixture with its compiler's notes marked (issue #57): one opens on Artículo 5's heading.
  const { tool } = await toolWith(t, site, await copyOfFixtureWithNotes());
  await suggest(await connect(tool, t), { address: "huertos 5" });
  const tray = trayOf(cardOf(await readerPage(tool), "huertos 5"));
  assert.ok(tray, "huertos 5 has a tray");
  const opening = formIn(tray, "open-suggestion");
  assert.equal((await post(tool, opening.action, opening.fields)).status, 303);
  const opened = trayOf(cardOf(await readerPage(tool), "huertos 5"));
  assert.ok(opened);
  const form = formIn(opened, "accept-suggestion");
  form.fields.set("holds", HOLDS);
  assert.equal((await post(tool, form.action, form.fields)).status, 303);

  const card = cardOf(await readerPage(tool), "huertos 5");
  const notes = [...card.matchAll(/<aside class="compilers-note">([\s\S]*?)<\/aside>/g)].map(([, inner]) => visibleText(inner));
  assert.equal(notes.length, 1, "the compiler's note is still shown apart");
  assert.ok(notes[0].includes(NOTE_ON_A_HEADING), notes[0]);
  assert.match(pinnedOf(card), /Began as a suggestion left by Claude Code/);
});

test("a case pinned by hand does not settle a suggestion of the same case: it still waits, for the lawyer to dismiss", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool } = await toolWith(t, site);
  await suggest(await connect(tool, t));
  await open(tool);
  const pinForm = new URLSearchParams({ identity: IDENTITY, name: A_CASE.case_name, citation: A_CASE.citation, court: A_CASE.court, decided: A_CASE.decided, judiciary: JUDICIARY_LINK, holds: HOLDS });
  assert.equal((await post(tool, "/additions/pinned/add", pinForm)).status, 303);
  assert.ok(trayOf(cardOf(await readerPage(tool), "huertos 6")), "the suggestion still waits");
});

test("a citation already pinned however it is written, with periods, other spacing or a docket number's hyphens, cannot be pinned again by accepting or by hand", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const pairs: [string, string][] = [
    ["2026 T.S.P.R. 41", "2026 TSPR 41"],
    ["KLAN202400781", "KLAN-2024-00781"],
  ];
  for (const [byHand, suggested] of pairs) {
    const { tool, library } = await toolWith(t, site);
    await suggest(await connect(tool, t), { citation: suggested });
    await open(tool);
    const pinForm = new URLSearchParams({ identity: IDENTITY, name: A_CASE.case_name, citation: byHand, court: A_CASE.court, decided: A_CASE.decided, courtListener: COURTLISTENER_LINK, holds: HOLDS });
    assert.equal((await post(tool, "/additions/pinned/add", pinForm)).status, 303, byHand);
    const before = await written(library);

    const response = await accept(tool);
    assert.equal(response.status, 409, suggested);
    assert.match(visibleText(await response.text()), new RegExp(`${suggested} is already pinned to huertos 6\\. Nothing was accepted\\.`));
    assert.deepEqual(await written(library), before, `nothing was written for ${suggested}`);

    // By hand, the same.
    const twice = await post(tool, "/additions/pinned/add", new URLSearchParams({ ...Object.fromEntries(pinForm), citation: suggested }));
    assert.equal(twice.status, 409, `by hand: ${suggested}`);
    assert.match(visibleText(await twice.text()), new RegExp(`${suggested} is already pinned to huertos 6\\.`));
    assert.deepEqual(await written(library), before, `nothing was written by hand for ${suggested}`);
    await tool.stop();
  }
});

test("an accept request that does not come from the Reader's pages, or comes from another origin, is refused and writes nothing", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(await connect(tool, t));
  await open(tool);
  const before = await written(library);

  const refused: Record<string, string>[] = [
    {},
    { origin: "https://evil.example" },
    { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
    { origin: new URL(tool.url).origin, "sec-fetch-site": "cross-site" },
    { origin: `http://localhost:${new URL(tool.url).port}`, "sec-fetch-site": "same-site" },
  ];
  for (const headers of refused) {
    const response = await accept(tool, { holds: HOLDS }, headers);
    assert.equal(response.status, 403, JSON.stringify(headers));
    assert.equal(await response.text(), "Writing is refused unless it comes from the Reader's own pages. Nothing was accepted.\n");
  }
  // Only by POST.
  assert.equal((await fetch(new URL("/suggestions/accept", tool.url))).status, 405);

  assert.deepEqual(await written(library), before, "nothing was written");
  assert.ok(trayOf(cardOf(await readerPage(tool), "huertos 6")), "the suggestion still waits");
});

test("an agent receives the accepted case like any other pinned case, labelled as the lawyer's judgment, and the suggestion in no answer", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool } = await toolWith(t, site);
  const agent = await connect(tool, t);
  await suggest(agent);
  await open(tool);
  assert.equal((await accept(tool)).status, 303);

  const { text, pinnedCases } = await provisionForAgent(agent, "huertos 6");
  const origin = new URL(tool.url).origin;
  assert.deepEqual(pinnedCases, [
    {
      name: "Comunidad Los Huertos v. Junta de Riego",
      citation: "2026 TSPR 41",
      court: "Tribunal Supremo de Puerto Rico",
      decided: "2026-03-12",
      judiciary: JUDICIARY_LINK,
      holds: HOLDS,
      pinnedOn: todayHere(),
      keptCopy: { from: JUDICIARY_LINK, fetchedOn: todayHere(), sha256: OPINION_SHA256, matchesFingerprint: true, readerLink: `${origin}/opinion/${OPINION_SHA256}.pdf` },
      notVouchedFor: NOT_VOUCHED_FOR,
    },
  ]);
  assert.match(text, /the lawyer's own judgment, not the text of the law/);
  for (const word of [A_CASE.why_it_matters, A_CASE.citation_check, "Claude Code", "accepted"]) assert.ok(!text.includes(word), word);
  assert.doesNotMatch(text, /suggest/i);
});

test("pinned cases written before suggestions could be accepted still read, in the Reader and for agents", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "additions"));
  const written = {
    identity: IDENTITY,
    addressAtTheTime: "huertos 6",
    name: "Comunidad Los Huertos v. Junta de Riego",
    citation: "2026 TSPR 41",
    court: "Tribunal Supremo de Puerto Rico",
    decided: "2026-03-12",
    courtListener: COURTLISTENER_LINK,
    holds: HOLDS,
    pinnedOn: "2026-11-20",
    keptCopy: null,
    noCopyBecause: "the site answered 404 Not Found.",
  };
  await writeFile(join(library, "additions", "huertos.json"), JSON.stringify({ alsoRead: [], notes: [], pinnedCases: [written] }));
  const site = await standIn(t, {});
  const { tool } = await toolWith(t, site, library);
  assert.doesNotMatch(tool.output(), /could not be read/);

  const pinned = pinnedOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(pinned.includes(`Comunidad Los Huertos v. Junta de Riego , 2026 TSPR 41 ( Tribunal Supremo de Puerto Rico , 2026-03-12 ) ${HOLDS}`), pinned);
  assert.doesNotMatch(pinned, /suggestion/i);

  const { pinnedCases } = await provisionForAgent(await connect(tool, t), "huertos 6");
  assert.deepEqual(pinnedCases, [
    {
      name: "Comunidad Los Huertos v. Junta de Riego",
      citation: "2026 TSPR 41",
      court: "Tribunal Supremo de Puerto Rico",
      decided: "2026-03-12",
      courtListener: COURTLISTENER_LINK,
      holds: HOLDS,
      pinnedOn: "2026-11-20",
      keptCopy: null,
      noCopyBecause: "the site answered 404 Not Found.",
      notVouchedFor: NOT_VOUCHED_FOR,
    },
  ]);
});

test("a pinned case whose record of the suggestion it began as is not one the tool knows cannot be read, and is reported", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "additions"));
  const entry = {
    identity: IDENTITY,
    addressAtTheTime: "huertos 6",
    name: "Comunidad Los Huertos v. Junta de Riego",
    citation: "2026 TSPR 41",
    court: "Tribunal Supremo de Puerto Rico",
    decided: "2026-03-12",
    courtListener: COURTLISTENER_LINK,
    holds: HOLDS,
    pinnedOn: "2026-11-20",
    keptCopy: null,
  };
  const site = await standIn(t, {});
  for (const suggestedBy of [{ agent: "Claude Code" }, { agent: "", leftAt: "2026-11-28T14:05:00.000Z" }, { agent: "Claude Code", leftAt: "2026-11-28" }, { agent: "Claude Code", leftAt: "2026-11-28T14:05:00.000Z", why: "x" }, "Claude Code"]) {
    await writeFile(join(library, "additions", "huertos.json"), JSON.stringify({ pinnedCases: [{ ...entry, suggestedBy }] }));
    const { tool } = await toolWith(t, site, library);
    assert.match(tool.output(), /case 1 in "pinnedCases" has a "suggestedBy" that is not the name of the agent that left the suggestion, "agent", and the moment it was left, "leftAt"/, JSON.stringify(suggestedBy));
    await tool.stop();
  }
});

test("an acceptance whose decision would make the suggestions file larger than the most a plain file may hold is refused, and neither file is written", async (t) => {
  const site = await standIn(t, { [OPINION_PATH]: OPINION });
  const { tool, library } = await toolWith(t, site);
  await suggest(await connect(tool, t));
  await open(tool);

  // The suggestions file, filled with dismissed cases to 30 bytes short of 8 MiB: too little room for the acceptance's decision.
  const path = join(library, "suggestions", "huertos.json");
  const stored = JSON.parse(await readFile(path, "utf8"));
  const [left] = stored.cases;
  const { keptCopy: _kept, ...plain } = left;
  const layOut = (cases: unknown[]) => `${JSON.stringify({ ...stored, cases }, null, 2)}\n`;
  const dismissed = (n: number, why: string) => ({ ...plain, citation: `2026 TSPR ${n}`, whyItMatters: why, decision: { made: "dismissed", on: "2026-03-12" } });
  const target = 8 * 1024 * 1024 - 30;
  const one = Buffer.byteLength(layOut([left, dismissed(10000, "x")]));
  const each = Buffer.byteLength(layOut([left, dismissed(10000, "x"), dismissed(10001, "x")])) - one;
  const count = 1 + Math.floor((target - one) / each);
  // What is left over goes into the fillers' reasons, one ASCII letter a byte, up to 300 letters each.
  let gap = target - (one + (count - 1) * each);
  const fillers = Array.from({ length: count }, (_, i) => {
    const extra = Math.min(gap, 299);
    gap -= extra;
    return dismissed(10000 + i, "x".repeat(1 + extra));
  });
  const full = layOut([left, ...fillers]);
  assert.equal(Buffer.byteLength(full), target);
  await writeFile(path, full);
  const before = await written(library);

  const response = await accept(tool);
  assert.equal(response.status, 413);
  assert.match(visibleText(await response.text()), /The suggestions file for huertos would grow larger than 8 MB, the most a plain file of the tool may hold\. Nothing was changed\./);
  assert.deepEqual(await written(library), before, "the case is not pinned, and the suggestions file is as it was");
});
