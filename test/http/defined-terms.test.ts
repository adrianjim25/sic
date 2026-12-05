// Test place two: coloured defined terms and the side panel (issue #26), on
// the running tool with the invented fixture bodies of law. The fixtures'
// hand-kept lists say: "huerto" is defined in Artículo 3 for the whole Ley de
// Huertos Comunitarios; "parcela" is defined in Norma 3 of the Reglamento de
// Riego for that norma only. Expected values are written by hand from the
// fixtures' text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { cardOf, everyBodyPage, unescapeHtml, visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const tool = await startTool(await copyOfFixture());
test.after(() => tool.stop());

const page = async () => (await fetch(tool.url)).text();
// Each body of law is on its own page (issue #58): the cards of both, for a test that reads cards from each.
const bothPages = () => everyBodyPage(tool.url);

/** Each coloured defined term in a card's words: the term it is a form of, and the words coloured. */
function colouredIn(card: string): { term: string; words: string }[] {
  const text = /<div class="text">([\s\S]*?)<\/div>/.exec(card)?.[1] ?? "";
  return [...text.matchAll(/<span\b[^>]*class="defined-term"[^>]*data-term="([^"]*)"[^>]*>([^<]*)<\/span>/g)].map(([, term, words]) => ({
    term: unescapeHtml(term),
    words: unescapeHtml(words),
  }));
}

test("a term defined for the whole body of law is coloured wherever its words use it, in the singular or the plural", async () => {
  const html = await bothPages();
  assert.deepEqual(colouredIn(cardOf(html, "huertos 3")), [{ term: "huerto", words: "huerto" }]);
  assert.deepEqual(colouredIn(cardOf(html, "huertos 5")), [{ term: "huerto", words: "huerto" }]);
  assert.deepEqual(colouredIn(cardOf(html, "huertos 6")), [{ term: "huerto", words: "huerto" }]);
  // "Huertos" in the name "Junta de Huertos Comunitarios" is not a form the list gives.
  assert.deepEqual(colouredIn(cardOf(html, "huertos 4")), []);
  // The coloured words read as the provision's words: nothing is added to them.
  assert.ok(visibleText(cardOf(html, "huertos 6")).includes("cuando el huerto quede abandonado por más de seis meses."));
});

test("a term defined for one provision is coloured only in that provision", async () => {
  const html = await bothPages();
  assert.deepEqual(colouredIn(cardOf(html, "riego 3")), [
    { term: "parcela", words: "parcela" },
    { term: "parcela", words: "parcelas" },
  ]);
  // Norma 1 says "las parcelas comunitarias", outside the norma that defines the term.
  assert.deepEqual(colouredIn(cardOf(html, "riego 1")), []);
});

test("a defined term is coloured in a provision's title too, in the form the title prints", async (t) => {
  // A copy whose reading also defines "permiso" in Artículo 5 ("Solicitud de permiso"), for the whole Ley.
  const library = await copyOfFixture();
  const file = join(library, "bodies", "huertos", "reading.json");
  const reading = JSON.parse(await readFile(file, "utf8"));
  reading.definedTerms.push({ term: "permiso", forms: ["permiso"], definedIn: "5", appliesIn: "body of law" });
  await writeFile(file, JSON.stringify(reading));
  const other = await startTool(library);
  t.after(() => other.stop());

  const card = cardOf(await (await fetch(other.url)).text(), "huertos 5");
  const title = [...(/<h3\b[^>]*>([\s\S]*?)<\/h3>/.exec(card)?.[1] ?? "").matchAll(/<span\b[^>]*class="defined-term"[^>]*>([^<]*)<\/span>/g)].map(([, words]) => unescapeHtml(words));
  assert.deepEqual(title, ["permiso"]);
});

/** A card's side panel. */
function sidePanelOf(card: string): string {
  const panel = /<aside\b[^>]*class="side-panel"[^>]*>([\s\S]*?)<\/aside>/.exec(card)?.[1];
  assert.ok(panel !== undefined, "the card has a side panel");
  return panel;
}

/** Visible text, where inline elements such as a link add no space. */
const inline = (html: string) => visibleText(html.replace(/<\/?(?:a|span|time)\b[^>]*>/g, ""));

/** Each definition in a side panel: its summary as visible text, whether it shows open, and its words as visible text. */
function definitionsIn(panel: string): { summary: string; open: boolean; words: string }[] {
  return [...panel.matchAll(/<details\b([^>]*)class="definition"([^>]*)>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/g)].map(
    ([, before, after, summary, words]) => ({ summary: inline(summary), open: /\bopen\b/.test(before + after), words: visibleText(words) }),
  );
}

test("each card's side panel holds the definition of every defined term its words use, collapsed, in the defining provision's own words", async () => {
  const html = await bothPages();
  const definition = {
    summary: "huerto defined in Artículo 3, for the whole body of law",
    open: false,
    words: "Para fines de esta Ley, “huerto” significa un terreno público que la Junta asigna a un grupo de vecinos para el cultivo.",
  };
  assert.deepEqual(definitionsIn(sidePanelOf(cardOf(html, "huertos 5"))), [definition]);
  assert.deepEqual(definitionsIn(sidePanelOf(cardOf(html, "huertos 3"))), [definition]);
  // The defining provision is a link to its card.
  assert.match(sidePanelOf(cardOf(html, "huertos 5")), /<a href="#huertos-3">Artículo 3<\/a>/);
  // A provision whose words use no defined term has none.
  assert.deepEqual(definitionsIn(sidePanelOf(cardOf(html, "huertos 4"))), []);

  // A term defined for one provision: only the paragraphs that use it are its definition.
  assert.deepEqual(definitionsIn(sidePanelOf(cardOf(html, "riego 3"))), [
    {
      summary: "parcela defined in Norma 3, for Norma 3 only",
      open: false,
      words: "(b) En sequía, cada parcela riega una vez por semana, salvo lo dispuesto en el inciso (a) de esta norma. (c) Lo indicado en el inciso anterior no aplica a las parcelas escolares.",
    },
  ]);
  assert.deepEqual(definitionsIn(sidePanelOf(cardOf(html, "riego 1"))), []);
});

test("the page has one side panel that follows the provision in focus, filled by the Reader's script from the card's own panel", async () => {
  const html = await page();
  assert.equal([...html.matchAll(/<aside\b[^>]*id="side-panel"/g)].length, 1, "one side panel for the page");
  const script = await (await fetch(new URL("/reader.js", tool.url))).text();
  assert.match(script, /aside\.side-panel/, "the script reads each card's own panel");
  assert.match(script, /#side-panel/, "and shows it in the page's side panel");
});

/** Sends one of a card's forms as the lawyer does, with what is typed into it. */
async function send(tool: RunningTool, address: string, form: string, typed: Record<string, string>): Promise<void> {
  const card = cardOf(await (await fetch(tool.url)).text(), address);
  const found = new RegExp(`<form\\b[^>]*class="${form}"[^>]*action="([^"]*)"[^>]*>([\\s\\S]*?)<\\/form>`).exec(card);
  assert.ok(found, `the card has a form "${form}"`);
  const body = new URLSearchParams();
  for (const [input] of found[2].matchAll(/<input\b[^>]*type="hidden"[^>]*>/g)) {
    body.set(unescapeHtml(/name="([^"]*)"/.exec(input)?.[1] ?? ""), unescapeHtml(/value="([^"]*)"/.exec(input)?.[1] ?? ""));
  }
  for (const [name, value] of Object.entries(typed)) body.set(name, value);
  const origin = new URL(tool.url).origin;
  const response = await fetch(new URL(unescapeHtml(found[1]), tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin, "sec-fetch-site": "same-origin" },
    body,
    redirect: "manual",
  });
  assert.equal(response.status, 303, `the form "${form}" was accepted`);
}

test("the side panel holds the provision's also-read reasons and pinned cases, beside its definitions", async (t) => {
  // A stand-in for the opinion sites that has no opinion, so no copy is kept and nothing leaves this machine.
  const site = createServer((_request, response) => response.writeHead(404).end());
  await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => site.close(() => resolve())));
  const address = site.address();
  assert.ok(typeof address === "object" && address);
  const ownTool = await startTool(await copyOfFixture(), { env: { LEX_WORKBENCH_OPINION_STAND_IN: `http://127.0.0.1:${address.port}` } });
  t.after(() => ownTool.stop());

  await send(ownTool, "huertos 6", "add-also-read", { to: "4-A", reason: "El quórum para revocar." });
  await send(ownTool, "huertos 6", "pin-case", {
    name: "Comunidad Los Huertos v. Junta de Riego",
    citation: "2026 TSPR 41",
    court: "Tribunal Supremo de Puerto Rico",
    decided: "2026-03-12",
    judiciary: "https://dts.poderjudicial.pr/ts/2026/2026tspr41.pdf",
    holds: "La revocación de un permiso exige el quórum del artículo 4-A.",
  });

  const panel = sidePanelOf(cardOf(await (await fetch(ownTool.url)).text(), "huertos 6"));
  assert.equal(definitionsIn(panel).length, 1, "the definition of huerto is still there");
  const alsoRead = /<div class="also-read-reasons"[^>]*>([\s\S]*?)<\/ul>/.exec(panel)?.[1];
  assert.ok(alsoRead !== undefined, "the panel has the also-read reasons");
  assert.equal(inline(alsoRead), "Also read your links, not the text Artículo 4-A — El quórum para revocar.");
  assert.match(alsoRead, /<a href="#huertos-4-A">Artículo 4-A<\/a>/);
  const pinned = /<div class="pinned-cases-in-panel"[^>]*>([\s\S]*?<div class="not-vouched">[\s\S]*?)<\/div>/.exec(panel)?.[1];
  assert.ok(pinned !== undefined, "the panel has the pinned cases");
  assert.equal(
    inline(pinned),
    "Pinned cases your choice, not vouched for Comunidad Los Huertos v. Junta de Riego, 2026 TSPR 41 (Tribunal Supremo de Puerto Rico, 2026-03-12) — La revocación de un permiso exige el quórum del artículo 4-A. The tool does not know whether this case is still good law, or whether the court has corrected the opinion since this copy was kept.",
  );

  // A provision with none has no such sections.
  const none = sidePanelOf(cardOf(await (await fetch(ownTool.url)).text(), "huertos 5"));
  assert.doesNotMatch(none, /also-read-reasons|pinned-cases-in-panel/);
});

/** A provision fetched by an agent, as Claude Code fetches it. */
async function fetchedByAgent(address: string, t: { after(fn: () => Promise<void>): void }): Promise<{ definedTerms: unknown }> {
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  const result = await agent.callTool({ name: "get_provision", arguments: { address } });
  const content = Array.isArray(result.content) ? result.content : [];
  return JSON.parse(String(content[0]?.text));
}

test("an agent that fetches a provision receives the definition of each defined term its words use", async (t) => {
  const huerto = {
    term: "huerto",
    definedIn: "huertos 3",
    appliesIn: "for the whole body of law",
    readerLink: `${tool.url}provision?identity=huertos%203%20from%20compilacion-2025&address=huertos%203`,
    definition: [{ depth: 0, words: "Para fines de esta Ley, “huerto” significa un terreno público que la Junta asigna a un grupo de vecinos para el cultivo." }],
  };
  assert.deepEqual((await fetchedByAgent("huertos 6", t)).definedTerms, [huerto]);
  assert.deepEqual((await fetchedByAgent("huertos 4", t)).definedTerms, []);
  assert.deepEqual((await fetchedByAgent("riego 3", t)).definedTerms, [
    {
      term: "parcela",
      definedIn: "riego 3",
      appliesIn: "for riego 3 only",
      readerLink: `${tool.url}provision?identity=riego%203%20from%20reglamento-2025&address=riego%203`,
      definition: [
        { inciso: "(b)", depth: 0, words: "(b) En sequía, cada parcela riega una vez por semana, salvo lo dispuesto en el inciso (a) de esta norma." },
        { inciso: "(c)", depth: 0, words: "(c) Lo indicado en el inciso anterior no aplica a las parcelas escolares." },
      ],
    },
  ]);
  // Norma 1's "parcelas" is outside the norma that gives the word its meaning.
  assert.deepEqual((await fetchedByAgent("riego 1", t)).definedTerms, []);
});
