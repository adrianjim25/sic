// Test place two: quote checking and quote links (issue #20), through the
// running tool over HTTP. An agent checks quoted words with the official MCP
// SDK's client; the quote link it gets back is opened as the lawyer's browser
// opens it. Expected words are written by hand from the fixture's texto.txt.

import { test } from "node:test";
import assert from "node:assert/strict";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { enterLaw3Of2026 } from "../fixtures/amendments.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { cardOf, unescapeHtml, visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

const tool = await startTool(await copyOfFixture());
test.after(() => tool.stop());

const agent = new Client({ name: "test-agent", version: "1.0.0" });
await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
test.after(() => agent.close());

/** The text of the check_quote tool's one answer. */
async function checkQuote(address: string, words: string): Promise<string> {
  const result = await agent.callTool({ name: "check_quote", arguments: { address, words } });
  const content = Array.isArray(result.content) ? result.content : [];
  assert.equal(content.length, 1, "one text answer");
  assert.equal(content[0].type, "text");
  return String(content[0].text);
}

interface QuoteAnswer {
  address: string;
  quotedWords: string;
  quoteLink: string;
  textStatus: { mark: string; register: string };
}

/** A quote link, as check_quote makes it for the words given. */
function quoteLinkTo(identity: string, address: string, words: string): string {
  const query = new URLSearchParams({ identity, address, language: "es", quote: words });
  return `${tool.url}provision?${query.toString().replace(/\+/g, "%20")}`;
}

test("quoted words that are in the provision get a quote link carrying the identity, the address, the language and the words", async () => {
  const answer: QuoteAnswer = JSON.parse(await checkQuote("huertos 4-A", "Las decisiones se tomarán por mayoría de los presentes"));
  assert.equal(answer.address, "huertos 4-A");
  assert.equal(answer.quotedWords, "Las decisiones se tomarán por mayoría de los presentes");
  assert.equal(answer.quoteLink, quoteLinkTo("huertos 4-A from compilacion-2025", "huertos 4-A", "Las decisiones se tomarán por mayoría de los presentes"));
  assert.match(answer.textStatus.register, /amendment register no\. 3/);
});

test("quoted words that are not in the provision get a plain statement and no link", async () => {
  // The words are in 4-A, not in 4.
  const answer = await checkQuote("huertos 4", "Las decisiones se tomarán por mayoría");
  assert.match(answer, /^The words “Las decisiones se tomarán por mayoría” are not in huertos 4\./);
  assert.doesNotMatch(answer, /provision\?/, "no quote link is given");
});

test("straight quotation marks match the curly ones in the text, and extra whitespace matches", async () => {
  // huertos 3 prints “huerto” with curly marks.
  const straight: QuoteAnswer = JSON.parse(await checkQuote("huertos 3", 'esta Ley, "huerto" significa'));
  assert.equal(straight.quotedWords, 'esta Ley, "huerto" significa');
  const angled: QuoteAnswer = JSON.parse(await checkQuote("huertos 3", "esta Ley, «huerto» significa"));
  assert.equal(angled.address, "huertos 3");
  const spaced: QuoteAnswer = JSON.parse(await checkQuote("huertos 4", "  la Junta de   Huertos\nComunitarios,  compuesta "));
  assert.equal(spaced.quotedWords, "la Junta de   Huertos\nComunitarios,  compuesta");
});

test("any other difference means the words are not there", async () => {
  for (const [address, words] of [
    ["huertos 3", "esta ley, “huerto” significa"], // a capital
    ["huertos 3", "terreno publico"], // an accent
    ["huertos 3", "esta Ley “huerto” significa"], // a comma
    ["huertos 4", "Junta deHuertos"], // whitespace where the text has some must be there
    ["huertos 3", "“huerto’ significa"], // a double mark is not a single one
  ]) {
    assert.match(await checkQuote(address, words), /are not in huertos \d\./, `“${words}” is not in ${address}`);
  }
});

/** Opens a link as the browser does, following the tool's one redirect, and returns where it landed and the page. */
async function open(link: string): Promise<{ location: string; page: string }> {
  const redirect = await fetch(link, { redirect: "manual" });
  assert.equal(redirect.status, 303);
  const location = redirect.headers.get("location") ?? "";
  const landed = await fetch(new URL(location, tool.url));
  assert.equal(landed.status, 200);
  return { location, page: await landed.text() };
}

/** The words highlighted as quoted in a card, each highlight's text in order. */
function highlighted(card: string): string[] {
  return [...card.matchAll(/<mark class="quote">([\s\S]*?)<\/mark>/g)].map((m) => unescapeHtml(m[1].replace(/<[^>]*>/g, "")));
}

test("a quote link opens the provision with the quoted words highlighted, across a cross-reference in them", async () => {
  const answer: QuoteAnswer = JSON.parse(await checkQuote("huertos 4-A", "presentes, salvo lo dispuesto en el Artículo 6 de esta"));
  const { location, page } = await open(answer.quoteLink);
  assert.match(location, /#huertos-4-A$/, "the Reader opens at the card");
  const card = cardOf(page, "huertos 4-A");
  // The highlight stops at the edges of the cross-reference link and starts again inside it.
  assert.equal(highlighted(card).join(""), "presentes, salvo lo dispuesto en el Artículo 6 de esta");
  // The reference is the link on “Artículo 6 de esta Ley”; the quotation ends inside it.
  assert.match(card, /<a class="xref"[^>]*><mark class="quote">Artículo 6 de esta<\/mark> Ley<\/a>/, "the link's quoted words are highlighted inside it");
  assert.doesNotMatch(card, /quote-not-found/);
  // Only that card has a highlight.
  assert.equal([...page.matchAll(/<mark class="quote">/g)].length, highlighted(card).length);
});

test("a quote link highlights the words as the provision prints them, whatever marks and spacing the quotation used", async () => {
  const answer: QuoteAnswer = JSON.parse(await checkQuote("huertos 3", 'Ley, "huerto"  significa'));
  const card = cardOf((await open(answer.quoteLink)).page, "huertos 3");
  // "huerto" is a defined term (issue #26): the highlight stops at the edges of its colouring and starts again inside it.
  assert.equal(highlighted(card).join(""), "Ley, “huerto” significa");
});

test("a quote link whose words are not in the provision opens it with a prominent message saying so", async () => {
  const link = quoteLinkTo("huertos 4 from compilacion-2025", "huertos 4", "compuesta por siete miembros");
  const card = cardOf((await open(link)).page, "huertos 4");
  const message = /<p class="quote-not-found" role="alert">([\s\S]*?)<\/p>/.exec(card)?.[1];
  assert.ok(message !== undefined, "the card carries the message");
  assert.equal(visibleText(message), "The quoted words are not in this provision: “compuesta por siete miembros”. Nothing is highlighted.");
  assert.deepEqual(highlighted(card), []);
});

test("a quote link in a language the provision is not served in says its words cannot be checked", async () => {
  const query = new URLSearchParams({ identity: "huertos 4 from compilacion-2025", address: "huertos 4", language: "en", quote: "Se crea la Junta" });
  const card = cardOf((await open(`${tool.url}provision?${query}`)).page, "huertos 4");
  const message = /<p class="quote-not-found" role="alert">([\s\S]*?)<\/p>/.exec(card)?.[1];
  assert.equal(visibleText(message ?? ""), "The quoted words cannot be checked here: this provision is served only in es, and the link quotes it in en. Nothing is highlighted.");
  assert.deepEqual(highlighted(card), []);
});

test("the instructions every agent receives tell it to check each quotation before giving it", () => {
  assert.match(agent.getInstructions() ?? "", /Check every quotation with check_quote before you give it, and give the quote link it returns/);
});

test("words a law has superseded are never confirmed as a quotation", async (t) => {
  // Ley 3-2026 amends huertos 6, and its wording is not approved.
  const amended = await copyOfFixture();
  await enterLaw3Of2026(amended);
  const other = await startTool(amended);
  t.after(() => other.stop());
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", other.url)));
  t.after(() => client.close());

  const result = await client.callTool({ name: "check_quote", arguments: { address: "huertos 6", words: "La Junta podrá revocar un permiso" } });
  const text = String((Array.isArray(result.content) ? result.content : [])[0]?.text);
  assert.match(text, /^The words of huertos 6 are not given, so no quotation from them is confirmed\. Ley 3-2026 amends this provision/);
  assert.doesNotMatch(text, /provision\?/, "no quote link is given");
});

test("a quote link with no words says so, and highlights nothing", async () => {
  const query = new URLSearchParams({ identity: "huertos 4 from compilacion-2025", address: "huertos 4", language: "es", quote: "  " });
  const card = cardOf((await open(`${tool.url}provision?${query}`)).page, "huertos 4");
  const message = /<p class="quote-not-found" role="alert">([\s\S]*?)<\/p>/.exec(card)?.[1];
  assert.equal(visibleText(message ?? ""), "The link quotes no words. Nothing is highlighted.");
});

test("an address with an inciso is not checked as if the whole provision were the inciso", async () => {
  // The words are in riego 3(b), not in 3(a).
  const answer = await checkQuote("riego 3(a)", "En sequía, cada parcela riega una vez por semana");
  assert.match(answer, /^check_quote checks a whole provision\. Give the address riego 3, without the inciso \(a\)\./);
  assert.doesNotMatch(answer, /provision\?/, "no quote link is given");
});

test("an accented letter matches whichever way the quotation encodes it", async () => {
  // “á” written as “a” followed by a combining acute accent.
  const answer: QuoteAnswer = JSON.parse(await checkQuote("huertos 4-A", "Las decisiones se tomara\u0301n"));
  assert.equal(answer.quotedWords, "Las decisiones se tomarán");
});
