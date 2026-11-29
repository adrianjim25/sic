// Test place two: front matter, and compiler's notes marked inside a
// provision, through the running tool over HTTP (issue #57). The lawyer reads
// them in the Reader; an agent reaches the Library with the official MCP SDK's
// client. The words expected are written by hand in huertos-notes.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { FRONT_MATTER, HUERTOS_PUBLISHER, NOTE_ON_A_HEADING, NOTE_ON_ITS_OWN, copyOfFixtureWithNotes } from "../fixtures/huertos-notes.ts";
import { cardOf, visibleText } from "./cards.ts";
import { searchResults } from "./search-results.ts";
import { startTool } from "./tool.ts";

const library = await copyOfFixtureWithNotes();
const tool = await startTool(library);
test.after(() => tool.stop());

const agent = new Client({ name: "test-agent", version: "1.0.0" });
await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
test.after(() => agent.close());

/** The text of a tool's one answer. */
async function call(name: string, args: Record<string, string>): Promise<string> {
  const result = await agent.callTool({ name, arguments: args });
  const content = Array.isArray(result.content) ? result.content : [];
  assert.equal(content.length, 1, "one text answer");
  assert.equal(content[0].type, "text");
  return String(content[0].text);
}

const page = await (await fetch(tool.url)).text();

/** A card's compiler's notes, as visible text, one per note. */
function compilersNotesOn(card: string): string[] {
  return [...card.matchAll(/<aside class="compilers-note">([\s\S]*?)<\/aside>/g)].map(([, inner]) => visibleText(inner));
}

/** A card's text: its paragraphs, as visible text. */
function textOf(card: string): string {
  return visibleText(/<div class="text">([\s\S]*?)<\/div>/.exec(card)?.[1] ?? "");
}

/** A card's heading, as visible text. */
function headingOf(card: string): string {
  return visibleText(/<h3>([\s\S]*?)<\/h3>/.exec(card)?.[1] ?? "");
}

test("a note that opens on a provision's heading shows on that provision's card, apart from its text, marked as the compiler's and naming the publisher", () => {
  const card = cardOf(page, "huertos 5");
  assert.deepEqual(compilersNotesOn(card), [`Compiler's note, by ${HUERTOS_PUBLISHER}. It is not part of the provision's text. ${NOTE_ON_A_HEADING}`]);
  assert.equal(headingOf(card), "Artículo 5 Solicitud de permiso.");
  assert.equal(textOf(card), "Todo grupo de vecinos podrá solicitar a la Junta un permiso para cultivar un huerto & cuidarlo por un término de dos años.");
});

test("a note standing on its own shows on the card of the provision it is in, and its two paragraphs stay as they are", () => {
  const card = cardOf(page, "huertos 2");
  assert.deepEqual(compilersNotesOn(card), [`Compiler's note, by ${HUERTOS_PUBLISHER}. It is not part of the provision's text. ${NOTE_ON_ITS_OWN}`]);
  assert.equal(
    textOf(card),
    "El propósito de esta Ley es fomentar el cultivo de alimentos en terrenos públicos en desuso. Se reconoce el derecho de los vecinos a organizarse para ese fin.",
  );
  assert.deepEqual(compilersNotesOn(cardOf(page, "huertos 1")), [], "a card with no note shows none");
});

test("copying a provision's text copies its words, never its note", () => {
  const card = cardOf(page, "huertos 5");
  const copied = /<template class="copy-text-content">([\s\S]*?)<\/template>/.exec(card)?.[1] ?? "";
  assert.ok(copied.includes("Todo grupo de vecinos"));
  assert.ok(!copied.includes("enmendado"));
});

test("the front matter shows before the first provision and has no address", () => {
  const aside = /<aside class="front-matter"[^>]*>([\s\S]*?)<\/aside>/.exec(page);
  assert.ok(aside, "the front matter is shown");
  assert.equal(visibleText(aside[1]), FRONT_MATTER.join(" "));
  assert.doesNotMatch(aside[0], /\b(?:id|data-address)=/);
  assert.ok(page.indexOf(aside[0]) < page.indexOf("<article"), "it comes before the first provision's card");
});

test("word search in the Reader does not find a note's words", async () => {
  for (const words of ["enmendado", "Ley 9-2024", "añadido"]) {
    const results = searchResults(await (await fetch(new URL(`/search?q=${encodeURIComponent(words)}`, tool.url))).text());
    assert.deepEqual(results, [], `searching for "${words}"`);
  }
  // The title on the same line as the note is still found.
  const title = searchResults(await (await fetch(new URL(`/search?q=${encodeURIComponent("Solicitud de permiso")}`, tool.url))).text());
  assert.deepEqual(title.map((r) => r.heading), ["Artículo 5 Solicitud de permiso."]);
});

test("an agent's word search does not find a note's words", async () => {
  assert.match(await call("search", { words: "enmendado" }), /^Nothing was found for “enmendado”\./);
});

test("a quote check of a note's words against its provision says they are not there", async () => {
  const answer = await call("check_quote", { address: "huertos 5", words: "Este Artículo fue enmendado por la Ley 9-2024." });
  assert.match(answer, /^The words “Este Artículo fue enmendado por la Ley 9-2024\.” are not in huertos 5\. No quote link is given\./);
  const own = await call("check_quote", { address: "huertos 2", words: "El segundo párrafo fue añadido" });
  assert.match(own, /are not in huertos 2\. No quote link is given\./);
});

test("a quote link with a note's words highlights nothing and says they are not there", async () => {
  const query = new URLSearchParams({ identity: "huertos 5 from compilacion-2025", address: "huertos 5", language: "es", quote: "fue enmendado por la Ley 9-2024" });
  const opened = await (await fetch(new URL(`/provision?${query}`, tool.url))).text();
  const card = cardOf(opened, "huertos 5");
  assert.match(card, /class="quote-not-found"/);
  assert.doesNotMatch(card, /<mark\b/);
});

test("agent access never returns a note's words as part of a provision's title or words", async () => {
  for (const address of ["huertos 2", "huertos 5"]) {
    const answer = JSON.parse(await call("get_provision", { address }));
    const words = JSON.stringify({ title: answer.title, words: answer.words });
    for (const note of ["[Nota:", "enmendado", "añadido"]) assert.ok(!words.includes(note), `${address}'s title and words do not hold "${note}"`);
  }
  const list = await call("list_provisions", { body_of_law: "huertos" });
  assert.ok(!list.includes("[Nota:"), "no title in the list holds a note");
});

test("the check report lists each compiler's note found inside a provision, for the lawyer to check against the base text", async () => {
  const report = await readFile(join(library, "check-report.md"), "utf8");
  assert.ok(
    report.includes(
      [
        "Compiler's notes found inside provisions by the words that open and close them. Each is shown on its provision's card, never as its words:",
        "",
        `- huertos 2, page 2 (The Junta's bracketed notes): ${NOTE_ON_ITS_OWN}`,
        `- huertos 5, page 2 (The Junta's bracketed notes): ${NOTE_ON_A_HEADING}`,
      ].join("\n"),
    ),
    report,
  );
  assert.ok(report.includes("| Exposición de Motivos | front matter | 1 | from `/^EXPOSICIÓN DE MOTIVOS$/u` to the end of the page | 3 |"), report);
});
