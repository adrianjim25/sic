// Test place two: suggested also-read links (issue #73, spec #4), on the
// running tool with the invented fixture bodies of law. An agent leaves an
// also-read link from one provision to another, with a one-line reason,
// through agent access; the lawyer sees it in the tray of the provision it
// starts from, marked as an agent's and unchecked, and accepts it, with the
// reason edited, or dismisses it. Accepted, it is an also-read link like any
// other, made only from the Reader's own pages, and agents receive it as the
// lawyer's judgment; until then it is in no agent answer. Expected values are
// written by hand from the fixture and the spec.
//
// This file keeps its own small helpers rather than sharing those of the
// other suggestions tests: a test file cannot be imported without running its
// tests.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { access, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { approveLaw7 } from "../fixtures/renumbering.ts";
import { cardOf, everyBodyPage, unescapeHtml, visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

/** A suggested also-read link as an agent leaves it, from huertos 6 to huertos 4-A, in the tool's own words for each field. */
const A_LINK = {
  kind: "also-read",
  address: "huertos 6",
  to: "huertos 4-A",
  agent: "Claude Code",
  reason: "El quórum del artículo 4-A decide si la revocación es válida.",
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

/** Leaves A_LINK with the changes given; a change to undefined leaves that field out. */
async function suggest(agent: Client, changes: Record<string, string | undefined> = {}): Promise<{ text: string; isError: boolean }> {
  const args: Record<string, string> = {};
  for (const [name, value] of Object.entries({ ...A_LINK, ...changes })) if (value !== undefined) args[name] = value;
  return call(agent, "leave_suggestion", args);
}

/** Both fixture bodies of law's Reader pages, one after another: since issue #58 each is on its own page. */
async function readerPage(tool: RunningTool): Promise<string> {
  return everyBodyPage(tool.url);
}

/** A card's tray of suggestions: its summary and what it holds, as visible text, and its HTML; undefined when it has none. It ends with its list. */
function trayOf(card: string): { summary: string; detail: string; html: string } | undefined {
  const match = /<details\b[^>]*class="suggestions"[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?<\/ul>)\s*<\/details>/.exec(card);
  if (!match) return undefined;
  return { summary: visibleText(match[1]), detail: visibleText(match[2]), html: match[2] };
}

/** The suggested links in a card's tray, each as its visible text and its HTML. */
function suggestedLinksIn(card: string): { text: string; html: string }[] {
  const tray = trayOf(card);
  if (!tray) return [];
  return [...tray.html.matchAll(/<li\b[^>]*class="suggestion suggested-link"[^>]*>([\s\S]*?)<\/li>/g)].map(([, inner]) => ({ text: visibleText(inner), html: inner }));
}

/** The line at the top of the Reader that counts the suggestions waiting, as visible text, and where its link leads. */
function waitingOf(page: string): { text: string; href: string | undefined } | undefined {
  const match = /<p\b[^>]*class="suggestions-waiting"[^>]*>([\s\S]*?)<\/p>/.exec(page);
  if (!match) return undefined;
  return { text: visibleText(match[1]), href: /href="([^"]*)"/.exec(match[1])?.[1] };
}

/** A form by its class in some HTML: its action and its fields as the page fills them. */
function formIn(html: string, className: string): { action: string; fields: URLSearchParams } {
  const form = new RegExp(`<form\\b[^>]*class="${className}"[^>]*>([\\s\\S]*?)<\\/form>`).exec(html);
  assert.ok(form, `there is a form "${className}"`);
  assert.match(form[0], /method="post"/);
  const action = /action="([^"]*)"/.exec(form[0])?.[1];
  assert.ok(action, "the form has an action");
  const fields = new URLSearchParams();
  for (const [input] of form[1].matchAll(/<input\b[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(input)?.[1];
    if (name !== undefined) fields.set(name, unescapeHtml(/value="([^"]*)"/.exec(input)?.[1] ?? ""));
  }
  return { action: unescapeHtml(action), fields };
}

/** The accept form of the one suggested link on a card. */
const acceptFormOn = (card: string) => formIn(onlyLinkOn(card).html, "accept-suggested-link");
/** The dismiss form of the one suggested link on a card. */
const dismissFormOn = (card: string) => formIn(onlyLinkOn(card).html, "dismiss-suggestion");

function onlyLinkOn(card: string): { text: string; html: string } {
  const links = suggestedLinksIn(card);
  assert.equal(links.length, 1, "one suggested link in the tray");
  return links[0];
}

/** Submits a form as the lawyer's browser does from the Reader's page, with the fields typed into it, unless other headers are given. */
async function submit(tool: RunningTool, form: { action: string; fields: URLSearchParams }, typed: Record<string, string> = {}, headers: Record<string, string> = FROM_THE_READER(tool.url)) {
  const body = new URLSearchParams(form.fields);
  for (const [name, value] of Object.entries(typed)) body.set(name, value);
  return fetch(new URL(form.action, tool.url), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...headers }, body, redirect: "manual" });
}

/** The "Also read" block at the top of a card, its label and links without the form that adds one, as visible text. */
function alsoReadOf(card: string): string {
  const block = /<div\b[^>]*class="also-read[^"]*"[^>]*>([\s\S]*?)<details class="add-also-read-form">/.exec(card)?.[1];
  return block === undefined ? "" : visibleText(block);
}

interface StoredLink {
  from: { identity: string; addressAtTheTime: string };
  to: { identity: string; addressAtTheTime: string };
  reason: string;
  agent: string;
  leftAt: string;
  decision?: unknown;
}

async function storedLinks(library: string, shortName: string): Promise<StoredLink[]> {
  return (JSON.parse(await readFile(join(library, "suggestions", `${shortName}.json`), "utf8")) as { alsoRead: StoredLink[] }).alsoRead;
}

const exists = (path: string) => access(path).then(() => true, () => false);

/** Today's date on this computer, written as 2026-11-29. */
function todayHere(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

test("a suggested also-read link left through agent access shows in the tray of the provision it starts from, as an agent's, unchecked, naming the other provision", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  const before = Date.now();
  assert.deepEqual(await suggest(agent), { text: RECEIVED, isError: false }, "the agent is told only that it was received");
  const after = Date.now();

  const page = await readerPage(tool);
  const card = cardOf(page, "huertos 6");
  const tray = trayOf(card);
  assert.equal(tray?.summary, "Suggestions from agents, unchecked (1)");
  const [link] = suggestedLinksIn(card);
  assert.ok(link, "the tray holds the suggested link");
  assert.match(tray?.html ?? "", /<li\b[^>]*class="suggestion suggested-link"[^>]*data-whose="agent"/);
  assert.ok(link.text.includes("An agent's suggestion, unchecked."), link.text);
  assert.ok(link.text.includes("Left by Claude Code at"), link.text);
  const at = /<time datetime="([^"]+)"/.exec(link.html)?.[1] ?? "";
  assert.ok(Date.parse(at) >= before - 1000 && Date.parse(at) <= after + 1000, `the time it was left, ${at}`);
  assert.ok(link.text.includes("Also read Artículo 4-A"), link.text);
  assert.match(link.html, /<a\b[^>]*href="#huertos-4-A"[^>]*>/, "a link to the other provision's card");
  assert.ok(link.text.includes("Why, as the agent says: El quórum del artículo 4-A decide si la revocación es válida."), link.text);
  assert.ok(tray?.detail.includes("A suggested also-read link is the agent's reading of the two provisions: neither yours nor the text of the law."), tray?.detail);

  // Apart from the lawyer's own links: the card has none yet.
  assert.equal(alsoReadOf(card), "Also read your links, not the text");
  // Only the provision it starts from has it; the other has no tray.
  assert.equal(trayOf(cardOf(page, "huertos 4-A")), undefined);
  assert.deepEqual(waitingOf(page), { text: "1 suggestion from an agent is waiting, unchecked. Go to the first", href: "#huertos-6" });

  // Kept in the suggestions file, by identity and the address at the time; nothing is written to the additions.
  const text = await readFile(join(library, "suggestions", "huertos.json"), "utf8");
  assert.ok(text.includes('\n      "reason": "El quórum del artículo 4-A decide si la revocación es válida.",\n'), "one field to a line");
  const [kept] = await storedLinks(library, "huertos");
  assert.deepEqual(
    { ...kept, leftAt: undefined },
    {
      from: { identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" },
      to: { identity: "huertos 4-A from compilacion-2025", addressAtTheTime: "huertos 4-A" },
      reason: "El quórum del artículo 4-A decide si la revocación es válida.",
      agent: "Claude Code",
      leftAt: undefined,
    },
  );
  assert.equal(kept.leftAt, at);
  assert.equal(await exists(join(library, "additions", "huertos.json")), false, "nothing is written to the additions");

  // A link to another body of law's provision is kept in the file of the one it starts from.
  assert.deepEqual(await suggest(agent, { to: "riego 2" }), { text: RECEIVED, isError: false });
  assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 6"))?.summary, "Suggestions from agents, unchecked (2)");
  assert.equal(await exists(join(library, "suggestions", "riego.json")), false);
});

test("a suggested link naming a provision the Library does not hold, or linking a provision to itself, is refused with the reason, and nothing is written", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  const refusals: [Record<string, string | undefined>, string][] = [
    [{ to: "huertos 99" }, "No provision or rule group has the address “huertos 99” in the Library."],
    [{ address: "huertos 99" }, "No provision or rule group has the address “huertos 99” in the Library."],
    [{ to: "huertos 6" }, "A provision or rule group cannot be linked to itself."],
    [{ to: " huertos  6 " }, "A provision or rule group cannot be linked to itself."],
    [{ to: undefined }, "A suggested also-read link needs the address of the provision or rule group it leads to, such as rpc 52.2."],
    [{ address: undefined }, "A suggestion needs the address of the provision or rule group it is left on, such as rpc 52.2."],
    [{ reason: undefined }, "A suggested also-read link needs a reason of one line, up to 300 characters."],
    [{ reason: "Una línea.\nY otra." }, "A suggested also-read link needs a reason of one line, up to 300 characters."],
    [{ reason: "x".repeat(301) }, "A suggested also-read link needs a reason of one line, up to 300 characters."],
    [{ agent: undefined }, "A suggestion needs the name of the agent that leaves it, on one line, up to 100 characters."],
  ];
  for (const [changes, reason] of refusals) {
    assert.deepEqual(await suggest(agent, changes), { text: `The suggestion was refused: ${reason} Nothing was written.`, isError: true }, JSON.stringify(changes));
  }
  assert.equal(await exists(join(library, "suggestions")), false, "no suggestions file is written");
  assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 6")), undefined);
});

test("accepting with an edited reason makes an also-read link carrying the lawyer's reason; the suggestion leaves the tray and stays in the file as accepted", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);
  await suggest(agent);

  // The accept form is the also-read form, with the agent's reason filled in for the lawyer to edit.
  const card = cardOf(await readerPage(tool), "huertos 6");
  const accept = acceptFormOn(card);
  assert.equal(accept.fields.get("reason"), "El quórum del artículo 4-A decide si la revocación es válida.");
  assert.match(onlyLinkOn(card).html, /<input\b[^>]*name="reason"[^>]*maxlength="300"[^>]*required/);

  const response = await submit(tool, accept, { reason: "Leer con el 4-A: el quórum." });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/#huertos-6", "back to the card");

  const page = await readerPage(tool);
  const after = cardOf(page, "huertos 6");
  assert.equal(alsoReadOf(after), "Also read your links, not the text Artículo 4-A Leer con el 4-A: el quórum. Edit Reason Save Remove this link");
  assert.equal(trayOf(after), undefined, "the suggestion leaves the tray");
  assert.equal(waitingOf(page), undefined, "and the counts");

  // The link is the lawyer's, in the additions file, with the reason as the lawyer submitted it, naming the suggestion it came from.
  const [kept] = await storedLinks(library, "huertos");
  const additions = JSON.parse(await readFile(join(library, "additions", "huertos.json"), "utf8")) as { alsoRead: unknown[] };
  assert.deepEqual(additions.alsoRead, [
    {
      from: { identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" },
      to: { identity: "huertos 4-A from compilacion-2025", addressAtTheTime: "huertos 4-A" },
      reason: "Leer con el 4-A: el quórum.",
      suggestedBy: { agent: "Claude Code", leftAt: kept.leftAt, acceptedOn: todayHere() },
    },
  ]);
  // The suggestion stays in its file, with the agent's own reason, marked as accepted with the date.
  assert.equal(kept.reason, "El quórum del artículo 4-A decide si la revocación es válida.");
  assert.deepEqual(kept.decision, { made: "accepted", on: todayHere() });

  // A page shown before the acceptance, in another tab, accepts nothing twice.
  const files = await Promise.all(["additions", "suggestions"].map((folder) => readFile(join(library, folder, "huertos.json"), "utf8")));
  const again = await submit(tool, accept, { reason: "Otra razón." });
  assert.equal(again.status, 409);
  assert.match(visibleText(await again.text()), new RegExp(`That suggestion was already accepted on ${todayHere()}\\. Nothing was changed\\.`));
  assert.deepEqual(await Promise.all(["additions", "suggestions"].map((folder) => readFile(join(library, folder, "huertos.json"), "utf8"))), files, "nothing is written");

  // Once the tool is started again, it reads the acceptance back from the file.
  await agent.close();
  await tool.stop();
  const restarted = await startTool(library);
  t.after(() => restarted.stop());
  assert.equal(trayOf(cardOf(await readerPage(restarted), "huertos 6")), undefined);
  assert.doesNotMatch(restarted.output(), /could not be read/);
});

test("accepting with no reason, or from a page shown before a renumbering, is refused, and nothing is written", async (t) => {
  const library = await copyOfFixture();
  const first = await startTool(library);
  t.after(() => first.stop());
  const agent = await connect(first, t);
  await suggest(agent, { address: "riego 1", to: "riego 3" });
  const shown = acceptFormOn(cardOf(await readerPage(first), "riego 1"));
  const suggestionsBefore = await readFile(join(library, "suggestions", "riego.json"), "utf8");

  for (const reason of ["", "   ", "Una línea.\nY otra."]) {
    const response = await submit(first, shown, { reason });
    assert.equal(response.status, 400, JSON.stringify(reason));
    assert.match(visibleText(await response.text()), /An also-read link needs a reason of one line, up to 300 characters\. Nothing was changed\./);
  }
  assert.equal(await exists(join(library, "additions", "riego.json")), false, "no link is written");
  assert.equal(await readFile(join(library, "suggestions", "riego.json"), "utf8"), suggestionsBefore, "the suggestion still waits");
  await agent.close();
  await first.stop();

  // Ley 7-2026 moves the former Norma 3 to Norma 4. The page shown before says nothing of it, so it is refused.
  await approveLaw7(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const response = await submit(tool, shown);
  assert.equal(response.status, 409);
  assert.match(
    visibleText(await response.text()),
    /The Library's numbering has changed since this page showed it: a law renumbered provisions\. Read the page again and accept the link from there\. Nothing was changed\./,
  );
  assert.equal(await exists(join(library, "additions", "riego.json")), false, "no link is written");
  assert.equal(await readFile(join(library, "suggestions", "riego.json"), "utf8"), suggestionsBefore, "the suggestion still waits");

  // From the page as it is now, the link goes to the provision the agent named, under its number today.
  const accepted = await submit(tool, acceptFormOn(cardOf(await readerPage(tool), "riego 1")));
  assert.equal(accepted.status, 303);
  const scope = alsoReadOf(cardOf(await readerPage(tool), "riego 1"));
  assert.ok(scope.includes("Norma 4"), scope);
});

test("an accept or dismiss request that does not come from the Reader's pages, or comes from another origin, is refused and changes nothing", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);
  await suggest(agent);
  const file = join(library, "suggestions", "huertos.json");
  const fileBefore = await readFile(file, "utf8");
  const card = cardOf(await readerPage(tool), "huertos 6");

  const attempts: Record<string, string>[] = [
    {},
    { origin: "http://evil.example" },
    { origin: "null" },
    { origin: new URL(tool.url).origin, "sec-fetch-site": "cross-site" },
    { origin: new URL(tool.url).origin, "sec-fetch-site": "same-site" },
  ];
  for (const form of [acceptFormOn(card), dismissFormOn(card)]) {
    for (const headers of attempts) {
      const response = await submit(tool, form, {}, headers);
      assert.equal(response.status, 403, `${form.action} ${JSON.stringify(headers)}`);
      assert.match(await response.text(), /Writing is refused unless it comes from the Reader's own pages\. Nothing was changed\./);
    }
    assert.equal((await fetch(new URL(form.action, tool.url))).status, 405, "a link followed in the browser changes nothing");
    const notAForm = await fetch(new URL(form.action, tool.url), {
      method: "POST",
      headers: { "content-type": "application/json", ...FROM_THE_READER(tool.url) },
      body: JSON.stringify(Object.fromEntries(form.fields)),
      redirect: "manual",
    });
    assert.equal(notAForm.status, 415, form.action);
  }

  assert.equal(await readFile(file, "utf8"), fileBefore, "the suggestions file is unchanged");
  assert.equal(await exists(join(library, "additions", "huertos.json")), false, "no link is written");
  assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 6"))?.summary, "Suggestions from agents, unchecked (1)", "it still waits");
});

test("dismissing a suggested link takes it out of the tray, and the file keeps it, marked as dismissed with the date", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);
  await suggest(agent);

  const before = cardOf(await readerPage(tool), "huertos 6");
  const response = await submit(tool, dismissFormOn(before));
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/#huertos-6");

  const page = await readerPage(tool);
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined);
  assert.equal(waitingOf(page), undefined);
  assert.equal(alsoReadOf(cardOf(page, "huertos 6")), "Also read your links, not the text", "dismissing adds no link");
  const [kept] = await storedLinks(library, "huertos");
  assert.deepEqual(kept.decision, { made: "dismissed", on: todayHere() });

  // A page shown before the dismissal dismisses nothing twice.
  const fileBefore = await readFile(join(library, "suggestions", "huertos.json"), "utf8");
  const again = await submit(tool, dismissFormOn(before));
  assert.equal(again.status, 409);
  assert.match(visibleText(await again.text()), new RegExp(`That suggestion was already dismissed on ${todayHere()}\\. Nothing was changed\\.`));
  assert.equal(await readFile(join(library, "suggestions", "huertos.json"), "utf8"), fileBefore);
  // Nor can it then be accepted from that page.
  assert.equal((await submit(tool, acceptFormOn(before))).status, 409);
  assert.equal(await exists(join(library, "additions", "huertos.json")), false);
});

test("a dismissed or accepted suggested link is not shown again when left again, and neither is one for a link the lawyer already has", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  // Dismissed: huertos 6 to huertos 4-A. Accepted: huertos 6 to riego 2.
  await suggest(agent);
  await submit(tool, dismissFormOn(cardOf(await readerPage(tool), "huertos 6")));
  await suggest(agent, { to: "riego 2" });
  await submit(tool, acceptFormOn(cardOf(await readerPage(tool), "huertos 6")));
  // The lawyer's own link, made by hand: huertos 6 to huertos 5.
  const addForm = formIn(cardOf(await readerPage(tool), "huertos 6"), "add-also-read");
  assert.equal((await submit(tool, addForm, { to: "huertos 5", reason: "El procedimiento previo." })).status, 303);
  const file = join(library, "suggestions", "huertos.json");
  const fileBefore = await readFile(file, "utf8");

  for (const changes of [{}, { agent: "Codex", reason: "Otra razón." }, { to: "riego 2" }, { to: "riego 2", agent: "Codex" }, { to: "huertos 5" }, { to: "huertos 5", agent: "Codex" }]) {
    assert.deepEqual(await suggest(agent, changes), { text: RECEIVED, isError: false }, JSON.stringify(changes));
  }
  const page = await readerPage(tool);
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined, "none comes back to the tray");
  assert.equal(waitingOf(page), undefined, "nor to the counts");
  assert.equal(await readFile(file, "utf8"), fileBefore, "the file is unchanged");

  // The same two provisions in the other direction are another suggestion.
  assert.deepEqual(await suggest(agent, { address: "huertos 4-A", to: "huertos 6" }), { text: RECEIVED, isError: false });
  assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 4-A"))?.summary, "Suggestions from agents, unchecked (1)");

  // A suggestion waiting when the lawyer adds the same link by hand leaves the tray.
  await suggest(agent, { to: "huertos 1" });
  assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 6"))?.summary, "Suggestions from agents, unchecked (1)");
  const byHand = formIn(cardOf(await readerPage(tool), "huertos 6"), "add-also-read");
  assert.equal((await submit(tool, byHand, { to: "huertos 1", reason: "El alcance." })).status, 303);
  const now = await readerPage(tool);
  assert.equal(trayOf(cardOf(now, "huertos 6")), undefined);
  assert.deepEqual(waitingOf(now), { text: "1 suggestion from an agent is waiting, unchecked. Go to the first", href: "#huertos-4-A" });
});

test("until accepted, a suggested link is in no agent answer; afterwards agents receive the also-read link labelled as the lawyer's judgment", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  const asks: [string, Record<string, string>][] = [
    ["get_provision", { address: "huertos 6" }],
    ["get_provision", { address: "huertos 4-A" }],
    ["list_bodies_of_law", {}],
    ["list_chapters", { body_of_law: "huertos" }],
    ["list_provisions", { body_of_law: "huertos" }],
    ["search", { words: "revocación" }],
    ["check_quote", { address: "huertos 6", words: "revocación" }],
  ];
  const answers = async () => Promise.all(asks.map(([name, args]) => call(agent, name, args)));
  const before = await answers();

  await suggest(agent);
  assert.deepEqual(await answers(), before, "every answer is as it was");
  for (const { text } of await answers()) assert.ok(!text.includes("decide si la revocación") && !text.includes("Claude Code"), text);

  await submit(tool, acceptFormOn(cardOf(await readerPage(tool), "huertos 6")), { reason: "Leer con el 4-A: el quórum." });
  const fetched = JSON.parse((await call(agent, "get_provision", { address: "huertos 6" })).text) as {
    lawyersAdditions: { statement: string; alsoRead: { address: string; reason: string }[] };
  };
  assert.match(fetched.lawyersAdditions.statement, /the lawyer's own judgment, not the text of the law/);
  assert.deepEqual(
    fetched.lawyersAdditions.alsoRead.map(({ address, reason }) => ({ address, reason })),
    [{ address: "huertos 4-A", reason: "Leer con el 4-A: el quórum." }],
  );
  const text = JSON.stringify(fetched);
  assert.ok(!text.includes("decide si la revocación") && !text.includes("Claude Code") && !/suggest/i.test(text), "nothing of the suggestion itself");
});

test("the instructions and leave_suggestion's description tell an agent how to suggest an also-read link", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  const instructions = agent.getInstructions() ?? "";
  assert.match(instructions, /You may leave a suggestion with leave_suggestion: a case for the lawyer to consider on a provision or rule group, or an also-read link from one provision or rule group to another\./);
  assert.match(instructions, /For an also-read link, say in one line why the lawyer should read the two together\./);
  const { tools } = await agent.listTools();
  const leave = tools.find((tool) => tool.name === "leave_suggestion");
  assert.match(leave?.description ?? "", /For an also-read link, give address, to, agent and reason\./);
  const kind = (leave?.inputSchema.properties as Record<string, { enum?: string[] }> | undefined)?.kind;
  assert.deepEqual(kind?.enum, ["case", "also-read"]);
});

test("after the renumbering fixture is applied, a suggested link is still on the provision it was left on and still names the same other provision", async (t) => {
  const library = await copyOfFixture();
  const first = await startTool(library);
  t.after(() => first.stop());
  const agent = await connect(first, t);
  // Both left on the former Norma 3, or to it, before Ley 7-2026 renumbers it as Norma 4 and gives the number 3 to a new provision.
  assert.deepEqual(await suggest(agent, { address: "riego 3", to: "riego 5", reason: "La prueba de una excepción." }), { text: RECEIVED, isError: false });
  assert.deepEqual(await suggest(agent, { address: "riego 1", to: "riego 3", reason: "Las excepciones al alcance." }), { text: RECEIVED, isError: false });
  await agent.close();
  await first.stop();

  await approveLaw7(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const page = await readerPage(tool);

  const moved = onlyLinkOn(cardOf(page, "riego 4"));
  assert.ok(moved.text.includes("Left on Norma 3, Reglamento de Riego de los Huertos de Villa Inventada, which is Norma 4, Reglamento de Riego de los Huertos de Villa Inventada today."), moved.text);
  assert.ok(moved.text.includes("La prueba de una excepción."), moved.text);
  // Ley 7-2026 moves the former Norma 5 on too: it is Norma 6 today.
  assert.ok(moved.text.includes("Also read Norma 6 (Norma 5, Reglamento de Riego de los Huertos de Villa Inventada when it was left)"), moved.text);
  assert.match(moved.html, /<a\b[^>]*href="#riego-6"/);
  assert.equal(trayOf(cardOf(page, "riego 3")), undefined, "the provision that took the number has none");

  const toMoved = onlyLinkOn(cardOf(page, "riego 1"));
  assert.ok(toMoved.text.includes("Also read Norma 4"), toMoved.text);
  assert.match(toMoved.html, /<a\b[^>]*href="#riego-4"/, "it names the same provision, under its number today");
  assert.ok(toMoved.text.includes("(Norma 3, Reglamento de Riego de los Huertos de Villa Inventada when it was left)"), toMoved.text);
  assert.deepEqual(waitingOf(page), { text: "2 suggestions from agents are waiting, unchecked. Go to the first", href: "/?body=riego#riego-1" });
});

test("a suggestions file holding the same link twice, or a link with a field the tool does not know, cannot be read, is reported and left as it is", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "suggestions"));
  const entry = {
    from: { identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" },
    to: { identity: "huertos 4-A from compilacion-2025", addressAtTheTime: "huertos 4-A" },
    reason: "El quórum.",
    agent: "Claude Code",
    leftAt: "2026-11-28T14:05:00.000Z",
  };
  const file = join(library, "suggestions", "huertos.json");
  const cases: [unknown[], RegExp][] = [
    [
      [{ ...entry, decision: { made: "dismissed", on: "2026-11-29" } }, { ...entry, agent: "Codex" }],
      /link 2 in "alsoRead" is a second suggestion of the link from huertos 6 to huertos 4-A\. Link 1 is the same link\. Remove the one that has no "decision", so the lawyer's decision is kept\./,
    ],
    [[{ ...entry, comment: "x" }], /link 1 in "alsoRead" has a field the tool does not know: "comment"\./],
    [[{ ...entry, decision: { made: "approved", on: "2026-11-29" } }], /link 1 in "alsoRead" has a "decision" the tool does not know: it is not "accepted" or "dismissed" with the date it was made, written as 2026-11-29\./],
    [[{ ...entry, reason: "" }], /link 1 in "alsoRead" cannot be read: A suggested also-read link needs a reason of one line, up to 300 characters\./],
  ];
  for (const [links, reported] of cases) {
    const written = JSON.stringify({ cases: [], alsoRead: links }, null, 2);
    await writeFile(file, written);
    const tool = await startTool(library);
    t.after(() => tool.stop());
    assert.match(tool.output(), new RegExp(`The suggestions file for huertos could not be read: ${reported.source}`), JSON.stringify(links));
    assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 6")), undefined, "nothing of it is shown");
    const agent = await connect(tool, t);
    assert.equal((await suggest(agent, { to: "huertos 5" })).isError, true, "nothing is written to it");
    assert.equal(await readFile(file, "utf8"), written, "left as it is");
    await agent.close();
    await tool.stop();
  }

  // A waiting link whose other provision has left the Library is reported, kept and not shown.
  await writeFile(file, JSON.stringify({ alsoRead: [{ ...entry, to: { identity: "huertos 99 from compilacion-2025", addressAtTheTime: "huertos 99" } }] }));
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const page = await readerPage(tool);
  assert.match(visibleText(page), /The suggested also-read link from huertos 6 to huertos 99 names huertos 99 from compilacion-2025, which is not in the Library\./);
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined);
});

test("a dismissal sent while an acceptance waits for the additions file's lock waits for it, and is refused once the suggestion is accepted", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);
  await suggest(agent);
  const card = cardOf(await readerPage(tool), "huertos 6");
  const accept = acceptFormOn(card);
  const dismiss = dismissFormOn(card);

  // Another copy of the tool holds the additions file's lock: this process is running, so its lock is not taken over.
  await mkdir(join(library, "additions"), { recursive: true });
  const additionsLock = join(library, "additions", "huertos.json.lock");
  await writeFile(additionsLock, String(process.pid));
  const accepting = submit(tool, accept, { reason: "Leer con el 4-A: el quórum." });
  // The acceptance holds the suggestions file's lock while it waits for the additions file's.
  const suggestionsLock = join(library, "suggestions", "huertos.json.lock");
  for (let tries = 0; !(await exists(suggestionsLock)); tries++) {
    assert.ok(tries < 200, "the acceptance takes the suggestions file's lock");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  const dismissing = submit(tool, dismiss);
  const settled = await Promise.race([dismissing.then(() => "answered"), new Promise((resolve) => setTimeout(() => resolve("waiting"), 300))]);
  assert.equal(settled, "waiting", "the dismissal waits for the acceptance");
  await rm(additionsLock);

  const accepted = await accepting;
  assert.equal(accepted.status, 303);
  const dismissed = await dismissing;
  assert.equal(dismissed.status, 409);
  assert.match(visibleText(await dismissed.text()), new RegExp(`That suggestion was already accepted on ${todayHere()}\\. Nothing was changed\\.`));
  const [kept] = await storedLinks(library, "huertos");
  assert.deepEqual(kept.decision, { made: "accepted", on: todayHere() });
  assert.ok(alsoReadOf(cardOf(await readerPage(tool), "huertos 6")).includes("Leer con el 4-A: el quórum."));
});

/** The files an acceptance leaves when it stops after writing the lawyer's link and before marking the suggestion: the link, naming the suggestion it came from, and the suggestion still waiting. */
async function writeHalfDoneAcceptance(library: string): Promise<{ suggestions: string; additions: string }> {
  const from = { identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" };
  const to = { identity: "huertos 4-A from compilacion-2025", addressAtTheTime: "huertos 4-A" };
  const suggestions = join(library, "suggestions", "huertos.json");
  const additions = join(library, "additions", "huertos.json");
  await mkdir(join(library, "suggestions"), { recursive: true });
  await mkdir(join(library, "additions"), { recursive: true });
  await writeFile(
    suggestions,
    `${JSON.stringify({ cases: [], alsoRead: [{ from, to, reason: "El quórum del artículo 4-A.", agent: "Claude Code", leftAt: "2026-11-27T10:00:00.000Z" }] }, null, 2)}\n`,
  );
  await writeFile(
    additions,
    `${JSON.stringify({ alsoRead: [{ from, to, reason: "Leer con el 4-A.", suggestedBy: { agent: "Claude Code", leftAt: "2026-11-27T10:00:00.000Z", acceptedOn: "2026-11-28" } }] }, null, 2)}\n`,
  );
  return { suggestions, additions };
}

test("an acceptance stopped after the link was written counts as accepted: it is not shown, cannot be dismissed, and accepting again records it", async (t) => {
  const library = await copyOfFixture();
  const files = await writeHalfDoneAcceptance(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());
  assert.doesNotMatch(tool.output(), /could not be read/);
  const page = await readerPage(tool);
  const card = cardOf(page, "huertos 6");
  assert.equal(trayOf(card), undefined, "it is not shown");
  assert.equal(waitingOf(page), undefined);
  assert.ok(alsoReadOf(card).includes("Artículo 4-A Leer con el 4-A."), alsoReadOf(card));

  // Leaving it again does not bring it back, and changes nothing.
  const agent = await connect(tool, t);
  const before = await readFile(files.suggestions, "utf8");
  assert.deepEqual(await suggest(agent), { text: RECEIVED, isError: false });
  assert.equal(await readFile(files.suggestions, "utf8"), before);

  // A page shown before the acceptance cannot dismiss it.
  const naming = { from: "huertos 6 from compilacion-2025", to: "huertos 4-A from compilacion-2025" };
  const dismissed = await submit(tool, { action: "/suggestions/also-read/dismiss", fields: new URLSearchParams(naming) });
  assert.equal(dismissed.status, 409);
  assert.match(visibleText(await dismissed.text()), /That suggestion was already accepted on 2026-11-28\. Nothing was changed\./);
  assert.equal(await readFile(files.suggestions, "utf8"), before, "nothing is written");

  // Accepting again completes the decision, with the day it was accepted, and leaves the lawyer's link as it is.
  const additionsBefore = await readFile(files.additions, "utf8");
  const numbering = formIn(card, "add-also-read").fields.get("numbering") ?? "";
  const accepted = await submit(tool, { action: "/suggestions/also-read/accept", fields: new URLSearchParams({ ...naming, numbering, reason: "Otra razón." }) });
  assert.equal(accepted.status, 303);
  const [kept] = await storedLinks(library, "huertos");
  assert.deepEqual(kept.decision, { made: "accepted", on: "2026-11-28" });
  assert.equal(await readFile(files.additions, "utf8"), additionsBefore, "the link is the one the first acceptance wrote");
});

test("removing a link whose acceptance stopped half done records the acceptance first, so the suggestion never comes back", async (t) => {
  const library = await copyOfFixture();
  const files = await writeHalfDoneAcceptance(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const removed = await submit(tool, formIn(cardOf(await readerPage(tool), "huertos 6"), "remove-also-read"));
  assert.equal(removed.status, 303);
  const page = await readerPage(tool);
  assert.equal(alsoReadOf(cardOf(page, "huertos 6")), "Also read your links, not the text", "the link is gone");
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined, "and the suggestion does not come back");
  const [kept] = await storedLinks(library, "huertos");
  assert.deepEqual(kept.decision, { made: "accepted", on: "2026-11-28" });
  assert.deepEqual((JSON.parse(await readFile(files.additions, "utf8")) as { alsoRead: unknown[] }).alsoRead, []);

  // An accepted link whose suggestions file cannot be read is not removed, so its acceptance is never lost.
  const again = await copyOfFixture();
  const halfDone = await writeHalfDoneAcceptance(again);
  const restarted = await startTool(again);
  t.after(() => restarted.stop());
  const form = formIn(cardOf(await readerPage(restarted), "huertos 6"), "remove-also-read");
  await writeFile(halfDone.suggestions, "{ not json");
  const refused = await submit(restarted, form);
  assert.equal(refused.status, 409);
  assert.match(visibleText(await refused.text()), /The suggestions file for huertos could not be read/);
  assert.ok((await readFile(halfDone.additions, "utf8")).includes("Leer con el 4-A."), "the link is kept");

  // A link the lawyer made by hand is removed as before, whatever the suggestions file holds.
  const byHand = await submit(restarted, formIn(cardOf(await readerPage(restarted), "huertos 6"), "add-also-read"), { to: "huertos 5", reason: "El procedimiento previo." });
  assert.equal(byHand.status, 303);
  const handForms = [...cardOf(await readerPage(restarted), "huertos 6").matchAll(/<form\b[^>]*class="remove-also-read"[^>]*>[\s\S]*?<\/form>/g)].map(([form]) => form);
  const handForm = handForms.find((html) => html.includes("huertos 5 from compilacion-2025"));
  assert.ok(handForm, "the hand-made link has a remove form");
  assert.equal((await submit(restarted, formIn(handForm, "remove-also-read"))).status, 303);
});

test("removing a link whose acceptance stopped half done records the acceptance before the link goes: a removal stopped between the two writes leaves the link, and removing it again finishes", async (t) => {
  const library = await copyOfFixture();
  const files = await writeHalfDoneAcceptance(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const remove = formIn(cardOf(await readerPage(tool), "huertos 6"), "remove-also-read");
  const suggestionsBefore = await readFile(files.suggestions, "utf8");
  const additionsBefore = await readFile(files.additions, "utf8");

  // The suggestions file cannot be written: a folder stands where the tool writes it before moving it into place.
  const obstacle = join(library, "suggestions", `huertos.json.${tool.pid}.writing`);
  await mkdir(obstacle);
  const stopped = await submit(tool, remove);
  assert.equal(stopped.status, 500);
  assert.equal(await readFile(files.suggestions, "utf8"), suggestionsBefore, "the acceptance is not recorded");
  assert.equal(await readFile(files.additions, "utf8"), additionsBefore, "so the link, and what it says it was accepted from, are kept");
  await rm(obstacle, { recursive: true });

  // Started again, the suggestion still counts as accepted, and removing the link again finishes.
  await tool.stop();
  const restarted = await startTool(library);
  t.after(() => restarted.stop());
  const page = await readerPage(restarted);
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined, "it does not come back to the tray");
  assert.equal((await submit(restarted, formIn(cardOf(page, "huertos 6"), "remove-also-read"))).status, 303);
  const [kept] = await storedLinks(library, "huertos");
  assert.deepEqual(kept.decision, { made: "accepted", on: "2026-11-28" });
  assert.deepEqual((JSON.parse(await readFile(files.additions, "utf8")) as { alsoRead: unknown[] }).alsoRead, []);
  assert.equal(trayOf(cardOf(await readerPage(restarted), "huertos 6")), undefined);
});

test("a removal that stopped after recording the acceptance and before the link went is finished by removing the link again", async (t) => {
  const library = await copyOfFixture();
  const files = await writeHalfDoneAcceptance(library);
  // The acceptance recorded, as the first write of the removal leaves it; the link not yet removed.
  const recorded = JSON.parse(await readFile(files.suggestions, "utf8")) as { alsoRead: { decision?: unknown }[] };
  recorded.alsoRead[0].decision = { made: "accepted", on: "2026-11-28" };
  await writeFile(files.suggestions, `${JSON.stringify(recorded, null, 2)}\n`);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const page = await readerPage(tool);
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined);
  assert.ok(alsoReadOf(cardOf(page, "huertos 6")).includes("Leer con el 4-A."), "the link is still there");
  const suggestionsBefore = await readFile(files.suggestions, "utf8");
  assert.equal((await submit(tool, formIn(cardOf(page, "huertos 6"), "remove-also-read"))).status, 303);
  assert.equal(await readFile(files.suggestions, "utf8"), suggestionsBefore, "the decision stays as recorded");
  assert.deepEqual((JSON.parse(await readFile(files.additions, "utf8")) as { alsoRead: unknown[] }).alsoRead, []);
  assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 6")), undefined);
});

test("an additions file whose accepted link names its suggestion in a shape the tool does not know cannot be read", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "additions"));
  const link = {
    from: { identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" },
    to: { identity: "huertos 4-A from compilacion-2025", addressAtTheTime: "huertos 4-A" },
    reason: "Leer con el 4-A.",
  };
  for (const suggestedBy of [{ agent: "Claude Code", leftAt: "2026-11-27T10:00:00.000Z" }, { agent: "Claude Code", leftAt: "ayer", acceptedOn: "2026-11-28" }, { agent: "Claude Code", leftAt: "2026-11-27T10:00:00.000Z", acceptedOn: "2026-11-28", by: "x" }]) {
    await writeFile(join(library, "additions", "huertos.json"), JSON.stringify({ alsoRead: [{ ...link, suggestedBy }] }));
    const tool = await startTool(library);
    t.after(() => tool.stop());
    assert.match(tool.output(), /The additions file for huertos could not be read: link 1 in "alsoRead"/, JSON.stringify(suggestedBy));
    await tool.stop();
  }
});
