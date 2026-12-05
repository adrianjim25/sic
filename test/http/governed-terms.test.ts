// Test place two: governed terms in the Reader and for agents (issue #161), on
// the running tool with the invented fixture bodies of law. The fixture's
// huertos reading is given the governed term "Junta", governed by Artículo 4
// ("Creación de la Junta"); outside Artículo 4 the word is printed in
// Artículos 3, 5 and 6. Expected values are written by hand from the
// fixture's text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { cardOf, unescapeHtml, visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

const library = await copyOfFixture();
const file = join(library, "bodies", "huertos", "reading.json");
await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), governedTerms: [{ term: "Junta", forms: ["Junta"], governedBy: ["4"] }] }));
const tool = await startTool(library);
test.after(() => tool.stop());
const page = await (await fetch(tool.url)).text();

const MENTIONING = ["3", "5", "6"];

/** The words coloured in a card's words, by their class. */
function colouredIn(card: string, kind: "defined-term" | "governed-term"): string[] {
  const text = /<div class="text">([\s\S]*?)<\/div>/.exec(card)?.[1] ?? "";
  return [...text.matchAll(new RegExp(`<span\\b[^>]*class="${kind}"[^>]*>([^<]*)<\\/span>`, "g"))].map(([, words]) => unescapeHtml(words));
}

/** A card's side panel. */
function panelOf(card: string): string {
  return /<aside\b[^>]*class="side-panel"[^>]*>([\s\S]*?)<\/aside>/.exec(card)?.[1] ?? "";
}

test("Junta is coloured as a governed term in each provision outside Artículo 4 that prints it, and each opens Artículo 4 as an agent's reading", () => {
  for (const number of MENTIONING) {
    const card = cardOf(page, `huertos ${number}`);
    assert.ok(colouredIn(card, "governed-term").includes("Junta"), number);
    const panel = panelOf(card);
    const governed = /<details\b[^>]*class="governed"[^>]*data-term="Junta"[^>]*>([\s\S]*?)<\/details>/.exec(panel)?.[1] ?? "";
    assert.ok(governed.includes('href="#huertos-4"'), `${number} links to Artículo 4`);
    // The governing provision's title, from the Library.
    assert.ok(visibleText(governed).includes("Creación de la Junta"), number);
    assert.match(panel, /<div class="governed-terms" data-whose="agent">\s*<div class="label">Governed terms <span class="whose">an agent's reading, not the text<\/span>/);
  }
  // Artículo 2 does not print it.
  assert.deepEqual(colouredIn(cardOf(page, "huertos 2"), "governed-term"), []);
  assert.ok(!/class="[^"]*defined-term[^"]*governed-term|class="[^"]*governed-term[^"]*defined-term/.test(page), "never both colours at once");
});

test("Artículo 4 lists the three under Mentioned by name in, apart from Referred to by", () => {
  const mentioned = /<div class="mentioned-in"[^>]*>([\s\S]*?)<\/div>/.exec(cardOf(page, "huertos 4"))?.[1] ?? "";
  const item = /<li><q>Junta<\/q>: ([\s\S]*?)<\/li>/.exec(mentioned)?.[1] ?? "";
  assert.deepEqual(
    visibleText(item).split(" , ").join(", ").split(", "),
    MENTIONING.map((n) => `Artículo ${n}`),
  );
  assert.ok(visibleText(mentioned).includes("an agent's reading"));
});

test("get_provision gives a provision's governed terms and a governing provision's mentions, in a field marked as an agent's reading", async (t) => {
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  const get = async (address: string) => {
    const result = await agent.callTool({ name: "get_provision", arguments: { address } });
    const content = Array.isArray(result.content) ? result.content : [];
    return JSON.parse(String(content[0].text)) as { agentsReading: { whose: string; governedTerms: { term: string; governedBy: { address: string; title: string }[] }[]; mentionedIn: { term: string; provisions: string[] }[] } };
  };
  const mentioning = await get("huertos 5");
  assert.match(mentioning.agentsReading.whose, /agent's reading.*never quote or cite it as the law/);
  assert.deepEqual(
    mentioning.agentsReading.governedTerms.find((g) => g.term === "Junta")?.governedBy.map(({ address, title }) => ({ address, title })),
    [{ address: "huertos 4", title: "Creación de la Junta." }],
  );
  const governing = await get("huertos 4");
  assert.deepEqual(governing.agentsReading.mentionedIn.find((m) => m.term === "Junta")?.provisions, MENTIONING.map((n) => `huertos ${n}`));
});
