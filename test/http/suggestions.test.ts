// Test place two: suggestions from agents (issue #69, spec #4), on the running
// tool with the invented fixture bodies of law. An agent leaves a suggested
// case through agent access, as Claude Code does, and the lawyer sees it in
// its card's own tray in the Reader, marked as the agent's and unchecked. No
// agent ever receives a suggestion back. Nothing here reaches CourtListener
// or the Judiciary's site: a suggestion is a pointer, and leaving one fetches
// nothing. Expected values are written by hand from the fixture and the spec.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile, mkdir, access } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { approveLaw7 } from "../fixtures/renumbering.ts";
import { cardOf, everyBodyPage, unescapeHtml, visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const COURTLISTENER_LINK = "https://www.courtlistener.com/opinion/1234567/comunidad-los-huertos-v-junta-de-riego/";
const JUDICIARY_LINK = "https://dts.poderjudicial.pr/ts/2026/2026tspr41.pdf";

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

const RECEIVED = "The suggestion was received.";

/** An agent connected to a running tool, as Claude Code connects to it. */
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

async function suggest(agent: Client, changes: Record<string, string | undefined> = {}): Promise<{ text: string; isError: boolean }> {
  const args: Record<string, string> = {};
  for (const [name, value] of Object.entries({ ...A_CASE, ...changes })) if (value !== undefined) args[name] = value;
  return call(agent, "leave_suggestion", args);
}

/** Both fixture bodies of law's Reader pages, one after another: since issue #58 each is on its own page. */
async function readerPage(tool: RunningTool): Promise<string> {
  return everyBodyPage(tool.url);
}

/** A card's tray of suggestions: whether it is open, its summary, and what it holds, as visible text; undefined when it has none. */
function trayOf(card: string): { open: boolean; summary: string; detail: string; html: string } | undefined {
  const match = /<details\b([^>]*)class="suggestions"([^>]*)>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/.exec(card);
  if (!match) return undefined;
  return { open: /\bopen\b/.test(`${match[1]}${match[2]}`), summary: visibleText(match[3]), detail: visibleText(match[4]), html: match[4] };
}

/** The rule group's heading card, up to its first member's card. */
function ruleGroupCardOf(page: string, address: string): string {
  const card = new RegExp(`<div\\b[^>]*\\bdata-rule-group="${address.replace(/\./g, "\\.")}"[^>]*>([\\s\\S]*?)<article\\b`).exec(page)?.[1];
  assert.ok(card !== undefined, `there is a rule group card for ${address}`);
  return card;
}

/** The line at the top of the Reader that counts the suggestions waiting, as visible text, and where its link leads. */
function waitingOf(page: string): { text: string; href: string | undefined } | undefined {
  const match = /<p\b[^>]*class="suggestions-waiting"[^>]*>([\s\S]*?)<\/p>/.exec(page);
  if (!match) return undefined;
  return { text: visibleText(match[1]), href: /href="([^"]*)"/.exec(match[1])?.[1] };
}

const exists = (path: string) => access(path).then(() => true, () => false);

test("a suggested case left through agent access is received, and shows in its provision's tray as an agent's, unchecked", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  const before = Date.now();
  const answer = await suggest(agent);
  const after = Date.now();
  assert.deepEqual(answer, { text: RECEIVED, isError: false }, "the agent is told only that it was received");

  const page = await readerPage(tool);
  const card = cardOf(page, "huertos 6");
  const tray = trayOf(card);
  assert.ok(tray, "the card has a tray of suggestions");
  assert.equal(tray.open, false, "the tray is collapsed by default");
  assert.equal(tray.summary, "Suggestions from agents, unchecked (1)");
  // Marked as an agent's and unchecked, with the agent's name and the time.
  assert.match(tray.html, /<li\b[^>]*class="suggestion"[^>]*data-whose="agent"/);
  assert.ok(tray.detail.includes("An agent's suggestion, unchecked."), tray.detail);
  assert.ok(tray.detail.includes("Left by Claude Code at"), tray.detail);
  const at = /<time datetime="([^"]+)"/.exec(tray.html)?.[1] ?? "";
  assert.ok(Date.parse(at) >= before - 1000 && Date.parse(at) <= after + 1000, `the time it was left, ${at}`);
  // Its details.
  assert.ok(tray.detail.includes("Comunidad Los Huertos v. Junta de Riego , 2026 TSPR 41 ( Tribunal Supremo de Puerto Rico , 2026-03-12 )"), tray.detail);
  assert.match(tray.html, new RegExp(`<a href="${COURTLISTENER_LINK.replace(/[.]/g, "\\.")}" target="_blank" rel="noopener noreferrer">`));
  assert.ok(tray.detail.includes("Why it matters, as the agent says: Aplica el quórum del artículo 4-A a la revocación de un permiso."), tray.detail);
  // The citation check is the agent's report, never the tool's, with the reminder about CourtListener's coverage.
  assert.ok(
    tray.detail.includes("CourtListener's citation check, as the agent reports it: CourtListener's citation check found 2026 TSPR 41 and resolved it to this case."),
    tray.detail,
  );
  assert.ok(
    tray.detail.includes(
      "The tool did not check these cases. CourtListener's coverage of Puerto Rico has gaps, so “not found” does not show that a case is invented. Open the opinion itself before you rely on one.",
    ),
    tray.detail,
  );

  // Apart from the provision's words and from the lawyer's additions.
  assert.doesNotMatch(tray.html, /class="[^"]*\baddition\b/);
  const words = /<div class="text">([\s\S]*?)<\/div>/.exec(card)?.[1] ?? "";
  assert.ok(!words.includes("2026 TSPR 41"), "the suggestion is not among the words");
  const pinned = /<div class="pinned-cases addition"[^>]*>([\s\S]*?)<details class="pin-case-form">/.exec(card)?.[1];
  assert.ok(pinned !== undefined && !pinned.includes("2026 TSPR 41"), "the suggestion is not among the pinned cases");

  // Only the card it was left on has a tray.
  assert.equal(trayOf(cardOf(page, "huertos 5")), undefined);
});

test("a suggested case with no link, a link to any other host, or an address the Library does not hold is refused with the reason, and nothing is written", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);
  const file = join(library, "suggestions", "huertos.json");

  const refusals: [Record<string, string | undefined>, RegExp][] = [
    [{ opinion_link: undefined }, /needs a link to the opinion on CourtListener \(courtlistener\.com\) or on the Judiciary's site \(poderjudicial\.pr\)/],
    [{ opinion_link: "https://example.com/2026tspr41.pdf" }, /must be an https address on courtlistener\.com or poderjudicial\.pr/],
    [{ opinion_link: "http://www.courtlistener.com/opinion/1234567/" }, /must be an https address on courtlistener\.com or poderjudicial\.pr/],
    [{ opinion_link: "https://courtlistener.com.example.net/opinion/1/" }, /must be an https address on courtlistener\.com or poderjudicial\.pr/],
    [{ address: "huertos 99" }, /No provision or rule group has the address “huertos 99” in the Library/],
    [{ address: "rpc 52.2" }, /No provision or rule group has the address “rpc 52\.2” in the Library/],
    [{ address: "riego 3(b)" }, /Give the address riego 3, without the inciso \(b\)/],
    [{ why_it_matters: undefined }, /one line on why it matters to that provision/],
    [{ why_it_matters: "Aplica el quórum.\nY algo más." }, /one line on why it matters to that provision/],
    [{ citation_check: undefined }, /what CourtListener's citation check returned/],
    [{ agent: "" }, /the name of the agent that leaves it/],
    [{ case_name: undefined }, /the case's name/],
    [{ citation: "2026\nTSPR 41" }, /its citation/],
    [{ court: undefined }, /the court that decided it/],
    [{ decided: "12 de marzo de 2026" }, /the date of the decision, written as 2026-03-12/],
  ];
  for (const [changes, reason] of refusals) {
    const answer = await suggest(agent, changes);
    assert.equal(answer.isError, true, JSON.stringify(changes));
    assert.match(answer.text, /^The suggestion was refused: /, JSON.stringify(changes));
    assert.match(answer.text, reason, JSON.stringify(changes));
    assert.match(answer.text, /Nothing was written\.$/, JSON.stringify(changes));
  }
  assert.equal(await exists(file), false, "nothing is written");
  assert.equal(await exists(join(library, "suggestions")), false, "not even the folder");
  assert.equal(waitingOf(await readerPage(tool)), undefined, "nothing waits");

  // The Judiciary's site is the other site a link may lead to.
  assert.deepEqual(await suggest(agent, { opinion_link: JUDICIARY_LINK }), { text: RECEIVED, isError: false });
});

test("a suggestion can be left on a rule group and shows on the rule group's card", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  assert.deepEqual(await suggest(agent, { address: "riego 2", why_it_matters: "Decide el orden de los turnos de riego." }), { text: RECEIVED, isError: false });

  const page = await readerPage(tool);
  const tray = trayOf(ruleGroupCardOf(page, "riego 2"));
  assert.ok(tray, "the rule group's card has a tray");
  assert.equal(tray.summary, "Suggestions from agents, unchecked (1)");
  assert.ok(tray.detail.includes("Decide el orden de los turnos de riego."), tray.detail);
  assert.equal(trayOf(cardOf(page, "riego 2.1")), undefined, "its first member has none");
});

test("each tray counts its pending suggestions, and the top of the Reader counts them all and leads to the first card with one", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  assert.equal(waitingOf(await readerPage(tool)), undefined, "no line while none waits");

  await suggest(agent);
  await suggest(agent, { citation: "2025 TSPR 7", case_name: "Junta de Riego v. Parcela Norte", agent: "Codex" });
  await suggest(agent, { address: "riego 3" });
  // Leaving the same case on the same provision again keeps the first, and is still only received.
  assert.deepEqual(await suggest(agent, { citation: "2026 tspr 41", agent: "Codex" }), { text: RECEIVED, isError: false });

  const page = await readerPage(tool);
  const tray = trayOf(cardOf(page, "huertos 6"));
  assert.equal(tray?.summary, "Suggestions from agents, unchecked (2)");
  assert.ok(tray?.detail.includes("Left by Codex at"), tray?.detail);
  assert.ok(tray?.detail.indexOf("2026 TSPR 41") < tray?.detail.indexOf("2025 TSPR 7"), "in the order they were left");
  assert.equal(trayOf(cardOf(page, "riego 3"))?.summary, "Suggestions from agents, unchecked (1)");

  // huertos is first in the Reader, so its card is the first with a suggestion.
  assert.deepEqual(waitingOf(page), { text: "3 suggestions from agents are waiting, unchecked. Go to the first", href: "#huertos-6" });
});

test("the suggestion is kept in a plain file apart from the additions, by provision identity and the address at the time, readable without the tool", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  await suggest(agent);

  const text = await readFile(join(library, "suggestions", "huertos.json"), "utf8");
  // One field to a line, so it reads without the tool and its changes show plainly in git.
  assert.ok(text.includes('\n      "citation": "2026 TSPR 41",\n'), text);
  const stored = JSON.parse(text);
  assert.match(stored.about, /agents' suggestions/);
  assert.equal(stored.cases.length, 1);
  const [kept] = stored.cases;
  assert.match(kept.leftAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/);
  assert.deepEqual(
    { ...kept, leftAt: undefined },
    {
      identity: "huertos 6 from compilacion-2025",
      addressAtTheTime: "huertos 6",
      name: "Comunidad Los Huertos v. Junta de Riego",
      citation: "2026 TSPR 41",
      court: "Tribunal Supremo de Puerto Rico",
      decided: "2026-03-12",
      link: COURTLISTENER_LINK,
      whyItMatters: "Aplica el quórum del artículo 4-A a la revocación de un permiso.",
      citationCheck: "CourtListener's citation check found 2026 TSPR 41 and resolved it to this case.",
      agent: "Claude Code",
      leftAt: undefined,
    },
  );
  assert.equal(await exists(join(library, "additions", "huertos.json")), false, "nothing is written to the additions");
});

test("no agent answer contains a suggestion: fetching, listing, search and quote checks are unchanged", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  const asks: [string, Record<string, string>][] = [
    ["get_provision", { address: "huertos 6" }],
    ["get_provision", { address: "riego 2" }],
    ["list_bodies_of_law", {}],
    ["list_chapters", { body_of_law: "huertos" }],
    ["list_provisions", { body_of_law: "huertos" }],
    ["list_provisions", { body_of_law: "riego" }],
    ["search", { words: "revocación" }],
    ["check_quote", { address: "huertos 6", words: "revocación" }],
  ];
  const answers = async () => Promise.all(asks.map(([name, args]) => call(agent, name, args)));
  const before = await answers();

  await suggest(agent);
  await suggest(agent, { address: "riego 2" });

  assert.deepEqual(await answers(), before);
  for (const { text } of await answers()) assert.ok(!text.includes("2026 TSPR 41") && !text.includes("Claude Code"), text);
});

test("after the renumbering fixture is applied, a suggestion is still on the provision it was left on, under its new address", async (t) => {
  const library = await copyOfFixture();
  const first = await startTool(library);
  t.after(() => first.stop());
  const agent = await connect(first, t);
  assert.deepEqual(await suggest(agent, { address: "riego 3" }), { text: RECEIVED, isError: false });
  await agent.close();
  await first.stop();

  await approveLaw7(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const page = await readerPage(tool);

  // The former Norma 3 is Norma 4 today; Norma 3 is a new provision Ley 7-2026 added.
  const tray = trayOf(cardOf(page, "riego 4"));
  assert.equal(tray?.summary, "Suggestions from agents, unchecked (1)");
  assert.ok(tray?.detail.includes("Left on Norma 3, Reglamento de Riego de los Huertos de Villa Inventada, which is Norma 4, Reglamento de Riego de los Huertos de Villa Inventada today."), tray?.detail);
  assert.equal(trayOf(cardOf(page, "riego 3")), undefined, "the provision that took the number has none");
  assert.deepEqual(waitingOf(page), { text: "1 suggestion from an agent is waiting, unchecked. Go to the first", href: "/?body=riego#riego-4" });
});

test("an unreadable suggestions file is reported and left as it is, and the Reader and agent access keep serving everything else", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "suggestions"));
  const file = join(library, "suggestions", "huertos.json");
  const written = '{ "cases": [ { "identity": "huertos 6 from compilacion-2025", "opinionText": "…" } ] }\n';
  await writeFile(file, written);
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  assert.match(tool.output(), /The suggestions file for huertos could not be read: case 1 in "cases"/);
  const page = await readerPage(tool);
  const section = /<section class="body-of-law" data-body-of-law="huertos">([\s\S]*?)<\/section>/.exec(page)?.[1] ?? "";
  const problem = /<p class="problem">(The agents' suggestions file for this body of law could not be read:[\s\S]*?)<\/p>/.exec(section)?.[1];
  assert.ok(problem, "the Reader reports it");
  assert.match(unescapeHtml(problem), /None of its suggestions are shown, and it will not be changed until it can be read\.$/);

  // Leaving another is refused, and the file is left as it was.
  const answer = await suggest(agent);
  assert.equal(answer.isError, true);
  assert.equal(answer.text, "The suggestion could not be kept: the suggestions file for huertos cannot be read, and the lawyer is shown why in the Reader. Nothing was written.");
  assert.equal(await readFile(file, "utf8"), written, "left as it is");

  // Everything else is served: the other body of law's suggestions, the Reader's cards, agent access.
  assert.deepEqual(await suggest(agent, { address: "riego 3" }), { text: RECEIVED, isError: false });
  const after = await readerPage(tool);
  assert.equal(trayOf(cardOf(after, "riego 3"))?.summary, "Suggestions from agents, unchecked (1)");
  assert.ok(visibleText(cardOf(after, "huertos 6")).includes("Revocación"));
  const fetched = JSON.parse((await call(agent, "get_provision", { address: "huertos 6" })).text);
  assert.equal(fetched.address, "huertos 6");
});

test("a suggestions file that holds the same case on the same provision twice cannot be read, and is reported", async (t) => {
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
  // The same citation, in other capitals, on the same provision.
  const other = { ...entry, citation: "2026 tspr 41", agent: "Codex" };
  // The same citation on another provision is another suggestion.
  const elsewhere = { ...entry, identity: "huertos 5 from compilacion-2025", addressAtTheTime: "huertos 5" };
  await writeFile(join(library, "suggestions", "huertos.json"), JSON.stringify({ cases: [entry, elsewhere, other] }));
  const tool = await startTool(library);
  t.after(() => tool.stop());

  assert.match(tool.output(), /The suggestions file for huertos could not be read: case 3 in "cases" is a second suggestion of 2026 tspr 41 on huertos 6\./);
  assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 5")), undefined, "nothing from it is shown");
});

test("a suggestion another copy of the tool receives shows in this copy's Reader at the next page load", async (t) => {
  const library = await copyOfFixture();
  const shown = await startTool(library);
  t.after(() => shown.stop());
  const other = await startTool(library);
  t.after(() => other.stop());
  assert.equal(trayOf(cardOf(await readerPage(shown), "huertos 6")), undefined, "none yet");

  const agent = await connect(other, t);
  assert.deepEqual(await suggest(agent), { text: RECEIVED, isError: false });

  const page = await readerPage(shown);
  assert.equal(trayOf(cardOf(page, "huertos 6"))?.summary, "Suggestions from agents, unchecked (1)");
  assert.deepEqual(waitingOf(page), { text: "1 suggestion from an agent is waiting, unchecked. Go to the first", href: "#huertos-6" });
});

test("a suggestions file damaged while the tool runs is reported at the next page load, its suggestions are no longer shown, and everything else keeps serving", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);
  await suggest(agent);
  await suggest(agent, { address: "riego 3" });
  assert.equal(trayOf(cardOf(await readerPage(tool), "huertos 6"))?.summary, "Suggestions from agents, unchecked (1)");

  const file = join(library, "suggestions", "huertos.json");
  const damaged = (await readFile(file, "utf8")).replace('"cases"', '"casos"');
  await writeFile(file, damaged);

  const page = await readerPage(tool);
  const section = /<section class="body-of-law" data-body-of-law="huertos">([\s\S]*?)<\/section>/.exec(page)?.[1] ?? "";
  assert.match(section, /<p class="problem">The agents' suggestions file for this body of law could not be read: it has a field the tool does not know: &quot;casos&quot;\. None of its suggestions are shown/);
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined, "what the file held before is no longer shown");
  assert.equal(trayOf(cardOf(page, "riego 3"))?.summary, "Suggestions from agents, unchecked (1)", "the other body of law's still are");
  assert.deepEqual(waitingOf(page), { text: "1 suggestion from an agent is waiting, unchecked. Go to the first", href: "/?body=riego#riego-3" });
  assert.equal(JSON.parse((await call(agent, "get_provision", { address: "huertos 6" })).text).address, "huertos 6");
  assert.equal(await readFile(file, "utf8"), damaged, "left as it is");

  // Once it is put right, it shows again.
  await writeFile(file, damaged.replace('"casos"', '"cases"'));
  const mended = await readerPage(tool);
  assert.equal(trayOf(cardOf(mended, "huertos 6"))?.summary, "Suggestions from agents, unchecked (1)");
  assert.doesNotMatch(mended, /suggestions file for this body of law could not be read/);
});

test("a suggestion filed under another body of law is reported, kept in its file and not shown: each file vouches for its own body of law", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "suggestions"));
  const file = join(library, "suggestions", "riego.json");
  const misfiled = {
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
  await writeFile(file, JSON.stringify({ cases: [misfiled] }, null, 2));
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  const page = await readerPage(tool);
  assert.equal(trayOf(cardOf(page, "huertos 6")), undefined, "not shown on huertos 6");
  assert.equal(waitingOf(page), undefined, "not counted");
  const section = /<section class="body-of-law" data-body-of-law="riego">([\s\S]*?)<\/section>/.exec(page)?.[1] ?? "";
  assert.ok(
    section.includes(
      `<p class="problem">The suggested case 2026 TSPR 41 is in the suggestions file for riego, but names huertos 6 from compilacion-2025, a provision of huertos. It is not shown.</p>`,
    ),
    "reported with the body of law whose file holds it",
  );

  // Leaving another in that file keeps the misfiled one as it was.
  assert.deepEqual(await suggest(agent, { address: "riego 3" }), { text: RECEIVED, isError: false });
  const kept = JSON.parse(await readFile(file, "utf8")).cases;
  assert.deepEqual(kept[0], misfiled);
  assert.equal(kept[1].identity, "riego 3 from reglamento-2025");
});

test("leave_suggestion is the only agent tool not marked read-only, and the instructions carry the steps for suggesting a case", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);

  const { tools } = await agent.listTools();
  const writing = tools.filter((tool) => tool.annotations?.readOnlyHint !== true).map((tool) => tool.name);
  assert.deepEqual(writing, ["leave_suggestion"]);
  const leave = tools.find((tool) => tool.name === "leave_suggestion");
  assert.equal(leave?.annotations?.destructiveHint, false);
  assert.equal(leave?.annotations?.openWorldHint, false);

  const instructions = agent.getInstructions() ?? "";
  assert.match(instructions, /Before suggesting a case, find it through CourtListener, run CourtListener's citation check, and state its result on the suggestion\./);
  assert.match(instructions, /Suggest only a case you have a link to the opinion for, on the Judiciary's site or CourtListener\./);
  assert.match(instructions, /Say in one line why it matters to that provision\./);
  assert.match(instructions, /A suggestion is not an addition: the lawyer decides on it in the Reader, and you will not see it again\./);
  assert.match(instructions, /The only thing you can write through this tool is a suggestion\./);
  assert.doesNotMatch(instructions, /You cannot write anything/);
});

test("a suggestion that would make its file larger than the most a plain file may hold is refused, and the file is left as it was", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const agent = await connect(tool, t);
  await suggest(agent);

  // The file as the tool lays it out, filled with dismissed cases until one more would take it past 8 MiB.
  const path = join(library, "suggestions", "huertos.json");
  const stored = JSON.parse(await readFile(path, "utf8"));
  const [left] = stored.cases;
  const layOut = (cases: unknown[]) => `${JSON.stringify({ ...stored, cases }, null, 2)}\n`;
  const dismissed = (n: number) => ({ ...left, citation: `2026 TSPR ${n}`, whyItMatters: "x", decision: { made: "dismissed", on: "2026-03-12" } });
  // Every entry is the same size (five-digit numbers), so the count is worked out from two sizes, not by trying each.
  const one = Buffer.byteLength(layOut([dismissed(10000)]));
  const each = Buffer.byteLength(layOut([dismissed(10000), dismissed(10001)])) - one;
  const count = 1 + Math.floor((8 * 1024 * 1024 - one) / each);
  const full = layOut(Array.from({ length: count }, (_, i) => dismissed(10000 + i)));
  assert.ok(Buffer.byteLength(full) <= 8 * 1024 * 1024);
  await writeFile(path, full);

  // A longer reason than any dismissed one, so this case takes more room than one more of them would.
  const answer = await suggest(agent, { citation: "2026 TSPR 999", why_it_matters: "a".repeat(300) });
  assert.equal(answer.isError, true);
  assert.match(answer.text, /The suggestion could not be kept: the suggestions file for huertos is full/);
  assert.equal(await readFile(path, "utf8"), full, "the file is left as it was");
  assert.doesNotMatch(visibleText(await readerPage(tool)), /could not be read/, "and it can still be read");
});
