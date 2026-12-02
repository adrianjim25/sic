// Test place two: dismissing a governed term (issue #169), on the running tool
// with the invented fixture bodies of law and, in a copy, the Rules. The
// fixture's huertos reading is given the governed term "Junta", governed by
// Artículo 4 ("Creación de la Junta") and printed in Artículos 3, 4, 5 and 6;
// Artículo 2 does not print it. On the Rules, "sentencia sumaria" holds the
// defined term "sentencia". Expected values are written by hand.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { signedCopyOfRepositoryLibrary } from "../fixtures/passphrase.ts";
import { cardOf, unescapeHtml } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const JUNTA = { term: "Junta", forms: ["Junta"], governedBy: ["4"] };

/** Writes huertos's reading with the governed term given, the rest as the fixture has it. */
async function writeGoverned(library: string, governed: object): Promise<void> {
  const file = join(library, "bodies", "huertos", "reading.json");
  const reading = JSON.parse(await readFile(file, "utf8"));
  await writeFile(file, JSON.stringify({ ...reading, governedTerms: [governed] }));
}

async function started(library: string, t: TestContext): Promise<RunningTool> {
  const tool = await startTool(library);
  t.after(() => tool.stop());
  return tool;
}

const page = async (tool: RunningTool) => (await fetch(tool.url)).text();

/** The dismiss form in a card's side panel for the governed term named, as its fields. */
function dismissFormOf(card: string, term: string): URLSearchParams {
  const governed = new RegExp(`<details\\b[^>]*class="governed"[^>]*data-term="${term}"[^>]*>([\\s\\S]*?)<\\/details>`).exec(card)?.[1] ?? "";
  const form = /<form\b[^>]*class="dismiss-reading"[^>]*action="\/additions\/reading\/dismiss"[\s\S]*?<\/form>/.exec(governed)?.[0];
  assert.ok(form, `the panel's governed term "${term}" has a dismiss button`);
  return new URLSearchParams([...form.matchAll(/<input\b[^>]*name="([^"]*)"[^>]*value="([^"]*)"/g)].map(([, name, value]) => [name, unescapeHtml(value)]));
}

function post(tool: RunningTool, fields: URLSearchParams): Promise<Response> {
  return fetch(new URL("/additions/reading/dismiss", tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: new URL(tool.url).origin, "sec-fetch-site": "same-origin" },
    body: fields,
    redirect: "manual",
  });
}

async function agentOf(tool: RunningTool, t: TestContext) {
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  return async (name: string, args: Record<string, string>) => {
    const result = await agent.callTool({ name, arguments: args });
    return JSON.parse(String((result.content as { text: string }[])[0].text));
  };
}

test("a dismissed governed term is coloured nowhere, drops out of Mentioned by name in and the terms page, and agents no longer get it", async (t) => {
  const library = await copyOfFixture();
  await writeGoverned(library, JUNTA);
  const tool = await started(library, t);
  const before = await page(tool);
  assert.match(before, /class="governed-term"/);
  assert.match(cardOf(before, "huertos 4"), /<div class="mentioned-in"/);

  assert.equal((await post(tool, dismissFormOf(cardOf(before, "huertos 5"), "Junta"))).status, 303);

  const after = await page(tool);
  assert.doesNotMatch(after, /class="governed-term"/, "no provision colours it");
  assert.doesNotMatch(after, /<details\b[^>]*class="governed"/, "no side panel opens for it");
  assert.doesNotMatch(cardOf(after, "huertos 4"), /<div class="mentioned-in"/);
  const terms = await (await fetch(new URL("/terms?in=huertos", tool.url))).text();
  assert.doesNotMatch(/<ul class="terms governed-terms">([\s\S]*?)<\/ul>/.exec(terms)?.[1] ?? "", /data-term="Junta"/);

  const additions = JSON.parse(await readFile(join(library, "additions", "huertos.json"), "utf8"));
  assert.deepEqual(additions.dismissed.map((d: { what: string }) => d.what), ['the governed term "Junta", shown on huertos 5']);

  const call = await agentOf(tool, t);
  for (const address of ["huertos 4", "huertos 5"]) {
    const answer = await call("get_provision", { address });
    assert.equal(answer.agentsReading?.governedTerms, undefined, address);
    assert.equal(answer.agentsReading?.mentionedIn, undefined, address);
  }
  assert.deepEqual((await call("list_terms", { body_of_law: "huertos" })).agentsReading.governedTerms, []);
});

test("a governed term written again stays dismissed; changed forms or governing provisions show it again", async (t) => {
  const library = await copyOfFixture();
  await writeGoverned(library, JUNTA);
  const tool = await started(library, t);
  assert.equal((await post(tool, dismissFormOf(cardOf(await page(tool), "huertos 5"), "Junta"))).status, 303);
  await tool.stop();

  const shown = async (governed: object) => {
    await writeGoverned(library, governed);
    const again = await startTool(library);
    try {
      return /class="governed-term"/.test(await page(again));
    } finally {
      await again.stop();
    }
  };
  assert.equal(await shown(JUNTA), false, "the same term written again");
  assert.equal(await shown({ ...JUNTA, forms: ["Junta", "Juntas"] }), true, "its forms changed");
  assert.equal(await shown({ ...JUNTA, governedBy: ["4", "3"] }), true, "its governing provisions changed");
});

test("a dismissal naming a governed term that is not on the provision it came from is refused, and nothing is written", async (t) => {
  const library = await copyOfFixture();
  await writeGoverned(library, JUNTA);
  const tool = await started(library, t);
  const html = await page(tool);
  const fields = dismissFormOf(cardOf(html, "huertos 5"), "Junta");
  // Artículo 2 neither uses nor governs "Junta": take its identity from its own card's forms.
  const identity = /<input\b[^>]*name="identity"[^>]*value="([^"]*)"/.exec(cardOf(html, "huertos 2"))?.[1];
  assert.ok(identity);
  fields.set("identity", unescapeHtml(identity));
  const response = await post(tool, fields);
  assert.equal(response.status, 404);
  assert.match(await response.text(), /Nothing was changed/);
  const additions = await readFile(join(library, "additions", "huertos.json"), "utf8").catch(() => "{}");
  assert.equal(JSON.parse(additions).dismissed, undefined);
  assert.match(await page(tool), /class="governed-term"/);
});

test("on the Rules, once sentencia sumaria is dismissed, sentencia inside it is coloured and explained as the defined term", async (t) => {
  const tool = await started(await signedCopyOfRepositoryLibrary(), t);
  const card = cardOf(await page(tool), "rpc 39.1");
  assert.equal((await post(tool, dismissFormOf(card, "sentencia sumaria"))).status, 303);
  const after = cardOf(await page(tool), "rpc 39.1");
  assert.doesNotMatch(after, /data-term="sentencia sumaria"/);
  assert.match(after, /<span\b[^>]*class="defined-term"[^>]*>sentencia<\/span>\s+sumaria/);
  assert.match(after, /<details\b[^>]*class="definition"[^>]*data-term="sentencia"/);
});
