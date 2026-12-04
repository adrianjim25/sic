// Test place two: the Rules' governed terms (issue #161), on the running tool
// started on a signed copy of the repository's own library folder. The
// agent's reading says Regla 36 ("Sentencia dictada sumariamente") governs
// "sentencia sumaria". Outside Regla 36 the words are printed in Reglas 10.2,
// 10.3, 39.1, 42.2 and 70, read from the PDF by eye.

import { test } from "node:test";
import assert from "node:assert/strict";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { signedCopyOfRepositoryLibrary } from "../fixtures/passphrase.ts";
import { cardOf, unescapeHtml, visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

const tool = await startTool(await signedCopyOfRepositoryLibrary());
test.after(() => tool.stop());
const page = await (await fetch(tool.url)).text();

const MENTIONING = ["10.2", "10.3", "39.1", "42.2", "70"];

/** Rule group 36's card, up to its list of members. */
function rule36(): { id: string; card: string } {
  const match = /<div class="rule-group" id="([^"]*)" data-rule-group="rpc 36">([\s\S]*?)<p class="label">Members<\/p>/.exec(page);
  assert.ok(match, "there is a card for rule group rpc 36");
  return { id: match[1], card: match[2] };
}

/** The words coloured in a card's words, by their class. */
function colouredIn(card: string, kind: "defined-term" | "governed-term"): string[] {
  const text = /<div class="text">([\s\S]*?)<\/div>/.exec(card)?.[1] ?? "";
  return [...text.matchAll(new RegExp(`<span\\b[^>]*class="${kind}"[^>]*>([^<]*)<\\/span>`, "g"))].map(([, words]) => unescapeHtml(words));
}

/** A card's side panel. */
function panelOf(card: string): string {
  return /<aside\b[^>]*class="side-panel"[^>]*>([\s\S]*?)<\/aside>/.exec(card)?.[1] ?? "";
}

test("sentencia sumaria is coloured as a governed term in each of the five provisions outside Regla 36, and each opens Regla 36", () => {
  const { id } = rule36();
  for (const number of MENTIONING) {
    const card = cardOf(page, `rpc ${number}`);
    assert.ok(colouredIn(card, "governed-term").includes("sentencia sumaria"), number);
    const governed = /<details\b[^>]*class="governed"[^>]*data-term="sentencia sumaria"[^>]*>([\s\S]*?)<\/details>/.exec(panelOf(card))?.[1] ?? "";
    assert.ok(governed.includes(`href="#${id}"`), `${number} links to Regla 36`);
    // The governing rule's title, from the Library.
    assert.ok(visibleText(governed).includes("Sentencia dictada sumariamente"), number);
  }
});

test("Regla 36 lists the five under Mentioned by name in, apart from Referred to by", () => {
  const mentioned = /<div class="mentioned-in"[^>]*>([\s\S]*?)<\/div>/.exec(rule36().card)?.[1] ?? "";
  const item = /<li><q>sentencia sumaria<\/q>: ([\s\S]*?)<\/li>/.exec(mentioned)?.[1] ?? "";
  assert.deepEqual(
    visibleText(item).split(" , ").join(", ").split(", "),
    MENTIONING.map((n) => `Regla ${n}`),
  );
  assert.ok(visibleText(mentioned).includes("an agent's reading"));
});

test("sentencia sumaria is one governed term, never a defined term's colour, and its panel still defines sentencia", () => {
  const card = cardOf(page, "rpc 10.3");
  // "sentencia" alone in the title stays a defined term; inside "sentencia sumaria" it is not marked apart.
  assert.ok(!colouredIn(card, "defined-term").includes("sentencia sumaria"));
  assert.ok(!/<span\b[^>]*class="defined-term"[^>]*>sentencia<\/span> sumaria/.test(card));
  assert.ok(!/class="[^"]*defined-term[^"]*governed-term|class="[^"]*governed-term[^"]*defined-term/.test(page), "never both colours at once");
  const panel = panelOf(cardOf(page, "rpc 39.1"));
  assert.match(panel, /<details\b[^>]*class="definition"[^>]*data-term="sentencia"/);
  const summary = /<details\b[^>]*class="governed"[^>]*data-term="sentencia sumaria"[^>]*>\s*<summary>([\s\S]*?)<\/summary>/.exec(panel)?.[1] ?? "";
  assert.equal(visibleText(summary), "sentencia sumaria governed by Regla 36 , as an agent reads it");
  assert.match(panel, /<div class="governed-terms" data-whose="agent">\s*<div class="label">Governed terms <span class="whose">an agent's reading, not the text<\/span>/);
});

test("get_provision gives a provision's governed terms and a governing rule's mentions, in a field marked as an agent's reading", async (t) => {
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  const get = async (address: string) => {
    const result = await agent.callTool({ name: "get_provision", arguments: { address } });
    const content = Array.isArray(result.content) ? result.content : [];
    return JSON.parse(String(content[0].text)) as { agentsReading: { whose: string; governedTerms: { term: string; governedBy: { address: string; title: string }[] }[]; mentionedIn: { term: string; provisions: string[] }[] } };
  };
  const mentioning = await get("rpc 39.1");
  assert.match(mentioning.agentsReading.whose, /agent's reading.*never quote or cite it as the law/);
  assert.deepEqual(
    mentioning.agentsReading.governedTerms.find((g) => g.term === "sentencia sumaria")?.governedBy.map(({ address, title }) => ({ address, title })),
    [{ address: "rpc 36", title: "Sentencia dictada sumariamente" }],
  );
  const governing = await get("rpc 36");
  assert.deepEqual(governing.agentsReading.mentionedIn.find((m) => m.term === "sentencia sumaria")?.provisions, MENTIONING.map((n) => `rpc ${n}`));
});

test("the Rules' terms page lists every defined and governed term the build kept, each with its provision and the provisions that use it (issue #162)", async () => {
  const html = await (await fetch(new URL("/terms?in=rpc", tool.url))).text();
  const listed = (kind: string) => {
    const list = new RegExp(`<ul class="terms ${kind}-terms">([\\s\\S]*?)<\\/ul>`).exec(html)?.[1] ?? "";
    return new Map([...list.matchAll(/<li\b[^>]*data-term="([^"]*)"[^>]*>([\s\S]*?)<\/li>/g)].map(([, term, inner]) => [unescapeHtml(term), visibleText(inner)]));
  };
  // As library/check-report.md lists them: 10 defined terms and 24 governed terms kept.
  const defined = listed("defined");
  const governed = listed("governed");
  assert.equal(defined.size, 10);
  assert.equal(governed.size, 24);
  assert.match(defined.get("fondos sobrantes") ?? "", /defined in Regla 20\.6 ?, for Regla 20\.6 only .* Used in Regla 20\.6$/);
  assert.match(defined.get("respuesta evasiva o incompleta") ?? "", /defined in Regla 34\.2 ?, for inciso \(b\) of Regla 34\.2 only/);
  const sumaria = governed.get("sentencia sumaria") ?? "";
  assert.match(sumaria, /governed by Regla 36 ?, as an agent reads it Sentencia dictada sumariamente/);
  const usedIn = (/Used in (.*)$/.exec(sumaria)?.[1] ?? "").split(/ ?, /);
  // Seven, as the check report counts: the five outside Regla 36 and two of its members.
  assert.equal(usedIn.length, 7);
  for (const number of MENTIONING) assert.ok(usedIn.includes(`Regla ${number}`), number);
});
