// Test place two: a second cite printed in a provision's heading, through the
// running tool over HTTP (issue #59). The lawyer sees it on the card; an
// agent gets it with the provision. The cites expected are written by hand in
// huertos-cites.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { HUERTOS_CITES, copyOfFixtureWithCites } from "../fixtures/huertos-cites.ts";
import { SOBRE, copyOfFixtureWithMercados } from "../fixtures/mercados-copy.ts";
import { cardOf, visibleText } from "./cards.ts";
import { searchResults } from "./search-results.ts";
import { startTool } from "./tool.ts";

const library = await copyOfFixtureWithCites();
const tool = await startTool(library);
test.after(() => tool.stop());

const agent = new Client({ name: "test-agent", version: "1.0.0" });
await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
test.after(() => agent.close());

// Each body of law has a page of its own (issue #58); huertos' cards are on huertos' page.
const page = await (await fetch(new URL("/?body=huertos", tool.url))).text();

/** A card's second cite, as visible text, or undefined when it shows none. */
function citeOn(card: string): string | undefined {
  const cite = /<p class="second-cite">([\s\S]*?)<\/p>/.exec(card)?.[1];
  return cite === undefined ? undefined : visibleText(cite);
}

test("the card shows the second cite with its label, apart from the title", () => {
  const card = cardOf(page, "huertos 2");
  assert.equal(citeOn(card), "L.P.R.A. (99 L.P.R.A. § 102)");
  assert.equal(visibleText(/<h3>([\s\S]*?)<\/h3>/.exec(card)?.[1] ?? ""), "Artículo 2 Propósito.");
});

test("a card whose heading prints no cite shows none", () => {
  assert.equal(citeOn(cardOf(page, "huertos 5")), undefined);
});

test("a body of law whose definition declares no second cite shows none on its page", async () => {
  const riego = await (await fetch(new URL("/?body=riego", tool.url))).text();
  assert.match(riego, /data-address="riego /, "riego's page shows its cards");
  assert.doesNotMatch(riego, /class="second-cite"/);
});

test("agent fetch returns the second cite with the provision, named, as printed and in its parts", async () => {
  const result = await agent.callTool({ name: "get_provision", arguments: { address: "huertos 3" } });
  const content = Array.isArray(result.content) ? result.content : [];
  const answer = JSON.parse(String(content[0]?.text));
  assert.equal(answer.title, "Definiciones.");
  assert.deepEqual(answer.secondCite, { name: "L.P.R.A.", ...HUERTOS_CITES["3"] });

  const none = await agent.callTool({ name: "get_provision", arguments: { address: "huertos 5" } });
  const noneContent = Array.isArray(none.content) ? none.content : [];
  assert.equal("secondCite" in JSON.parse(String(noneContent[0]?.text)), false);
});

test("the check report lists every heading that prints no second cite", async () => {
  const report = await readFile(join(library, "check-report.md"), "utf8");
  assert.ok(report.includes("Headings that print no second cite, though the definition declares one. Check each against the PDF:\n\n- huertos 5\n"), report);
});

/** The text of a tool's one answer. */
async function call(name: string, args: Record<string, string>): Promise<string> {
  const result = await agent.callTool({ name, arguments: args });
  const content = Array.isArray(result.content) ? result.content : [];
  assert.equal(content.length, 1, "one text answer");
  return String(content[0]?.text);
}

test("word search, in the Reader or by an agent, never finds a cite's words", async () => {
  for (const words of ["L.P.R.A.", "L.P.R.A. § 102", "102)"]) {
    const results = searchResults(await (await fetch(new URL(`/search?q=${encodeURIComponent(words)}`, tool.url))).text());
    assert.deepEqual(results, [], `searching the Reader for "${words}"`);
    assert.match(await call("search", { words }), /^Nothing was found for/, `an agent searching for "${words}"`);
  }
});

test("a quote check never matches a cite's words, whole or in part", async () => {
  for (const words of ["(99 L.P.R.A. § 102)", "L.P.R.A. § 102", "102)"]) {
    assert.match(await call("check_quote", { address: "huertos 2", words }), /are not in huertos 2\. No quote link is given\./, `checking "${words}"`);
  }
});

test("after a cite-looking string inside a title that runs on, the real cite's last piece is neither found by search nor accepted by a quote check", async (t) => {
  const mercados = await startTool(await copyOfFixtureWithMercados(SOBRE));
  t.after(() => mercados.stop());
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", mercados.url)));
  t.after(() => client.close());
  const answer = async (name: string, args: Record<string, string>) => {
    const result = await client.callTool({ name, arguments: args });
    return String((Array.isArray(result.content) ? result.content : [])[0]?.text);
  };

  const fetched = JSON.parse(await answer("get_provision", { address: "mercados 1.4" }));
  assert.equal(fetched.title, "Sobre (99 L.P.R.A. § 101) y su alcance");
  assert.deepEqual(fetched.secondCite, { name: "L.P.R.A.", printed: "(99 L.P.R.A. § 104)", title: "99", section: "104" });
  assert.deepEqual(fetched.words, [{ depth: 0, words: "Texto." }]);

  assert.deepEqual(searchResults(await (await fetch(new URL(`/search?q=${encodeURIComponent("104)")}`, mercados.url))).text()), []);
  assert.match(await answer("search", { words: "104)" }), /^Nothing was found for/);
  assert.match(await answer("check_quote", { address: "mercados 1.4", words: "104)" }), /are not in mercados 1\.4\. No quote link is given\./);
});
