// Test place two: concepts and implied meanings (issue #163), on the running
// tool with the invented fixture bodies of law. The fixture's reading is
// given a concept over Artículos 5 and 6 of the Ley de Huertos Comunitarios
// and an implied meaning read from Artículo 6. Each card shows them apart from
// its words, labelled as the agent's reading; a quote opens highlighted; the
// lawyer dismisses one, and it stays dismissed when written again. Expected
// values are written by hand from the fixture's text.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { approveLaw3 } from "../fixtures/amendments.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { cardOf, unescapeHtml, visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const PERMISOS = {
  name: "Permisos de cultivo",
  description: "Cómo se obtiene y se pierde el permiso para cultivar un huerto.",
  provisions: [
    { provision: "5", quote: "podrá solicitar a la Junta un permiso" },
    { provision: "6", quote: "podrá revocar un permiso por voto unánime" },
  ],
};
const UNANIME = {
  words: "voto unánime",
  meaning: "El voto de los cinco miembros de la Junta, no solo de los presentes.",
  provision: "6",
  quote: "por voto unánime de sus miembros",
  appliesIn: "its provision",
};

async function libraryWithReading(): Promise<string> {
  const library = await copyOfFixture();
  await writeReading(library);
  return library;
}

/** Writes huertos's reading with the concept and the implied meaning, the defined term "huerto" kept as the fixture has it. */
async function writeReading(library: string): Promise<void> {
  const file = join(library, "bodies", "huertos", "reading.json");
  const reading = JSON.parse(await readFile(file, "utf8"));
  await writeFile(file, JSON.stringify({ ...reading, concepts: [PERMISOS], impliedMeanings: [UNANIME] }));
}

async function started(library: string, t: TestContext): Promise<RunningTool> {
  const tool = await startTool(library);
  t.after(() => tool.stop());
  return tool;
}

const page = async (tool: RunningTool) => (await fetch(tool.url)).text();

/** The agent's reading block of a card, when it has one. */
function readingOf(card: string): string | undefined {
  return /<div\b[^>]*class="agents-reading"[^>]*>([\s\S]*?)<\/ul>\s*<\/div>/.exec(card)?.[1];
}

/** Each item of a block: its kind and its visible text, the dismiss button aside. */
function itemsOf(block: string): { kind: string; text: string }[] {
  return [...block.matchAll(/<li\b[^>]*class="(concept|implied-meaning)"[^>]*>([\s\S]*?)<\/li>/g)].map(([, kind, inner]) => ({
    kind,
    text: visibleText(inner.replace(/<form\b[\s\S]*?<\/form>/g, "")),
  }));
}

const hrefs = (html: string, className: string) => [...html.matchAll(new RegExp(`<a\\b[^>]*class="${className}"[^>]*href="([^"]*)"`, "g"))].map(([, href]) => unescapeHtml(href));

test("a concept whose quotes are in the text is shown on each of its provisions, labelled as the agent's reading, and its quote opens highlighted", async (t) => {
  const tool = await started(await libraryWithReading(), t);
  const html = await page(tool);
  const five = readingOf(cardOf(html, "huertos 5"));
  const six = readingOf(cardOf(html, "huertos 6"));
  assert.ok(five && six, "both cards have the block");
  assert.match(visibleText(five), /^The agent's reading inferred by an agent, not the text of the law/);
  assert.deepEqual(itemsOf(five), [
    { kind: "concept", text: "Concept Permisos de cultivo — Cómo se obtiene y se pierde el permiso para cultivar un huerto. Rests on “podrá solicitar a la Junta un permiso”" },
  ]);
  assert.deepEqual(itemsOf(six), [
    { kind: "concept", text: "Concept Permisos de cultivo — Cómo se obtiene y se pierde el permiso para cultivar un huerto. Rests on “podrá revocar un permiso por voto unánime”" },
    {
      kind: "implied-meaning",
      text: "Implied meaning voto unánime — El voto de los cinco miembros de la Junta, no solo de los presentes. (in this provision) Rests on “por voto unánime de sus miembros”",
    },
  ]);
  // Artículo 4 is under none.
  assert.equal(readingOf(cardOf(html, "huertos 4")), undefined);

  // The quote opens the card with exactly those words highlighted.
  const [quote] = hrefs(five, "reading-quote");
  const opened = await (await fetch(new URL(quote, tool.url))).text();
  const marked = [...cardOf(opened, "huertos 5").matchAll(/<mark class="quote">([\s\S]*?)<\/mark>/g)].map(([, words]) => visibleText(words)).join(" ");
  assert.equal(marked, "podrá solicitar a la Junta un permiso");
});

test("a concept links to its page: its description and every provision under it", async (t) => {
  const tool = await started(await libraryWithReading(), t);
  const [conceptPage] = hrefs(readingOf(cardOf(await page(tool), "huertos 5")) ?? "", "concept-link");
  const response = await fetch(new URL(conceptPage, tool.url));
  assert.equal(response.status, 200);
  const text = visibleText(await response.text());
  assert.match(text, /A concept of the agent's reading inferred by an agent, not the text of the law Permisos de cultivo Cómo se obtiene y se pierde el permiso para cultivar un huerto\./);
  assert.match(text, /Artículo 5 Solicitud de permiso\. Rests on “podrá solicitar a la Junta un permiso” Artículo 6 Revocación\. Rests on “podrá revocar un permiso por voto unánime”/);
});

test("no item is shown inside a provision's words, nor marked as a defined term", async (t) => {
  const tool = await started(await libraryWithReading(), t);
  const card = cardOf(await page(tool), "huertos 6");
  const words = /<div class="text">([\s\S]*?)<\/div>/.exec(card)?.[1] ?? "";
  assert.ok(!visibleText(words).includes("Permisos de cultivo"));
  assert.ok(!visibleText(words).includes("El voto de los cinco miembros"));
  assert.ok(!/class="defined-term"[^>]*>[^<]*(?:Permisos de cultivo|voto unánime)/.test(card));
  assert.ok(!/<div\b[^>]*class="agents-reading[^"]*defined-term/.test(card));
});

test("a dismissed item is not shown, and is still not shown after the same item is written again", async (t) => {
  const library = await libraryWithReading();
  const tool = await started(library, t);
  const block = readingOf(cardOf(await page(tool), "huertos 6")) ?? "";
  const meaning = /<li\b[^>]*class="implied-meaning"[^>]*>[\s\S]*?(<form\b[^>]*class="dismiss-reading"[\s\S]*?<\/form>)/.exec(block)?.[1];
  assert.ok(meaning, "the implied meaning has a dismiss button");
  const fields = new URLSearchParams([...meaning.matchAll(/<input\b[^>]*name="([^"]*)"[^>]*value="([^"]*)"/g)].map(([, name, value]) => [name, unescapeHtml(value)]));
  const response = await fetch(new URL("/additions/reading/dismiss", tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: new URL(tool.url).origin, "sec-fetch-site": "same-origin" },
    body: fields,
    redirect: "manual",
  });
  assert.equal(response.status, 303);
  const after = readingOf(cardOf(await page(tool), "huertos 6")) ?? "";
  assert.deepEqual(itemsOf(after).map((i) => i.kind), ["concept"]);
  // Kept with the lawyer's additions, saying what it was.
  const additions = JSON.parse(await readFile(join(library, "additions", "huertos.json"), "utf8"));
  assert.deepEqual(additions.dismissed.map((d: { what: string }) => d.what), ['the implied meaning of "voto unánime", shown on huertos 6']);

  // The agent writes the same item again, and the tool is started again.
  await tool.stop();
  await writeReading(library);
  const restarted = await started(library, t);
  assert.deepEqual(itemsOf(readingOf(cardOf(await page(restarted), "huertos 6")) ?? "").map((i) => i.kind), ["concept"]);
});

test("a dismissed concept is not shown on any of its provisions, and its page is gone", async (t) => {
  const tool = await started(await libraryWithReading(), t);
  const block = readingOf(cardOf(await page(tool), "huertos 5")) ?? "";
  const [conceptPage] = hrefs(block, "concept-link");
  const form = /<form\b[^>]*class="dismiss-reading"[\s\S]*?<\/form>/.exec(block)?.[0] ?? "";
  const fields = new URLSearchParams([...form.matchAll(/<input\b[^>]*name="([^"]*)"[^>]*value="([^"]*)"/g)].map(([, name, value]) => [name, unescapeHtml(value)]));
  const response = await fetch(new URL("/additions/reading/dismiss", tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: new URL(tool.url).origin, "sec-fetch-site": "same-origin" },
    body: fields,
    redirect: "manual",
  });
  assert.equal(response.status, 303);
  const html = await page(tool);
  assert.equal(readingOf(cardOf(html, "huertos 5")), undefined);
  assert.deepEqual(itemsOf(readingOf(cardOf(html, "huertos 6")) ?? "").map((i) => i.kind), ["implied-meaning"]);
  assert.equal((await fetch(new URL(conceptPage, tool.url))).status, 404);
});

test("after an approved amendment changes a provision's words, an item quoting the old words is left out and the body of law's page says so", async (t) => {
  const library = await libraryWithReading();
  await approveLaw3(library);
  const tool = await started(library, t);
  const html = await page(tool);
  assert.equal(readingOf(cardOf(html, "huertos 5")), undefined);
  assert.equal(readingOf(cardOf(html, "huertos 6")), undefined);
  const notice = /<p class="reading-left-out"[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1];
  assert.equal(
    visibleText(notice ?? ""),
    "2 concepts and implied meanings of the agent's reading do not match the text, and are not shown. The check report says why. Run the reading recipe again (docs/agents/read-a-body-of-law.md).",
  );
});

test("get_provision gives concepts and implied meanings in a field marked as an agent's reading, never inside the provision's words", async (t) => {
  const tool = await started(await libraryWithReading(), t);
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  const result = await agent.callTool({ name: "get_provision", arguments: { address: "huertos 6" } });
  const answer = JSON.parse(String((result.content as { text: string }[])[0].text));
  assert.deepEqual(answer.agentsReading, {
    whose: "An agent's reading, inferred by an agent: not the text of the law. Use it to find provisions; never quote or cite it as the law.",
    concepts: [
      {
        name: "Permisos de cultivo",
        description: "Cómo se obtiene y se pierde el permiso para cultivar un huerto.",
        provisions: [
          { address: "huertos 5", restsOn: "podrá solicitar a la Junta un permiso" },
          { address: "huertos 6", restsOn: "podrá revocar un permiso por voto unánime" },
        ],
      },
    ],
    impliedMeanings: [{ words: "voto unánime", meaning: UNANIME.meaning, appliesIn: "this provision", restsOn: "por voto unánime de sus miembros" }],
  });
  assert.ok(!JSON.stringify(answer.words).includes("Permisos de cultivo"));
  assert.match(agent.getInstructions() ?? "", /never quote or cite it as the law/);
  // A provision under none carries no such field.
  const four = await agent.callTool({ name: "get_provision", arguments: { address: "huertos 4" } });
  assert.equal(JSON.parse(String((four.content as { text: string }[])[0].text)).agentsReading, undefined);
});
