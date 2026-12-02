// Test place two: a provision reached by its second cite (issue #61), through
// the running tool over HTTP. A cite typed in any declared written style, on
// any body of law's page, lands on its provision; an agent's fetch and quote
// check by cite answer exactly as by the address; a cross-reference by cite
// is a link like any other. The cites are written by hand in huertos-cites.ts.

import { test } from "node:test";
import assert from "node:assert/strict";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import {
  CITES_NOT_HELD,
  NAMED_IN_EACH_STYLE,
  NUMBERS_RUNNING_ON,
  TITLES_RUNNING_ON,
  RESPACED_CITES,
  UNDECLARED_STYLES,
  WRITTEN_CITES,
  copyOfFixtureWithCiteReference,
  norma1Naming,
} from "../fixtures/huertos-cites.ts";
import { cardOf, visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

// Huertos prints its cites; riego's Norma 1 names huertos' Artículo 3 by its cite.
const tool = await startTool(await copyOfFixtureWithCiteReference());
test.after(() => tool.stop());

const agent = new Client({ name: "test-agent", version: "1.0.0" });
await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
test.after(() => agent.close());

/** Asks the tool for a path without following a redirect. */
function ask(path: string): Promise<Response> {
  return fetch(new URL(path, tool.url), { redirect: "manual" });
}

/** A typed jump from the page of the body of law `reading`. */
function jump(typed: string, reading: string): Promise<Response> {
  return ask(`/jump?to=${encodeURIComponent(typed)}&in=${reading}`);
}

/** The text of a tool's one answer. */
async function call(name: string, args: Record<string, string>): Promise<string> {
  const result = await agent.callTool({ name, arguments: args });
  const content = Array.isArray(result.content) ? result.content : [];
  assert.equal(content.length, 1, "one text answer");
  return String(content[0]?.text);
}

/** The first paragraph of an answer, before the amendment registers a "nothing" answer ends with. */
function said(answer: string): string {
  return answer.split("\n\n")[0] ?? "";
}

/** Where a jump to an address lands, as the Reader's own jump sends it. */
function cardLink(address: string): string {
  return `/#${address.replace(" ", "-")}`;
}

test("a cite typed in each declared written style, on any body of law's page, lands on its provision's card", async () => {
  for (const [typed, address] of [...WRITTEN_CITES, ...RESPACED_CITES]) {
    for (const reading of ["huertos", "riego"]) {
      const response = await jump(typed, reading);
      assert.equal(response.status, 303, `jumping to "${typed}" from ${reading}`);
      assert.equal(response.headers.get("location"), cardLink(address), `jumping to "${typed}" from ${reading}`);
    }
  }
});

test("a cite in a declared style that no provision carries says so plainly, and the Reader does not move", async () => {
  for (const typed of CITES_NOT_HELD) {
    for (const reading of ["huertos", "riego"]) {
      const response = await jump(typed, reading);
      assert.equal(response.status, 404, `jumping to "${typed}" from ${reading}`);
      assert.equal(response.headers.get("location"), null);
      const page = visibleText(await response.text());
      const cite = typed.replace(/\s+/g, " ").trim();
      assert.ok(page.includes(`No provision in the Library carries the L.P.R.A. cite “${cite}”. The Reader has not moved.`), page);
      assert.doesNotMatch(page, /Artículo \d/, `no guess is offered for "${typed}"`);
    }
  }
});

test("words in no declared style reach nothing, and the Reader does not move", async () => {
  for (const typed of UNDECLARED_STYLES) {
    const response = await jump(typed, "huertos");
    assert.equal(response.status, 404, `jumping to "${typed}"`);
    assert.equal(response.headers.get("location"), null);
    const page = visibleText(await response.text());
    assert.ok(page.includes("The Reader has not moved."), page);
    assert.doesNotMatch(page, /Artículo \d/, `no guess is offered for "${typed}"`);
  }
});

test("an agent's fetch by cite returns exactly what the address returns, naming the provision by its address", async () => {
  for (const [typed, address] of [...WRITTEN_CITES, ...RESPACED_CITES]) {
    const byCite = await call("get_provision", { address: typed });
    assert.equal(byCite, await call("get_provision", { address }), `fetching "${typed}"`);
    assert.equal(JSON.parse(byCite).address, address);
  }
});

test("an agent's fetch by a cite no provision carries, or in no declared style, returns nothing, plainly", async () => {
  for (const typed of CITES_NOT_HELD) {
    const cite = typed.replace(/\s+/g, " ").trim();
    assert.equal(
      said(await call("get_provision", { address: typed })),
      `No provision in the Library carries the L.P.R.A. cite “${cite}”. Nothing is returned, and no nearest provision is offered.`,
    );
  }
  for (const typed of UNDECLARED_STYLES) {
    assert.match(said(await call("get_provision", { address: typed })), /^No provision or rule group has the address “.*” in the Library\. Nothing is returned, and no nearest provision is offered\.$/u, typed);
  }
});

test("a quote check by cite gives the same answer and the same quote link as by address; the link carries identity and address", async () => {
  const words = "Tres miembros constituirán quórum.";
  const missing = "Cuatro miembros constituirán quórum.";
  for (const [typed, address] of WRITTEN_CITES) {
    assert.equal(await call("check_quote", { address: typed, words }), await call("check_quote", { address, words }), typed);
    assert.equal(await call("check_quote", { address: typed, words: missing }), await call("check_quote", { address, words: missing }), typed);
  }
  const found = JSON.parse(await call("check_quote", { address: "99 LPRA sec. 103", words: "Para fines de esta Ley" }));
  assert.equal(found.address, "huertos 3");
  const link = new URL(found.quoteLink);
  assert.equal(link.pathname, "/provision");
  assert.equal(link.searchParams.get("identity"), "huertos 3 from compilacion-2025");
  assert.equal(link.searchParams.get("address"), "huertos 3");
});

test("a quote check by a cite no provision carries, or in no declared style, checks nothing", async () => {
  for (const typed of CITES_NOT_HELD) {
    const cite = typed.replace(/\s+/g, " ").trim();
    assert.equal(said(await call("check_quote", { address: typed, words: "Junta" })), `No provision in the Library carries the L.P.R.A. cite “${cite}”. No words were checked.`);
  }
  for (const typed of UNDECLARED_STYLES) {
    assert.match(said(await call("check_quote", { address: typed, words: "Junta" })), /No words were checked\.$/u, typed);
  }
});

test("the agent's tool descriptions say a provision may be named by its second cite", async () => {
  const { tools } = await agent.listTools();
  for (const name of ["get_provision", "check_quote"]) {
    const description = tools.find((t) => t.name === name)?.description ?? "";
    assert.match(description, /second cite/, name);
  }
});

test("a cross-reference by cite is a link to the provision it names, and appears in that provision's \"Referred to by\"", async () => {
  const riego = await (await ask("/?body=riego")).text();
  const norma1 = cardOf(riego, "riego 1");
  const link = /<a\b[^>]*class="xref"[^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/.exec(norma1);
  assert.equal(link?.[2], "99 L.P.R.A. sec. 103");
  assert.match(link?.[1] ?? "", /#huertos-3$/);

  const huertos = await (await ask("/")).text();
  const referredTo = /<div\b[^>]*class="referred-to-by"[^>]*>([\s\S]*?)<\/div>/.exec(cardOf(huertos, "huertos 3"));
  assert.match(visibleText(referredTo?.[1] ?? ""), /Referred to by.*Norma 1.*99 L\.P\.R\.A\. sec\. 103/);
});

test("an agent's fetch shows a reference by cite like any other: by address, both ways", async () => {
  const norma1 = JSON.parse(await call("get_provision", { address: "riego 1" }));
  assert.deepEqual(
    norma1.refersTo.map((r: { namingWords: string; address: string }) => [r.namingWords, r.address]),
    [["99 L.P.R.A. sec. 103", "huertos 3"]],
  );
  const article3 = JSON.parse(await call("get_provision", { address: "huertos 3" }));
  assert.ok(
    article3.referredToBy.some((r: { address: string }) => r.address === "riego 1"),
    JSON.stringify(article3.referredToBy),
  );
});

test("a cross-reference by a cite no provision carries is shown, not linked, and says so", async (t) => {
  const other = await startTool(await copyOfFixtureWithCiteReference("Estas normas rigen el riego de las parcelas comunitarias, según el 99 L.P.R.A. sec. 105.\n"));
  t.after(() => other.stop());
  const riego = await (await fetch(new URL("/?body=riego", other.url))).text();
  const norma1 = cardOf(riego, "riego 1");
  assert.match(norma1, /<span\b[^>]*class="xref cite-not-held"[^>]*title="No provision in the Library carries the cite “99 L\.P\.R\.A\. sec\. 105”\."[^>]*>99 L\.P\.R\.A\. sec\. 105<\/span>/);
});

test("words far longer than any cite reach nothing, at once, by jump or by agent", async () => {
  // Pieces that each could end a cite's title in the Judiciary's style, run together, and a mark at the end
  // that no style ends with: words a pattern could take a time over that grows with the square of their length.
  const long = (pieces: number) => `${"1LPRAsec.".repeat(pieces)}§`;
  const started = Date.now();
  // A jump's words come in its address, which the Reader takes only so long.
  assert.equal((await jump(long(600), "huertos")).status, 404);
  // An agent's address over 200 characters is refused before it is read.
  assert.match(said(await call("get_provision", { address: long(20_000) })), /expected string to have <=200 characters/u);
  assert.match(said(await call("check_quote", { address: long(20_000), words: "Junta" })), /expected string to have <=200 characters/u);
  assert.ok(Date.now() - started < 5_000, `answered in ${Date.now() - started} ms`);
});

test("a number that runs on past a held section or title links to nothing, and adds nothing to that provision's \"Referred to by\"", async (t) => {
  for (const cite of [...NUMBERS_RUNNING_ON, ...TITLES_RUNNING_ON]) {
    const other = await startTool(await copyOfFixtureWithCiteReference(norma1Naming(cite)));
    t.after(() => other.stop());
    const riego = await (await fetch(new URL("/?body=riego", other.url))).text();
    assert.doesNotMatch(cardOf(riego, "riego 1"), /<a\b[^>]*class="xref/, cite);
    const huertos = await (await fetch(new URL("/", other.url))).text();
    const referredTo = /<div\b[^>]*class="referred-to-by"[^>]*>([\s\S]*?)<\/div>/.exec(cardOf(huertos, "huertos 3"));
    assert.match(visibleText(referredTo?.[1] ?? ""), /Referred to by: none/, cite);
  }
});

test("words in no declared style, typed in the jump box, are not described as a number of the body being read", async () => {
  const response = await jump("99 LPRA § 103", "riego");
  assert.equal(response.status, 404);
  const page = visibleText(await response.text());
  assert.ok(
    page.includes("“99 LPRA § 103” is not a provision number in Reglamento de Riego de los Huertos de Villa Inventada, an address, or a second cite in a written style the Library accepts. The Reader has not moved."),
    page,
  );
});

test("a cross-reference by cite in each written style links to its provision, which lists it in \"Referred to by\"", async (t) => {
  for (const cite of NAMED_IN_EACH_STYLE) {
    const other = await startTool(await copyOfFixtureWithCiteReference(norma1Naming(cite)));
    t.after(() => other.stop());
    const riego = await (await fetch(new URL("/?body=riego", other.url))).text();
    const link = /<a\b[^>]*class="xref"[^>]*href="([^"]*)"[^>]*>([^<]*)<\/a>/.exec(cardOf(riego, "riego 1"));
    assert.equal(link?.[2], cite);
    assert.match(link?.[1] ?? "", /#huertos-3$/, cite);
    const huertos = await (await fetch(new URL("/", other.url))).text();
    const referredTo = /<div\b[^>]*class="referred-to-by"[^>]*>([\s\S]*?)<\/div>/.exec(cardOf(huertos, "huertos 3"));
    assert.ok(visibleText(referredTo?.[1] ?? "").includes(`Norma 1`), cite);
    assert.ok(visibleText(referredTo?.[1] ?? "").includes(cite.replace(/\s+/g, " ")), cite);
  }
});
