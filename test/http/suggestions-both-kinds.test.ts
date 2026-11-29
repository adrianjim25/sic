// Test place two: one provision with both kinds of suggestion (issues #72 and
// #73), on the running tool with the invented fixture bodies of law. An agent
// leaves a suggested case and a suggested also-read link on huertos 6; the
// lawyer accepts one and dismisses the other. The tray and the counts follow
// each decision, each decision stays in the suggestions file, and agents
// receive only what the lawyer accepted, as the lawyer's own. Nothing here
// reaches the Judiciary's site or CourtListener: the opinion comes from a
// stand-in on this machine. Expected values are written by hand from the
// fixture and the spec.
//
// This file keeps its own small helpers rather than sharing those of the
// other suggestions tests: a test file cannot be imported without running its
// tests.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { cardOf, unescapeHtml, visibleText } from "./cards.ts";
import { inventedPdf } from "./opinion-pdf.ts";
import { startTool, type RunningTool } from "./tool.ts";

const FROM_THE_READER = (url: string) => ({ origin: new URL(url).origin, "sec-fetch-site": "same-origin" });

const OPINION = inventedPdf("Comunidad Los Huertos v. Junta de Riego, opinión inventada");
const OPINION_SHA256 = createHash("sha256").update(OPINION).digest("hex");
const OPINION_PATH = "/ts/2026/2026tspr41.pdf";

const A_CASE = {
  kind: "case",
  address: "huertos 6",
  agent: "Claude Code",
  case_name: "Comunidad Los Huertos v. Junta de Riego",
  citation: "2026 TSPR 41",
  court: "Tribunal Supremo de Puerto Rico",
  decided: "2026-03-12",
  opinion_link: `https://dts.poderjudicial.pr${OPINION_PATH}`,
  why_it_matters: "Aplica el quórum del artículo 4-A a la revocación de un permiso.",
  citation_check: "CourtListener's citation check found 2026 TSPR 41 and resolved it to this case.",
};

const A_LINK = {
  kind: "also-read",
  address: "huertos 6",
  to: "huertos 4-A",
  agent: "Codex",
  reason: "El quórum del artículo 4-A decide si la revocación es válida.",
};

const HOLDS = "La revocación de un permiso exige el quórum del artículo 4-A.";

/** A stand-in for the Judiciary's site, on this machine, answering the opinion's path and 404 to the rest. */
async function standIn(t: TestContext): Promise<string> {
  const server = createServer((request, response) => {
    if (request.url === OPINION_PATH) response.writeHead(200, { "content-type": "application/pdf" }).end(OPINION);
    else response.writeHead(404, { "content-type": "text/plain" }).end("No encontrado\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert.ok(typeof address === "object" && address);
  return `http://127.0.0.1:${address.port}`;
}

/** A running tool over a fresh copy of the fixture, an agent connected to it, and both suggestions left on huertos 6. */
async function bothLeft(t: TestContext): Promise<{ tool: RunningTool; library: string; agent: Client }> {
  const library = await copyOfFixture();
  const tool = await startTool(library, { env: { LEX_WORKBENCH_OPINION_STAND_IN: await standIn(t) } });
  t.after(() => tool.stop());
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  for (const args of [A_CASE, A_LINK]) {
    const result = await agent.callTool({ name: "leave_suggestion", arguments: args });
    assert.notEqual(result.isError, true, JSON.stringify(result.content));
  }
  return { tool, library, agent };
}

async function huertos6(tool: RunningTool): Promise<{ page: string; card: string }> {
  const response = await fetch(tool.url);
  assert.equal(response.status, 200);
  const page = await response.text();
  return { page, card: cardOf(page, "huertos 6") };
}

/** A card's tray: its summary, as visible text, and its HTML, up to its list's end; undefined when it has none. */
function trayOf(card: string): { summary: string; html: string } | undefined {
  const match = /<details\b[^>]*class="suggestions"[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?<\/ul>)\s*<\/details>/.exec(card);
  return match ? { summary: visibleText(match[1]), html: match[2] } : undefined;
}

/** The tray item of the suggested case ("suggestion") or the suggested link ("suggestion suggested-link"). */
function itemOf(card: string, kind: "suggestion" | "suggestion suggested-link"): string | undefined {
  return [...(trayOf(card)?.html ?? "").matchAll(/<li\b[^>]*class="([^"]*)"[^>]*>([\s\S]*?)<\/li>/g)].find(([, className]) => className === kind)?.[2];
}

function waitingOf(page: string): string | undefined {
  const match = /<p\b[^>]*class="suggestions-waiting"[^>]*>([\s\S]*?)<\/p>/.exec(page);
  return match ? visibleText(match[1]) : undefined;
}

function formIn(html: string | undefined, className: string): { action: string; fields: URLSearchParams } {
  const form = new RegExp(`<form\\b[^>]*class="${className}"[^>]*>([\\s\\S]*?)<\\/form>`).exec(html ?? "");
  assert.ok(form, `there is a form "${className}"`);
  const action = /action="([^"]*)"/.exec(form[0])?.[1];
  assert.ok(action);
  const fields = new URLSearchParams();
  for (const [input] of form[1].matchAll(/<input\b[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(input)?.[1];
    if (name !== undefined) fields.set(name, unescapeHtml(/value="([^"]*)"/.exec(input)?.[1] ?? ""));
  }
  return { action: unescapeHtml(action), fields };
}

async function submit(tool: RunningTool, form: { action: string; fields: URLSearchParams }, typed: Record<string, string> = {}): Promise<number> {
  const body = new URLSearchParams(form.fields);
  for (const [name, value] of Object.entries(typed)) body.set(name, value);
  const response = await fetch(new URL(form.action, tool.url), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...FROM_THE_READER(tool.url) }, body, redirect: "manual" });
  return response.status;
}

/** What the suggestions file for huertos records of each suggestion's decision. */
async function decisions(library: string): Promise<{ cases: unknown[]; alsoRead: unknown[] }> {
  const file = JSON.parse(await readFile(join(library, "suggestions", "huertos.json"), "utf8")) as { cases: { decision?: unknown }[]; alsoRead: { decision?: unknown }[] };
  return { cases: file.cases.map((c) => c.decision), alsoRead: file.alsoRead.map((l) => l.decision) };
}

async function additionsOf(library: string): Promise<{ alsoRead: { reason: string }[]; pinnedCases: { citation: string }[] }> {
  return JSON.parse(await readFile(join(library, "additions", "huertos.json"), "utf8")) as { alsoRead: { reason: string }[]; pinnedCases: { citation: string }[] };
}

/** What an agent receives for huertos 6: the lawyer's additions on it, and the whole answer's text. */
async function forAgents(agent: Client): Promise<{ text: string; alsoRead: { reason: string }[]; pinnedCases: { citation: string }[]; statement: string }> {
  const result = await agent.callTool({ name: "get_provision", arguments: { address: "huertos 6" } });
  const content = Array.isArray(result.content) ? result.content : [];
  const text = String(content[0]?.text);
  const { lawyersAdditions } = JSON.parse(text) as { lawyersAdditions: { statement: string; alsoRead: { reason: string }[]; pinnedCases: { citation: string }[] } };
  return { text, ...lawyersAdditions };
}

/** Today's date on this computer, written as 2026-11-29. */
function todayHere(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

test("one provision with a suggested case and a suggested link: accepting the case and dismissing the link each leave the tray and the counts, and the file keeps both decisions", async (t) => {
  const { tool, library, agent } = await bothLeft(t);
  const before = await huertos6(tool);
  assert.equal(trayOf(before.card)?.summary, "Suggestions from agents, unchecked (2)");
  assert.equal(waitingOf(before.page), "2 suggestions from agents are waiting, unchecked. Go to the first");

  // The case is opened, so its opinion is seen, and accepted as a pinned case.
  assert.equal(await submit(tool, formIn(itemOf(before.card, "suggestion"), "open-suggestion")), 303);
  const opened = await huertos6(tool);
  assert.equal(await submit(tool, formIn(itemOf(opened.card, "suggestion"), "accept-suggestion"), { holds: HOLDS }), 303);
  const accepted = await huertos6(tool);
  assert.equal(trayOf(accepted.card)?.summary, "Suggestions from agents, unchecked (1)", "the link still waits");
  assert.equal(itemOf(accepted.card, "suggestion"), undefined, "the case has left the tray");
  assert.equal(waitingOf(accepted.page), "1 suggestion from an agent is waiting, unchecked. Go to the first");

  // The link is dismissed.
  assert.equal(await submit(tool, formIn(itemOf(accepted.card, "suggestion suggested-link"), "dismiss-suggestion")), 303);
  const after = await huertos6(tool);
  assert.equal(trayOf(after.card), undefined);
  assert.equal(waitingOf(after.page), undefined);

  assert.deepEqual(await decisions(library), { cases: [{ made: "accepted", on: todayHere() }], alsoRead: [{ made: "dismissed", on: todayHere() }] });
  const additions = await additionsOf(library);
  assert.deepEqual(additions.pinnedCases.map((c) => c.citation), ["2026 TSPR 41"]);
  assert.deepEqual(additions.alsoRead, [], "dismissing makes no link");

  // Agents receive the pinned case as the lawyer's, and nothing of either suggestion.
  const received = await forAgents(agent);
  assert.match(received.statement, /the lawyer's own judgment, not the text of the law/);
  assert.deepEqual(received.pinnedCases.map((c) => c.citation), ["2026 TSPR 41"]);
  assert.deepEqual(received.alsoRead, []);
  assert.ok(!received.text.includes(A_CASE.why_it_matters) && !received.text.includes(A_LINK.reason) && !received.text.includes("Codex"), received.text);

  // Leaving either again brings neither back.
  for (const args of [A_CASE, A_LINK]) await agent.callTool({ name: "leave_suggestion", arguments: args });
  assert.equal(trayOf((await huertos6(tool)).card), undefined);
  assert.equal(await submit(tool, formIn((await huertos6(tool)).card, "add-also-read"), { to: "huertos 5", reason: "Otra." }), 303, "the card still takes the lawyer's own links");
});

test("one provision with a suggested case and a suggested link: accepting the link and dismissing the case each leave the tray and the counts, and the file keeps both decisions", async (t) => {
  const { tool, library, agent } = await bothLeft(t);
  const before = await huertos6(tool);

  assert.equal(await submit(tool, formIn(itemOf(before.card, "suggestion suggested-link"), "accept-suggested-link"), { reason: "Leer con el 4-A: el quórum." }), 303);
  const accepted = await huertos6(tool);
  assert.equal(trayOf(accepted.card)?.summary, "Suggestions from agents, unchecked (1)", "the case still waits");
  assert.equal(itemOf(accepted.card, "suggestion suggested-link"), undefined, "the link has left the tray");
  assert.ok(itemOf(accepted.card, "suggestion")?.includes("2026 TSPR 41"));
  assert.equal(waitingOf(accepted.page), "1 suggestion from an agent is waiting, unchecked. Go to the first");

  assert.equal(await submit(tool, formIn(itemOf(accepted.card, "suggestion"), "dismiss-suggestion")), 303);
  const after = await huertos6(tool);
  assert.equal(trayOf(after.card), undefined);
  assert.equal(waitingOf(after.page), undefined);

  assert.deepEqual(await decisions(library), { cases: [{ made: "dismissed", on: todayHere() }], alsoRead: [{ made: "accepted", on: todayHere() }] });
  const additions = await additionsOf(library);
  assert.deepEqual(additions.alsoRead.map((l) => l.reason), ["Leer con el 4-A: el quórum."]);
  assert.deepEqual(additions.pinnedCases, [], "dismissing pins nothing");

  // Agents receive the also-read link as the lawyer's, and nothing of either suggestion.
  const received = await forAgents(agent);
  assert.deepEqual(received.alsoRead.map((l) => l.reason), ["Leer con el 4-A: el quórum."]);
  assert.deepEqual(received.pinnedCases, []);
  assert.ok(!received.text.includes(A_CASE.why_it_matters) && !received.text.includes(A_LINK.reason) && !received.text.includes("Codex") && !received.text.includes(OPINION_SHA256), received.text);

  for (const args of [A_CASE, A_LINK]) await agent.callTool({ name: "leave_suggestion", arguments: args });
  assert.equal(trayOf((await huertos6(tool)).card), undefined, "leaving either again brings neither back");
});
