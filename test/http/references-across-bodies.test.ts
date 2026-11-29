// Test place two: cross-references from one body of law to another (issue
// #60), on the running tool with the two invented fixture bodies of law. A new
// Artículo 7 of huertos names a norma of riego by that body's name, an inciso
// of one, riego's rule group 2, riego as a whole, and the Reglamento de Pesca,
// which the Library does not hold; one reference breaks across a line
// (test/fixtures/references-across-bodies.ts). Expected values are written by
// hand from that text and the spec.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixtureWithReferencesAcrossBodies } from "../fixtures/references-across-bodies.ts";
import { cardOf, unescapeHtml, visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const library = await copyOfFixtureWithReferencesAcrossBodies();
const tool = await startTool(library);
test.after(() => tool.stop());

const HUERTOS = "Ley de Huertos Comunitarios de Villa Inventada";
const RIEGO = "Reglamento de Riego de los Huertos de Villa Inventada";

async function pageAt(path: string, running: RunningTool = tool): Promise<string> {
  const response = await fetch(new URL(path, running.url));
  assert.equal(response.status, 200, path);
  return response.text();
}

/** The cross-references in a card's words: each one's class, where it leads (if anywhere), its title and its words. */
function referencesIn(card: string): { kind: string; href: string | undefined; title: string; words: string }[] {
  const text = /<div class="text">([\s\S]*?)<\/div>\s*(?:<details class="official-page"|<aside|$)/.exec(card)?.[1] ?? "";
  return [...text.matchAll(/<(a|span) class="xref([^"]*)"([^>]*)>([\s\S]*?)<\/\1>/g)].map(([, , classes, attributes, words]) => ({
    kind: classes.trim(),
    href: /href="([^"]*)"/.exec(attributes)?.[1] === undefined ? undefined : unescapeHtml(/href="([^"]*)"/.exec(attributes)?.[1] ?? ""),
    title: unescapeHtml(/title="([^"]*)"/.exec(attributes)?.[1] ?? ""),
    words: visibleText(words),
  }));
}

/** What the check report says of huertos's cross-references, after the patterns. */
function huertosReferencesIn(report: string): string {
  const huertos = report.slice(report.indexOf("## huertos"), report.indexOf("## riego"));
  return huertos.slice(huertos.indexOf("Missing targets"), huertos.indexOf("### Defined terms"));
}

/** A card's "Referred to by", as visible text, and its links. */
function referredToByOf(card: string): { text: string; links: string[] } {
  const block = /<div\b[^>]*class="referred-to-by"[^>]*>([\s\S]*?)<\/div>/.exec(card)?.[1] ?? "";
  return { text: visibleText(block), links: [...block.matchAll(/href="([^"]*)"/g)].map(([, href]) => unescapeHtml(href)) };
}

/** A rule group's heading card, up to its first member's card. */
function ruleGroupCardOf(page: string, address: string): string {
  const card = new RegExp(`<div\\b[^>]*\\bdata-rule-group="${address.replace(/\./g, "\\.")}"[^>]*>([\\s\\S]*?)<article\\b`).exec(page)?.[1];
  assert.ok(card !== undefined, `there is a rule group card for ${address}`);
  return card;
}

test("each reference from huertos to riego is a link that opens riego's page at the card, and one to a body not held is an outside reference", async () => {
  const card = cardOf(await pageAt("/"), "huertos 7");
  assert.deepEqual(
    referencesIn(card).map(({ kind, href, words }) => ({ kind, href, words })),
    [
      { kind: "", href: "/?body=riego#riego-2", words: "Norma 2 del Reglamento de Riego" },
      { kind: "", href: "/?body=riego#riego-3(b)", words: "inciso (b) de la Norma 3 del Reglamento de Riego" },
      // The reference that breaks across a line is found like any other.
      { kind: "", href: "/?body=riego#riego-2.12", words: "Norma 2.12 del Reglamento de Riego" },
      { kind: "body-of-law", href: "/?body=riego", words: "Reglamento de Riego" },
      { kind: "outside", href: undefined, words: "Norma 4 del Reglamento de Pesca" },
    ],
  );
  const [, , , whole, outside] = referencesIn(card);
  assert.equal(whole.title, `A reference to ${RIEGO} as a whole.`);
  assert.equal(outside.title, "Outside reference: the Library does not hold Reglamento de Pesca.");
  // The words stay the law's words, verbatim.
  assert.ok(visibleText(card).includes("El último turno es el de la Norma 2.12 del Reglamento de Riego."), visibleText(card));

  // The check report lists the outside reference, and no missing target.
  const huertos = huertosReferencesIn(await readFile(join(library, "check-report.md"), "utf8"));
  assert.match(huertos, /Missing targets: [^\n]*: None\./);
  assert.match(huertos, /Outside references, to bodies of law the Library does not hold:\n\n- huertos 7: "Norma 4 del Reglamento de Pesca" names Reglamento de Pesca\n\n/);
});

test("riego's cards list the huertos provision that refers to them, with its naming words and its body of law; a rule group named from huertos shows on its heading card", async () => {
  const page = await pageAt("/?body=riego");
  const three = referredToByOf(cardOf(page, "riego 3"));
  assert.ok(three.text.includes(`Artículo 7 in ${HUERTOS} inciso (b) de la Norma 3 del Reglamento de Riego`), three.text);
  assert.ok(three.links.includes("/#huertos-7"), "it links back to huertos's page at the card");
  // riego's own reference to Norma 3 is still listed, with no body named.
  assert.ok(three.text.includes("Norma 4 Norma 3(b)"), three.text);

  const last = referredToByOf(cardOf(page, "riego 2.12"));
  assert.ok(last.text.includes(`Artículo 7 in ${HUERTOS} Norma 2.12 del Reglamento de Riego`), last.text);

  const group = referredToByOf(ruleGroupCardOf(page, "riego 2"));
  assert.ok(group.text.includes(`Artículo 7 in ${HUERTOS} Norma 2 del Reglamento de Riego`), group.text);
});

test("a reference to riego as a whole shows on riego's opening section, and not on any of its provisions", async () => {
  const page = await pageAt("/?body=riego");
  const opening = /<section\b[^>]*class="body-of-law"[^>]*>([\s\S]*?)(?:<h2\b|<article\b)/.exec(page)?.[1] ?? "";
  const whole = /<div class="referred-to-as-a-whole">([\s\S]*?)<\/div>/.exec(opening)?.[1] ?? "";
  assert.equal(visibleText(whole), `Referred to as a whole by Artículo 7 in ${HUERTOS} Reglamento de Riego`);
  assert.match(whole, /<a href="\/#huertos-7">Artículo 7<\/a>/);
  assert.equal(referredToByOf(cardOf(page, "riego 1")).text, "Referred to by: none", "not on each provision");
  // huertos is referred to as a whole by nothing, so its page has no such section.
  assert.doesNotMatch(await pageAt("/"), /class="referred-to-as-a-whole"/);
});

async function connect(running: RunningTool, t: TestContext): Promise<Client> {
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", running.url)));
  t.after(() => agent.close());
  return agent;
}

async function fetchProvision(agent: Client, address: string): Promise<Record<string, unknown>> {
  const result = await agent.callTool({ name: "get_provision", arguments: { address } });
  const content = Array.isArray(result.content) ? result.content : [];
  return JSON.parse(String(content[0]?.text)) as Record<string, unknown>;
}

interface Named {
  namingWords: string;
  address?: string;
  bodyOfLaw?: string;
  words?: { words: string }[];
  members?: { address: string }[];
  statement?: string;
}

test("an agent fetching the referring provision gets each target's words, and fetching a target lists the referring provision", async (t) => {
  const agent = await connect(tool, t);
  const seven = await fetchProvision(agent, "huertos 7");
  const refersTo = seven.refersTo as Named[];
  assert.deepEqual(
    refersTo.map(({ namingWords, address, statement }) => ({ namingWords, address, statement })),
    [
      { namingWords: "Norma 2 del Reglamento de Riego", address: "riego 2", statement: undefined },
      { namingWords: "inciso (b) de la Norma 3 del Reglamento de Riego", address: "riego 3(b)", statement: undefined },
      { namingWords: "Norma 2.12 del Reglamento de Riego", address: "riego 2.12", statement: undefined },
      { namingWords: "Reglamento de Riego", address: undefined, statement: `A reference to ${RIEGO} (riego) as a whole.` },
      { namingWords: "Norma 4 del Reglamento de Pesca", address: undefined, statement: "Outside reference: the Library does not hold Reglamento de Pesca." },
    ],
  );
  const [group, inciso, last] = refersTo;
  assert.equal(group.bodyOfLaw, RIEGO);
  // A rule group of another body is named with its members, as for the Rules.
  assert.deepEqual(group.members?.map((m) => m.address), ["riego 2.1", "riego 2.2", "riego 2.3", "riego 2.4", "riego 2.5", "riego 2.6", "riego 2.7", "riego 2.8", "riego 2.9", "riego 2.10", "riego 2.11", "riego 2.12"]);
  assert.ok(inciso.words?.some((p) => p.words.includes("En sequía, cada parcela riega una vez por semana")), JSON.stringify(inciso.words));
  assert.deepEqual(last.words?.map((p) => p.words), ["El duodécimo turno comienza a las cuatro."]);

  const three = await fetchProvision(agent, "riego 3");
  const referredToBy = three.referredToBy as { address: string; bodyOfLaw: string; namingWords: string[] }[];
  const fromHuertos = referredToBy.find((entry) => entry.address === "huertos 7");
  assert.deepEqual(fromHuertos?.namingWords, ["inciso (b) de la Norma 3 del Reglamento de Riego"]);
  assert.equal(fromHuertos?.bodyOfLaw, HUERTOS);
});

test("a reference to a body of law whose text is set aside says so plainly: it is neither an outside reference nor a missing target", async (t) => {
  const setAside = await copyOfFixtureWithReferencesAcrossBodies();
  await rm(join(setAside, "registers", "riego.json"));
  const other = await startTool(setAside);
  t.after(() => other.stop());

  const card = cardOf(await pageAt("/", other), "huertos 7");
  const references = referencesIn(card);
  const notServed = `The Library holds ${RIEGO}, but its text is not served, so what these words name cannot be looked up.`;
  assert.deepEqual(
    references.map(({ kind, href, title, words }) => ({ kind, href, title, words })),
    [
      { kind: "set-aside", href: "/?body=riego", title: notServed, words: "Norma 2 del Reglamento de Riego" },
      { kind: "set-aside", href: "/?body=riego", title: notServed, words: "inciso (b) de la Norma 3 del Reglamento de Riego" },
      { kind: "set-aside", href: "/?body=riego", title: notServed, words: "Norma 2.12 del Reglamento de Riego" },
      { kind: "set-aside", href: "/?body=riego", title: notServed, words: "Reglamento de Riego" },
      { kind: "outside", href: undefined, title: "Outside reference: the Library does not hold Reglamento de Pesca.", words: "Norma 4 del Reglamento de Pesca" },
    ],
  );
  const huertos = huertosReferencesIn(await readFile(join(setAside, "check-report.md"), "utf8"));
  assert.match(huertos, /Missing targets: [^\n]*: None\./, "nothing named in riego is a missing target");
  assert.match(huertos, /Outside references, to bodies of law the Library does not hold:\n\n- huertos 7: "Norma 4 del Reglamento de Pesca" names Reglamento de Pesca\n\n/, "only the Reglamento de Pesca is outside");

  const agent = await connect(other, t);
  const seven = await fetchProvision(agent, "huertos 7");
  const statements = (seven.refersTo as Named[]).map((r) => r.statement ?? "");
  assert.match(statements[0], /^The Library holds Reglamento de Riego de los Huertos de Villa Inventada \(riego\), but its text is not served: There is no amendment register \(registers\/riego\.json\)\./);
  assert.ok(statements.slice(0, 4).every((s) => s.startsWith("The Library holds Reglamento de Riego")), statements.join("\n"));
});
