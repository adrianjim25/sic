// Test place two: the terms page and list_terms (issue #162), on the running
// tool with the invented fixture bodies of law. The Ley de Huertos
// Comunitarios' reading keeps "huerto" (defined in Artículo 3), adds a term
// the build leaves out ("cosecha", which Artículo 3 never uses), a governed
// term ("Junta", governed by Artículo 4, "Creación de la Junta") and a
// concept. The Reglamento de Riego has no reading. Expected values are
// written by hand from the fixture's text: "huerto" is printed in Artículos 3,
// 5 and 6; "Junta" in Artículos 3, 4, 5 and 6.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { signRegisterWithTestPassphrase } from "../fixtures/passphrase.ts";
import { unescapeHtml, visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const PERMISOS = {
  name: "Permisos de cultivo",
  description: "Cómo se obtiene y se pierde el permiso para cultivar un huerto.",
  provisions: [{ provision: "5", quote: "podrá solicitar a la Junta un permiso" }],
};

/** A copy of the fixture whose huertos reading is changed as given, and riego's taken away. */
async function libraryWith(change: (reading: Record<string, unknown>) => Record<string, unknown>): Promise<string> {
  const library = await copyOfFixture();
  const file = join(library, "bodies", "huertos", "reading.json");
  await writeFile(file, JSON.stringify(change(JSON.parse(await readFile(file, "utf8")))));
  await rm(join(library, "bodies", "riego", "reading.json"));
  return library;
}

async function started(library: string, t: TestContext): Promise<RunningTool> {
  const tool = await startTool(library);
  t.after(() => tool.stop());
  return tool;
}

async function termsPage(tool: RunningTool, shortName: string): Promise<string> {
  const response = await fetch(new URL(`/terms?in=${shortName}`, tool.url));
  assert.equal(response.status, 200);
  return response.text();
}

/** Each listed term of one kind, with its visible text and the links in it. */
function termsOf(html: string, kind: "defined" | "governed"): { term: string; text: string; links: string[] }[] {
  const list = new RegExp(`<ul class="terms ${kind}-terms">([\\s\\S]*?)<\\/ul>`).exec(html)?.[1] ?? "";
  return [...list.matchAll(/<li\b[^>]*data-term="([^"]*)"[^>]*>([\s\S]*?)<\/li>/g)].map(([, term, inner]) => ({
    term: unescapeHtml(term),
    text: visibleText(inner),
    links: [...inner.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/g)].map(([, words]) => visibleText(words)),
  }));
}

const withTerms = (reading: Record<string, unknown>) => ({
  ...reading,
  definedTerms: [...(reading.definedTerms as object[]), { term: "cosecha", forms: ["cosecha"], definedIn: "3", appliesIn: "body of law" }],
  governedTerms: [{ term: "Junta", forms: ["Junta"], governedBy: ["4"] }],
  concepts: [PERMISOS],
});

test("the terms page lists the defined and governed terms the build kept, each with its provision and the provisions that use it", async (t) => {
  const tool = await started(await libraryWith(withTerms), t);
  const html = await termsPage(tool, "huertos");

  const defined = termsOf(html, "defined");
  assert.deepEqual(defined.map((d) => d.term), ["huerto"], "cosecha is left out by the build, so it is not listed");
  assert.match(defined[0].text, /defined in Artículo 3 ?, for the whole body of law/);
  assert.match(defined[0].text, /“huerto” significa un terreno público/);
  assert.deepEqual(defined[0].links, ["Artículo 3", "Artículo 3", "Artículo 5", "Artículo 6"]);

  const governed = termsOf(html, "governed");
  assert.deepEqual(governed.map((g) => g.term), ["Junta"]);
  assert.match(governed[0].text, /governed by Artículo 4 ?, as an agent reads it/);
  assert.match(governed[0].text, /Creación de la Junta/);
  assert.deepEqual(governed[0].links, ["Artículo 4", "Artículo 3", "Artículo 4", "Artículo 5", "Artículo 6"]);
  assert.match(html, /<div class="agents-reading" data-whose="agent">\s*<h2>Governed terms <span class="whose">an agent's reading, not the text<\/span><\/h2>/);

  assert.ok(!html.includes("cosecha"));
  // The concept, under the agent's reading, links to its own page.
  assert.match(html, /<a href="\/concept\?in=huertos&amp;fingerprint=[0-9a-f]+">Permisos de cultivo<\/a>/);
  // Nothing is unaccounted for: "huerto" is declared in Artículo 3.
  assert.match(visibleText(/<ul class="unaccounted">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? "x"), /^None\.$/);
});

test("the Reader's rail links to the terms page of the body of law being read", async (t) => {
  const tool = await started(await libraryWith(withTerms), t);
  const html = await (await fetch(tool.url)).text();
  const rail = /<nav class="rail"[\s\S]*?<\/nav>/.exec(html)?.[0] ?? "";
  assert.match(rail, /<a class="rail-terms button" href="\/terms\?in=huertos">Terms<\/a>/);
});

test("a body of law with no reading shows the page with a plain line saying it has none", async (t) => {
  const tool = await started(await libraryWith(withTerms), t);
  const html = await termsPage(tool, "riego");
  assert.match(visibleText(html), /Reglamento de Riego[^.]* has no agent's reading/);
  assert.deepEqual(termsOf(html, "defined"), []);
});

test("an unaccounted defining sentence is shown with a link to its provision", async (t) => {
  const tool = await started(await libraryWith((reading) => ({ ...reading, definedTerms: [] })), t);
  const html = await termsPage(tool, "huertos");
  const unaccounted = /<ul class="unaccounted">([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? "";
  assert.match(unaccounted, /<a href="\/#huertos-3">Artículo 3<\/a>/);
  assert.match(visibleText(unaccounted), /Para fines de esta Ley, “huerto” significa un terreno público/);
});

test("an unaccounted sentence from words a law superseded carries that provision's superseded notice", async (t) => {
  const library = await libraryWith((reading) => ({ ...reading, definedTerms: [] }));
  // A law replaces Artículo 3, and its change is not approved: its words are not current.
  const file = join(library, "registers", "huertos.json");
  const register = JSON.parse(await readFile(file, "utf8"));
  register.laws.push({
    law: "Ley 9-2026",
    link: "https://leyes.villa-inventada.example/ley-9-2026",
    includedInBaseText: { es: false },
    touches: [{ operation: "replace", identity: "huertos 3 from compilacion-2025", addressAtTheTime: "huertos 3" }],
  });
  await writeFile(file, JSON.stringify(register, null, 2));
  await signRegisterWithTestPassphrase(library, "huertos");
  const tool = await started(library, t);
  const unaccounted = /<ul class="unaccounted">([\s\S]*?)<\/ul>/.exec(await termsPage(tool, "huertos"))?.[1] ?? "";
  assert.match(visibleText(unaccounted), /“huerto” significa un terreno público/);
  assert.match(unaccounted, /<p class="superseded"[^>]*>Superseded\. [\s\S]*Ley 9-2026/);
});

test("a body of law the Library does not hold has no terms page", async (t) => {
  const tool = await started(await libraryWith(withTerms), t);
  assert.equal((await fetch(new URL("/terms?in=nada", tool.url))).status, 404);
});

test("list_terms gives the same terms, the governed ones and the concepts marked as an agent's reading", async (t) => {
  const tool = await started(await libraryWith(withTerms), t);
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  const result = await agent.callTool({ name: "list_terms", arguments: { body_of_law: "huertos" } });
  const content = Array.isArray(result.content) ? result.content : [];
  const answer = JSON.parse(String(content[0].text));

  assert.deepEqual(
    answer.definedTerms.map(({ term, definedIn, appliesIn, usedIn }: Record<string, unknown>) => ({ term, definedIn, appliesIn, usedIn })),
    [{ term: "huerto", definedIn: "huertos 3", appliesIn: "for the whole body of law", usedIn: ["huertos 3", "huertos 5", "huertos 6"] }],
  );
  assert.match(answer.definedTerms[0].definition[0].words, /“huerto” significa/);
  assert.match(answer.agentsReading.whose, /agent's reading.*never quote or cite it as the law/);
  assert.deepEqual(
    answer.agentsReading.governedTerms.map(({ term, governedBy, usedIn }: { term: string; governedBy: { address: string; title: string }[]; usedIn: string[] }) => ({
      term,
      governedBy: governedBy.map(({ address, title }) => ({ address, title })),
      usedIn,
    })),
    [{ term: "Junta", governedBy: [{ address: "huertos 4", title: "Creación de la Junta." }], usedIn: ["huertos 3", "huertos 4", "huertos 5", "huertos 6"] }],
  );
  assert.deepEqual(answer.agentsReading.concepts, [{ name: PERMISOS.name, description: PERMISOS.description, provisions: [{ address: "huertos 5", restsOn: PERMISOS.provisions[0].quote }] }]);

  const none = await agent.callTool({ name: "list_terms", arguments: { body_of_law: "riego" } });
  const noneAnswer = JSON.parse(String((Array.isArray(none.content) ? none.content : [])[0].text));
  assert.match(noneAnswer.statement, /has no agent's reading/);
  assert.deepEqual(noneAnswer.definedTerms, []);
});

test("list_terms gives each definition's and governing provision's text status, with a law the watch found that the register has not entered", async (t) => {
  const library = await libraryWith(withTerms);
  // Ley 10-2026 became law and touches Artículos 3 and 4; the register does not enter it yet.
  const file = join(library, "watch", "huertos.json");
  const watch = JSON.parse(await readFile(file, "utf8"));
  watch.pendingBills.push({
    bill: "P. de la C. 303",
    stage: "law",
    sentToGovernor: "2026-11-01",
    becameLaw: { law: "Ley 10-2026", on: "2026-11-15" },
    touches: [
      { identity: "huertos 3 from compilacion-2025", addressAtTheTime: "huertos 3" },
      { identity: "huertos 4 from compilacion-2025", addressAtTheTime: "huertos 4" },
    ],
  });
  await writeFile(file, JSON.stringify(watch));
  const tool = await started(library, t);
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  const call = async (name: string, args: Record<string, string>) => {
    const result = await agent.callTool({ name, arguments: args });
    return JSON.parse(String((Array.isArray(result.content) ? result.content : [])[0].text));
  };
  const terms = await call("list_terms", { body_of_law: "huertos" });
  const definition = terms.definedTerms[0].textStatus;
  const governing = terms.agentsReading.governedTerms[0].governedBy[0].textStatus;
  assert.match(JSON.stringify(definition), /Ley 10-2026/);
  assert.match(JSON.stringify(governing), /Ley 10-2026/);
  // The same status get_provision gives for each provision.
  assert.deepEqual(definition, (await call("get_provision", { address: "huertos 3" })).textStatus);
  assert.deepEqual(governing, (await call("get_provision", { address: "huertos 4" })).textStatus);
});
