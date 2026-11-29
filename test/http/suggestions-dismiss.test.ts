// Test place two: dismissing a suggestion (issue #70, spec #4), on the running
// tool with the invented fixture bodies of law. An agent leaves suggested cases
// through agent access, and the lawyer dismisses one with the button in its
// card's tray. It leaves the tray and the counts, and stays in the suggestions
// file marked as dismissed with the date, so leaving it again does not bring
// it back. Only the Reader's own pages can dismiss, and no agent can accept,
// dismiss, read or remove a suggestion. Expected values are written by hand
// from the fixture and the spec.
//
// This file keeps its own small helpers rather than sharing those of
// suggestions.test.ts: a test file cannot be imported without running its
// tests.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { cardOf, everyBodyPage, unescapeHtml, visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const COURTLISTENER_LINK = "https://www.courtlistener.com/opinion/1234567/comunidad-los-huertos-v-junta-de-riego/";

/** A suggested case as an agent leaves it on huertos 6, in the tool's own words for each field. */
const A_CASE = {
  kind: "case",
  address: "huertos 6",
  agent: "Claude Code",
  case_name: "Comunidad Los Huertos v. Junta de Riego",
  citation: "2026 TSPR 41",
  court: "Tribunal Supremo de Puerto Rico",
  decided: "2026-03-12",
  opinion_link: COURTLISTENER_LINK,
  why_it_matters: "Aplica el quórum del artículo 4-A a la revocación de un permiso.",
  citation_check: "CourtListener's citation check found 2026 TSPR 41 and resolved it to this case.",
};

/** A second case on huertos 6, left by another agent. */
const ANOTHER_CASE = {
  citation: "2025 TSPR 7",
  case_name: "Junta de Riego v. Parcela Norte",
  agent: "Codex",
  citation_check: "CourtListener's citation check found 2025 TSPR 7 and resolved it to this case.",
};

const RECEIVED = "The suggestion was received.";

const FROM_THE_READER = (url: string) => ({ origin: new URL(url).origin, "sec-fetch-site": "same-origin" });

async function connect(tool: RunningTool, t: TestContext): Promise<Client> {
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => client.close());
  return client;
}

/** A tool's answer: its one text, and whether it is marked as an error. */
async function call(agent: Client, name: string, args: Record<string, string> = {}): Promise<{ text: string; isError: boolean }> {
  const result = await agent.callTool({ name, arguments: args });
  const content = Array.isArray(result.content) ? result.content : [];
  assert.equal(content.length, 1, "one text answer");
  assert.equal(content[0].type, "text");
  return { text: String(content[0].text), isError: result.isError === true };
}

async function suggest(agent: Client, changes: Record<string, string> = {}): Promise<{ text: string; isError: boolean }> {
  return call(agent, "leave_suggestion", { ...A_CASE, ...changes });
}

/** Both fixture bodies of law's Reader pages, one after another: since issue #58 each is on its own page. */
async function readerPage(tool: RunningTool): Promise<string> {
  return everyBodyPage(tool.url);
}

/** A card's tray of suggestions: its summary and what it holds, as visible text, and its HTML; undefined when it has none. */
function trayOf(card: string): { summary: string; detail: string; html: string } | undefined {
  const match = /<details\b[^>]*class="suggestions"[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/.exec(card);
  if (!match) return undefined;
  return { summary: visibleText(match[1]), detail: visibleText(match[2]), html: match[2] };
}

/** The line at the top of the Reader that counts the suggestions waiting, as visible text, and where its link leads. */
function waitingOf(page: string): { text: string; href: string | undefined } | undefined {
  const match = /<p\b[^>]*class="suggestions-waiting"[^>]*>([\s\S]*?)<\/p>/.exec(page);
  if (!match) return undefined;
  return { text: visibleText(match[1]), href: /href="([^"]*)"/.exec(match[1])?.[1] };
}

/** The dismiss form of the suggestion in a card's tray that names this citation: its action and its fields as the page fills them. */
function dismissFormFor(card: string, citation: string): { action: string; fields: URLSearchParams } {
  const tray = trayOf(card);
  assert.ok(tray, "the card has a tray");
  const item = [...tray.html.matchAll(/<li\b[^>]*class="suggestion"[^>]*>([\s\S]*?)<\/li>/g)].find(([, inner]) => visibleText(inner).includes(citation));
  assert.ok(item, `the tray holds ${citation}`);
  const form = /<form\b[^>]*class="dismiss-suggestion"[^>]*>([\s\S]*?)<\/form>/.exec(item[1]);
  assert.ok(form, `the suggestion of ${citation} has a dismiss button`);
  assert.match(form[0], /method="post"/);
  assert.match(visibleText(form[1]), /^Dismiss$/);
  const action = /action="([^"]*)"/.exec(form[0])?.[1];
  assert.ok(action, "the form has an action");
  const fields = new URLSearchParams();
  for (const [input] of form[1].matchAll(/<input\b[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(input)?.[1];
    if (name !== undefined) fields.set(name, unescapeHtml(/value="([^"]*)"/.exec(input)?.[1] ?? ""));
  }
  return { action: unescapeHtml(action), fields };
}

/** Submits a form as the lawyer's browser does from the Reader's page, unless other headers are given. */
async function submit(tool: RunningTool, form: { action: string; fields: URLSearchParams }, headers: Record<string, string> = FROM_THE_READER(tool.url)) {
  return fetch(new URL(form.action, tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...headers },
    body: form.fields,
    redirect: "manual",
  });
}

interface StoredCase {
  identity: string;
  citation: string;
  agent: string;
  decision?: unknown;
}

async function storedCases(library: string, shortName: string): Promise<StoredCase[]> {
  return (JSON.parse(await readFile(join(library, "suggestions", `${shortName}.json`), "utf8")) as { cases: StoredCase[] }).cases;
}

/** Today's date on this computer, written as 2026-11-29. */
function todayHere(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

test("dismissing a suggestion in the Reader takes it out of the tray and the counts, and the file keeps it, marked as dismissed with the date", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);
  await suggest(agent);
  await suggest(agent, ANOTHER_CASE);
  await suggest(agent, { address: "riego 3" });

  const before = await readerPage(tool);
  assert.equal(trayOf(cardOf(before, "huertos 6"))?.summary, "Suggestions from agents, unchecked (2)");
  assert.deepEqual(waitingOf(before), { text: "3 suggestions from agents are waiting, unchecked. Go to the first", href: "#huertos-6" });

  const response = await submit(tool, dismissFormFor(cardOf(before, "huertos 6"), "2026 TSPR 41"));
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/#huertos-6", "back to the card");

  const after = await readerPage(tool);
  const tray = trayOf(cardOf(after, "huertos 6"));
  assert.equal(tray?.summary, "Suggestions from agents, unchecked (1)");
  assert.ok(!tray?.detail.includes("2026 TSPR 41"), tray?.detail);
  assert.ok(tray?.detail.includes("2025 TSPR 7"), tray?.detail);
  assert.deepEqual(waitingOf(after), { text: "2 suggestions from agents are waiting, unchecked. Go to the first", href: "#huertos-6" });

  // Kept in the file, in its place, marked as dismissed with the date; the other is still waiting.
  const kept = await storedCases(library, "huertos");
  assert.deepEqual(
    kept.map((c) => [c.citation, c.decision]),
    [
      ["2026 TSPR 41", { made: "dismissed", on: todayHere() }],
      ["2025 TSPR 7", undefined],
    ],
  );
  const text = await readFile(join(library, "suggestions", "huertos.json"), "utf8");
  assert.ok(text.includes(`\n      "decision": {\n        "made": "dismissed",\n        "on": "${todayHere()}"\n      }\n`), "one field to a line, so the change shows plainly in git");

  // Dismissing the card's last one takes its tray away, and the top line leads to the next card with one.
  assert.equal((await submit(tool, dismissFormFor(cardOf(after, "huertos 6"), "2025 TSPR 7"))).status, 303);
  const emptied = await readerPage(tool);
  assert.equal(trayOf(cardOf(emptied, "huertos 6")), undefined, "no tray once none waits");
  assert.deepEqual(waitingOf(emptied), { text: "1 suggestion from an agent is waiting, unchecked. Go to the first", href: "/?body=riego#riego-3" });

  // A page shown before the dismissal, in another tab, dismisses nothing twice: it says so and changes nothing.
  const fileBefore = await readFile(join(library, "suggestions", "huertos.json"), "utf8");
  const again = await submit(tool, dismissFormFor(cardOf(before, "huertos 6"), "2026 TSPR 41"));
  assert.equal(again.status, 409);
  assert.match(visibleText(await again.text()), new RegExp(`That suggestion was already dismissed on ${todayHere()}\\. Nothing was changed\\.`));
  assert.equal(await readFile(join(library, "suggestions", "huertos.json"), "utf8"), fileBefore);

  // Once the tool is started again, it reads the dismissal back from the file.
  await agent.close();
  await tool.stop();
  const restarted = await startTool(library);
  t.after(() => restarted.stop());
  const page = await readerPage(restarted);
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined);
  assert.equal(trayOf(cardOf(page, "riego 3"))?.summary, "Suggestions from agents, unchecked (1)");
  assert.doesNotMatch(restarted.output(), /suggestions file for huertos could not be read/);
});

test("leaving a dismissed suggestion again does not bring it back, and the agent is told only that it was received", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);
  await suggest(agent);
  await submit(tool, dismissFormFor(cardOf(await readerPage(tool), "huertos 6"), "2026 TSPR 41"));
  const fileBefore = await readFile(join(library, "suggestions", "huertos.json"), "utf8");

  // The same citation on the same provision, in other capitals, from another agent.
  assert.deepEqual(await suggest(agent), { text: RECEIVED, isError: false });
  assert.deepEqual(await suggest(agent, { citation: "2026 tspr 41", agent: "Codex" }), { text: RECEIVED, isError: false });

  const page = await readerPage(tool);
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined, "it stays out of the tray");
  assert.equal(waitingOf(page), undefined, "and out of the counts");
  assert.equal(await readFile(join(library, "suggestions", "huertos.json"), "utf8"), fileBefore, "the file is unchanged");

  // The same citation on another provision is another suggestion.
  assert.deepEqual(await suggest(agent, { address: "huertos 5" }), { text: RECEIVED, isError: false });
  assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 5"))?.summary, "Suggestions from agents, unchecked (1)");
});

test("the same citation written with other spacing or with periods is the same suggestion: dismissed, it stays out of the tray", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  // While it waits, the same case written another way is not a second suggestion.
  await suggest(agent);
  assert.deepEqual(await suggest(agent, { citation: "2026 T.S.P.R. 41", agent: "Codex" }), { text: RECEIVED, isError: false });
  assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 6"))?.summary, "Suggestions from agents, unchecked (1)");

  await submit(tool, dismissFormFor(cardOf(await readerPage(tool), "huertos 6"), "2026 TSPR 41"));
  const file = join(library, "suggestions", "huertos.json");
  const fileBefore = await readFile(file, "utf8");

  // Repeated spaces, a non-breaking space, a narrow one, periods and capitals: each is the dismissed case.
  for (const citation of ["2026  TSPR 41", "2026\u00a0TSPR\u00a041", "2026 TSPR\u202f41", "2026 T.S.P.R. 41", "2026   t.s.p.r.  41"]) {
    assert.deepEqual(await suggest(agent, { citation, agent: "Codex" }), { text: RECEIVED, isError: false }, JSON.stringify(citation));
  }
  const page = await readerPage(tool);
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined, "it does not come back to the tray");
  assert.equal(waitingOf(page), undefined, "nor to the counts");
  assert.equal(await readFile(file, "utf8"), fileBefore, "the file is unchanged");

  // The same case on another provision is still its own suggestion.
  assert.deepEqual(await suggest(agent, { address: "huertos 5", citation: "2026  TSPR 41" }), { text: RECEIVED, isError: false });
  const elsewhere = trayOf(cardOf(await readerPage(tool), "huertos 5"));
  assert.equal(elsewhere?.summary, "Suggestions from agents, unchecked (1)");
});

test("a suggestions file holding a dismissed case and the same case written another way cannot be read, is left as it is, and says which entry to keep", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "suggestions"));
  const entry = {
    identity: "huertos 6 from compilacion-2025",
    addressAtTheTime: "huertos 6",
    name: "Comunidad Los Huertos v. Junta de Riego",
    citation: "2026 TSPR 41",
    court: "Tribunal Supremo de Puerto Rico",
    decided: "2026-03-12",
    link: COURTLISTENER_LINK,
    whyItMatters: "Aplica el quórum del artículo 4-A a la revocación de un permiso.",
    citationCheck: "CourtListener's citation check found 2026 TSPR 41.",
    agent: "Claude Code",
    leftAt: "2026-11-28T14:05:00.000Z",
  };
  const file = join(library, "suggestions", "huertos.json");
  const written = JSON.stringify({ cases: [{ ...entry, decision: { made: "dismissed", on: "2026-11-29" } }, { ...entry, citation: "2026  T.S.P.R. 41", agent: "Codex" }] }, null, 2);
  await writeFile(file, written);
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  assert.match(
    tool.output(),
    /The suggestions file for huertos could not be read: case 2 in "cases" is a second suggestion of 2026 {2}T\.S\.P\.R\. 41 on huertos 6\. Case 1 is the same case\. Remove the one that has no "decision", so the lawyer's decision is kept\./,
  );
  const page = await readerPage(tool);
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined, "the waiting copy is not shown");
  // The tool never rewrites a file it cannot read, so the dismissal stays on disk.
  assert.equal((await suggest(agent, { address: "huertos 5" })).isError, true);
  assert.equal(await readFile(file, "utf8"), written, "left as it is");
});

test("a Court of Appeals docket number written with or without hyphens or spaces is the same suggestion, in either order", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);
  // The Court of Appeals' rulings are known on CourtListener by docket number only (#68).
  const ruling = { court: "Tribunal de Apelaciones", case_name: "Junta de Riego v. Parcela Norte" };

  // Dismiss the plain form on huertos 6, then leave the hyphenated one; dismiss the hyphenated form on riego 3, then leave the plain one.
  await suggest(agent, { ...ruling, citation: "KLAN202400781" });
  await suggest(agent, { ...ruling, address: "riego 3", citation: "KLCE-2024-01352" });
  const before = await readerPage(tool);
  assert.deepEqual(waitingOf(before), { text: "2 suggestions from agents are waiting, unchecked. Go to the first", href: "#huertos-6" });
  assert.equal((await submit(tool, dismissFormFor(cardOf(before, "huertos 6"), "KLAN202400781"))).status, 303);
  assert.equal((await submit(tool, dismissFormFor(cardOf(before, "riego 3"), "KLCE-2024-01352"))).status, 303);
  const files = await Promise.all(["huertos", "riego"].map((name) => readFile(join(library, "suggestions", `${name}.json`), "utf8")));

  for (const citation of ["KLAN-2024-00781", "klan 2024 00781", "KLAN 2024-00781", "KLAN 2024‑00781"]) {
    assert.deepEqual(await suggest(agent, { ...ruling, citation, agent: "Codex" }), { text: RECEIVED, isError: false }, citation);
  }
  for (const citation of ["KLCE202401352", "klce 2024 01352"]) {
    assert.deepEqual(await suggest(agent, { ...ruling, address: "riego 3", citation, agent: "Codex" }), { text: RECEIVED, isError: false }, citation);
  }
  const page = await readerPage(tool);
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined, "the plain form, dismissed, does not come back as the hyphenated one");
  assert.equal(trayOf(cardOf(page, "riego 3")), undefined, "nor the hyphenated form as the plain one");
  assert.equal(waitingOf(page), undefined, "and the counts stay at none");
  assert.deepEqual(await Promise.all(["huertos", "riego"].map((name) => readFile(join(library, "suggestions", `${name}.json`), "utf8"))), files, "the files are unchanged");

  // Another docket number is another case.
  assert.deepEqual(await suggest(agent, { ...ruling, citation: "KLAN-2024-00782" }), { text: RECEIVED, isError: false });
  assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 6"))?.summary, "Suggestions from agents, unchecked (1)");
});

test("a suggestions file holding a dismissed docket number and the same one hyphenated cannot be read, is left as it is, and says which entry to keep", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "suggestions"));
  const entry = {
    identity: "huertos 6 from compilacion-2025",
    addressAtTheTime: "huertos 6",
    name: "Junta de Riego v. Parcela Norte",
    citation: "KLAN-2024-00781",
    court: "Tribunal de Apelaciones",
    decided: "2024-09-30",
    link: COURTLISTENER_LINK,
    whyItMatters: "Aplica el quórum del artículo 4-A a la revocación de un permiso.",
    citationCheck: "CourtListener's citation check found KLAN202400781.",
    agent: "Claude Code",
    leftAt: "2026-11-28T14:05:00.000Z",
  };
  const file = join(library, "suggestions", "huertos.json");
  const written = JSON.stringify({ cases: [{ ...entry, citation: "KLAN202400781", agent: "Codex" }, { ...entry, decision: { made: "dismissed", on: "2026-11-29" } }] }, null, 2);
  await writeFile(file, written);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  assert.match(
    tool.output(),
    /The suggestions file for huertos could not be read: case 2 in "cases" is a second suggestion of KLAN-2024-00781 on huertos 6\. Case 1 is the same case\. Remove the one that has no "decision", so the lawyer's decision is kept\./,
  );
  const page = await readerPage(tool);
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined, "the waiting copy is not shown");
  assert.equal(waitingOf(page), undefined);
  assert.equal(await readFile(file, "utf8"), written, "left as it is, with the dismissal");
});

test("a dismiss request that does not come from the Reader's pages, or comes from another origin, is refused and changes nothing", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);
  await suggest(agent);
  const file = join(library, "suggestions", "huertos.json");
  const fileBefore = await readFile(file, "utf8");
  const dismiss = dismissFormFor(cardOf(await readerPage(tool), "huertos 6"), "2026 TSPR 41");

  const attempts: Record<string, string>[] = [
    {},
    { origin: "http://evil.example" },
    { origin: "null" },
    { origin: new URL(tool.url).origin, "sec-fetch-site": "cross-site" },
    { origin: new URL(tool.url).origin, "sec-fetch-site": "same-site" },
  ];
  for (const headers of attempts) {
    const response = await submit(tool, dismiss, headers);
    assert.equal(response.status, 403, JSON.stringify(headers));
    assert.match(await response.text(), /Writing is refused unless it comes from the Reader's own pages\. Nothing was changed\./);
  }
  assert.equal((await fetch(new URL(dismiss.action, tool.url))).status, 405, "a link followed in the browser dismisses nothing");
  const notAForm = await fetch(new URL(dismiss.action, tool.url), {
    method: "POST",
    headers: { "content-type": "application/json", ...FROM_THE_READER(tool.url) },
    body: JSON.stringify(Object.fromEntries(dismiss.fields)),
    redirect: "manual",
  });
  assert.equal(notAForm.status, 415);

  // A suggestion that is not in the file, or a provision that is not in the Library, is refused too.
  const unknown = await submit(tool, { action: dismiss.action, fields: new URLSearchParams({ ...Object.fromEntries(dismiss.fields), citation: "2024 TSPR 1" }) });
  assert.equal(unknown.status, 404);
  assert.match(visibleText(await unknown.text()), /That suggestion is not in the suggestions file\. Nothing was changed\./);
  const nowhere = await submit(tool, { action: dismiss.action, fields: new URLSearchParams({ ...Object.fromEntries(dismiss.fields), identity: "huertos 99 from compilacion-2025" }) });
  assert.equal(nowhere.status, 404);

  assert.equal(await readFile(file, "utf8"), fileBefore, "the file is unchanged");
  assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 6"))?.summary, "Suggestions from agents, unchecked (1)", "it still waits");
});

test("agent access offers no tool to accept, dismiss, read or remove a suggestion, and a dismissed suggestion is in no agent answer", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  const { tools } = await agent.listTools();
  // leave_suggestion is the one tool that touches suggestions, and it only leaves one.
  const touching = tools.filter((tool) => /suggest/i.test(`${tool.name} ${tool.description ?? ""}`)).map((tool) => tool.name);
  assert.deepEqual(touching, ["leave_suggestion"]);
  for (const tool of tools) assert.doesNotMatch(tool.name, /accept|dismiss|remove|delete|decide/i, tool.name);
  const leave = tools.find((tool) => tool.name === "leave_suggestion");
  assert.deepEqual(
    Object.keys(leave?.inputSchema.properties ?? {}).sort(),
    ["address", "agent", "case_name", "citation", "citation_check", "court", "decided", "kind", "opinion_link", "reason", "to", "why_it_matters"],
    "it takes no decision",
  );

  const asks: [string, Record<string, string>][] = [
    ["get_provision", { address: "huertos 6" }],
    ["list_bodies_of_law", {}],
    ["list_chapters", { body_of_law: "huertos" }],
    ["list_provisions", { body_of_law: "huertos" }],
    ["search", { words: "revocación" }],
    ["check_quote", { address: "huertos 6", words: "revocación" }],
  ];
  const answers = async () => Promise.all(asks.map(([name, args]) => call(agent, name, args)));
  const before = await answers();

  await suggest(agent);
  await submit(tool, dismissFormFor(cardOf(await readerPage(tool), "huertos 6"), "2026 TSPR 41"));

  assert.deepEqual(await answers(), before, "every answer is as it was");
  for (const { text } of await answers()) assert.ok(!text.includes("2026 TSPR 41") && !/dismiss/i.test(text), text);
});

test("a suggestions file whose decision the tool does not know cannot be read, and is reported", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "suggestions"));
  const entry = {
    identity: "huertos 6 from compilacion-2025",
    addressAtTheTime: "huertos 6",
    name: "Comunidad Los Huertos v. Junta de Riego",
    citation: "2026 TSPR 41",
    court: "Tribunal Supremo de Puerto Rico",
    decided: "2026-03-12",
    link: COURTLISTENER_LINK,
    whyItMatters: "Aplica el quórum del artículo 4-A a la revocación de un permiso.",
    citationCheck: "CourtListener's citation check found 2026 TSPR 41.",
    agent: "Claude Code",
    leftAt: "2026-11-28T14:05:00.000Z",
  };
  const cases: [unknown, RegExp][] = [
    [{ made: "ignored", on: "2026-11-29" }, /case 1 in "cases" has a "decision" the tool does not know: it is not "dismissed" or "accepted" with the date it was made, written as 2026-11-29\./],
    [{ made: "dismissed" }, /case 1 in "cases" has a "decision" the tool does not know/],
    [{ made: "dismissed", on: "29 de noviembre" }, /case 1 in "cases" has a "decision" the tool does not know/],
    [{ made: "dismissed", on: "2026-11-29", by: "Codex" }, /case 1 in "cases" has a "decision" the tool does not know/],
    ["dismissed", /case 1 in "cases" has a "decision" the tool does not know/],
  ];
  for (const [decision, reported] of cases) {
    await writeFile(join(library, "suggestions", "huertos.json"), JSON.stringify({ cases: [{ ...entry, decision }] }));
    const tool = await startTool(library);
    t.after(() => tool.stop());
    assert.match(tool.output(), reported, JSON.stringify(decision));
    await tool.stop();
  }

  // One the tool knows is read, and its suggestion is not shown. Nor is it reported: a dismissed suggestion
  // whose provision has left the Library, or that sits in another body of law's file, is decided, not lost.
  const dismissed = { made: "dismissed", on: "2026-11-29" };
  await writeFile(
    join(library, "suggestions", "huertos.json"),
    JSON.stringify({ cases: [{ ...entry, decision: dismissed }, { ...entry, identity: "huertos 99 from compilacion-2025", addressAtTheTime: "huertos 99", decision: dismissed }] }),
  );
  await writeFile(join(library, "suggestions", "riego.json"), JSON.stringify({ cases: [{ ...entry, identity: "huertos 5 from compilacion-2025", addressAtTheTime: "huertos 5", decision: dismissed }] }));
  const tool = await startTool(library);
  t.after(() => tool.stop());
  assert.doesNotMatch(tool.output(), /could not be read/);
  const page = await readerPage(tool);
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined);
  assert.equal(trayOf(cardOf(page, "huertos 5")), undefined);
  assert.equal(waitingOf(page), undefined);
  const problems = [...page.matchAll(/<p class="problem">([\s\S]*?)<\/p>/g)].map(([, problem]) => visibleText(problem));
  assert.deepEqual(problems.filter((problem) => problem.includes("2026 TSPR 41")), [], "no problem names a dismissed suggestion");
});
