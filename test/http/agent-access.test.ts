// Test place two: agent access (issue #18), through the running tool over
// HTTP, as Claude Code reaches it: the official MCP SDK's client, connected to
// the same local process that serves the Reader. Expected values are written
// by hand from the fixture and the register the tests sign.

import { test } from "node:test";
import assert from "node:assert/strict";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { signRegisterWithTestPassphrase } from "../fixtures/passphrase.ts";
import { LAW_3_PDF, LAW_3_WORDING, addLaw3Record, approveLaw3, enterLaw3Of2026 as enterLaw3WithAddition } from "../fixtures/amendments.ts";
import { startTool, type RunningTool } from "./tool.ts";

/** An agent connected to a running tool, as Claude Code connects to it. */
async function connect(tool: RunningTool, t: { after(fn: () => Promise<void>): void }): Promise<Client> {
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => client.close());
  return client;
}

const tool = await startTool(await copyOfFixture());
test.after(() => tool.stop());

test("an agent connects to the running tool and lists its tools", async (t) => {
  const agent = await connect(tool, t);
  const { tools } = await agent.listTools();
  assert.deepEqual(tools.map((tool) => tool.name).sort(), ["check_quote", "get_provision", "leave_suggestion", "list_bodies_of_law", "list_chapters", "list_provisions", "list_terms", "search"]);
});

/** The text of a tool's answer. */
async function call(agent: Client, name: string, args: Record<string, string> = {}): Promise<string> {
  const result = await agent.callTool({ name, arguments: args });
  const content = Array.isArray(result.content) ? result.content : [];
  assert.equal(content.length, 1, "one text answer");
  assert.equal(content[0].type, "text");
  return String(content[0].text);
}

// The shapes of the answers, as the tests read them.
interface Paragraph {
  inciso?: string;
  depth: number;
  words: string;
}
interface Withheld {
  reason: string;
  law: string;
  link: string;
}
interface TextStatusAnswer {
  mark: string;
  source: string;
  publisherSaysHowCurrent: string;
  amendmentsCheckedThrough: string | null;
  laterLaws: { law: string; statement: string }[];
  pendingBills: string[];
  register: string;
  statement: string;
}
interface Fetched {
  address: string;
  kind: string;
  inciso?: string;
  heading: string;
  title: string | null;
  readerLink: string;
  words: Paragraph[] | null;
  wordingWithheld?: Withheld;
  textStatus: TextStatusAnswer;
}
interface ProvisionAnswer extends Fetched {
  refersTo: (Fetched & { namingWords: string })[];
  referredToBy: { address: string; namingWords: string[] | null; readerLink: string }[];
  members?: { address: string }[];
  register: string;
}
interface SearchAnswer {
  words: string;
  results: { address: string; sentence: string | null; wordingWithheld?: Withheld; textStatus?: TextStatusAnswer }[];
  registers: string[];
}
interface Listed {
  address: string;
  kind?: string;
  title: string | null;
  wordingWithheld?: Withheld;
}
interface BodiesAnswer {
  bodiesOfLaw: { shortName: string; title: string; register: string }[];
  notServed: unknown[];
}
interface ChaptersAnswer {
  chapters: { chapter?: string; depth: number; name: string; provisions: string[] }[];
}

/** A tool's answer read as the JSON it is, in the shape the test expects. */
async function callJson<T>(agent: Client, name: string, args: Record<string, string> = {}): Promise<T> {
  return JSON.parse(await call(agent, name, args));
}

const REGISTER_3 = /^Ley de Huertos Comunitarios de Villa Inventada: amendment register no\. 3, signed on \d{4}-\d{2}-\d{2}; latest law Ley 12-2024\.$/;

test("fetching a provision returns its exact words, text status, references with their words, what refers to it, the register and its Reader link", async (t) => {
  const agent = await connect(tool, t);
  const answer = await callJson<ProvisionAnswer>(agent, "get_provision", { address: "huertos 4-A" });

  assert.equal(answer.address, "huertos 4-A");
  assert.equal(answer.heading, "Artículo 4-A");
  assert.equal(answer.title, "Quórum.");
  assert.deepEqual(answer.words, [
    { depth: 0, words: "Tres miembros constituirán quórum. Las decisiones se tomarán por mayoría de los presentes, salvo lo dispuesto en el Artículo 6 de esta Ley." },
  ]);
  assert.equal(answer.readerLink, `${tool.url}provision?identity=huertos%204-A%20from%20compilacion-2025&address=huertos%204-A`);
  const opened = await fetch(answer.readerLink, { redirect: "manual" });
  assert.equal(opened.status, 303);
  assert.equal(opened.headers.get("location"), "/#huertos-4-A", "the link opens the Reader at its card");

  // The fixture's watch flags 4-A with two bills awaiting signature.
  assert.equal(answer.textStatus.mark, "attention");
  assert.equal(answer.textStatus.amendmentsCheckedThrough, "2026-11-20");
  assert.deepEqual(answer.textStatus.pendingBills, ["P. de la C. 101, sent to the Governor on 2026-11-10", "P. del S. 202, sent to the Governor on a date not recorded"]);
  assert.doesNotMatch(JSON.stringify(answer), /TEXTO DEL PROYECTO/, "a bill's wording is never given");
  assert.equal(answer.textStatus.source, "Compilación de la Ley de Huertos Comunitarios, 2025");
  assert.equal(answer.textStatus.publisherSaysHowCurrent, "Actualizada hasta el 1 de enero de 2025");
  assert.deepEqual(
    answer.textStatus.laterLaws.map((law) => [law.law, law.statement]),
    [["Ley 12-2024", "the base text includes it."]],
  );
  assert.match(answer.textStatus.statement, /^Text status: Compilación de la Ley de Huertos Comunitarios, 2025/);

  assert.equal(answer.refersTo.length, 1);
  const six = answer.refersTo[0];
  assert.equal(six.namingWords, "Artículo 6 de esta Ley");
  assert.equal(six.address, "huertos 6");
  assert.deepEqual(six.words, [
    { depth: 0, words: "La Junta podrá revocar un permiso por voto unánime de sus miembros cuando el huerto quede abandonado por más de seis meses." },
  ]);
  assert.equal(six.textStatus.mark, "clear");
  assert.equal(six.readerLink, `${tool.url}provision?identity=huertos%206%20from%20compilacion-2025&address=huertos%206`);

  assert.deepEqual(answer.referredToBy, []);
  assert.match(answer.register, REGISTER_3);

  const referred = await callJson<ProvisionAnswer>(agent, "get_provision", { address: "huertos 6" });
  assert.deepEqual(
    referred.referredToBy.map((r) => [r.address, r.namingWords, r.readerLink]),
    [["huertos 4-A", ["Artículo 6 de esta Ley"], answer.readerLink]],
  );
});

test("an unknown address returns nothing, stated plainly, and no nearest guess", async (t) => {
  const agent = await connect(tool, t);
  for (const address of ["huertos 99", "huertos 4-a", "huertos 4-A(z)", "rpc 52.2", "4-A", ""]) {
    const answer = await call(agent, "get_provision", { address });
    const [statement, ...registers] = answer.split("\n\n");
    assert.equal(statement, `No provision or rule group has the address “${address}” in the Library. Nothing is returned, and no nearest provision is offered.`);
    assert.match(registers[0], REGISTER_3, "even an empty answer names the register");
    assert.doesNotMatch(answer, /Quórum|Tres miembros/, `no near guess for “${address}”`);
  }
});

const LAW_LINK = "https://leyes.villa-inventada.example/ley-3-2026";

/** Enters a law in the copy's register that the base text does not include, replacing Artículo 6 and adding 5-A, and signs it again. */
async function enterLaw3Of2026(library: string): Promise<void> {
  const file = join(library, "registers", "huertos.json");
  const register = JSON.parse(await readFile(file, "utf8"));
  register.laws.push({
    law: "Ley 3-2026",
    link: LAW_LINK,
    includedInBaseText: { es: false },
    touches: [
      { operation: "replace", identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" },
      { operation: "add", identity: "huertos 5-A from ley-3-2026", addressAtTheTime: "huertos 5-A", after: "huertos 5 from compilacion-2025" },
    ],
  });
  await writeFile(file, JSON.stringify(register, null, 2));
  await signRegisterWithTestPassphrase(library, "huertos");
}

test("a provision whose own amendment is not approved gives nothing read from its superseded words: no references, no inciso", async (t) => {
  const amended = await copyOfFixture();
  const riegoFile = join(amended, "registers", "riego.json");
  const riego = JSON.parse(await readFile(riegoFile, "utf8"));
  riego.laws.push({
    law: "Ley 4-2026",
    link: "https://leyes.villa-inventada.example/ley-4-2026",
    includedInBaseText: { es: false },
    touches: [{ operation: "replace", identity: "riego 3 from reglamento-2025", addressAtTheTime: "riego 3" }],
  });
  await writeFile(riegoFile, JSON.stringify(riego, null, 2));
  await signRegisterWithTestPassphrase(amended, "riego");
  const other = await startTool(amended);
  t.after(() => other.stop());
  const agent = await connect(other, t);

  // Norma 3's superseded words refer to Normas 2.1 a 2.12 and mark incisos (a) to (c).
  const three = await callJson<ProvisionAnswer>(agent, "get_provision", { address: "riego 3" });
  assert.equal(three.words, null);
  assert.deepEqual(three.refersTo, [], "its references were read from words that are not current");
  assert.doesNotMatch(JSON.stringify(three), /primer turno|cinco|días de lluvia/i);
  for (const address of ["riego 3(b)", "riego 3(z)"]) {
    const inciso = await callJson<ProvisionAnswer>(agent, "get_provision", { address });
    assert.equal(inciso.address, "riego 3", address);
    assert.equal(inciso.inciso, undefined, `${address}: whether the inciso exists is not decided by superseded words`);
    assert.equal(inciso.words, null, address);
  }
});

test("a provision whose amendment is not approved returns no wording, and says why, with the law's link", async (t) => {
  const amended = await copyOfFixture();
  await enterLaw3Of2026(amended);
  const other = await startTool(amended);
  t.after(() => other.stop());
  const agent = await connect(other, t);
  const SIX_WORDS = /revocar un permiso|Revocación/;

  const six = await callJson<ProvisionAnswer>(agent, "get_provision", { address: "huertos 6" });
  assert.equal(six.words, null);
  assert.equal(six.title, null);
  assert.deepEqual(six.wordingWithheld, {
    reason:
      "Ley 3-2026 amends this provision, and its wording is not approved here. The words of the Compilación de la Ley de Huertos Comunitarios, 2025 are not current, so none are given.",
    law: "Ley 3-2026",
    link: LAW_LINK,
  });
  assert.equal(six.textStatus.mark, "superseded");
  assert.equal(six.readerLink, `${other.url}provision?identity=huertos%206%20from%20compilacion-2025&address=huertos%206`);
  assert.doesNotMatch(JSON.stringify(six), SIX_WORDS);
  assert.match(six.register, /amendment register no\. 4, signed on \d{4}-\d{2}-\d{2}; latest law Ley 3-2026\.$/);

  // A provision that refers to it gets its own words, and none of the superseded ones.
  const four = await callJson<ProvisionAnswer>(agent, "get_provision", { address: "huertos 4-A" });
  assert.match(four.words?.[0].words ?? "", /^Tres miembros constituirán quórum\./);
  assert.equal(four.refersTo[0].words, null);
  assert.equal(four.refersTo[0].wordingWithheld?.link, LAW_LINK);
  assert.doesNotMatch(JSON.stringify(four), SIX_WORDS);

  // A search for its words finds where they are, and gives none of them.
  const found = await callJson<SearchAnswer>(agent, "search", { words: "revocar" });
  assert.deepEqual(
    found.results.map((r) => [r.address, r.sentence, r.wordingWithheld?.link]),
    [["huertos 6", null, LAW_LINK]],
  );
  assert.doesNotMatch(JSON.stringify(found), SIX_WORDS);

  // A provision the law adds has no wording either.
  const added = await callJson<ProvisionAnswer>(agent, "get_provision", { address: "huertos 5-A" });
  assert.equal(added.words, null);
  assert.equal(added.wordingWithheld?.reason, "Ley 3-2026 adds this provision, and its wording is not approved here. It has no wording until its wording is approved.");
  assert.equal(added.wordingWithheld?.link, LAW_LINK);
  const listed = await callJson<{ provisions: Listed[] }>(agent, "list_provisions", { body_of_law: "huertos", chapter: "Título II" });
  assert.deepEqual(
    listed.provisions.map((p) => [p.address, p.title, p.wordingWithheld?.link]),
    [
      ["huertos 4", "Creación de la Junta.", undefined],
      ["huertos 4-A", "Quórum.", undefined],
      ["huertos 5", "Solicitud de permiso.", undefined],
      ["huertos 5-A", null, LAW_LINK],
      ["huertos 6", null, LAW_LINK],
    ],
  );
});

test("a search returns each sentence the words are in, with its Reader link, and words not found return nothing, stated plainly", async (t) => {
  const agent = await connect(tool, t);
  const found = await callJson<SearchAnswer>(agent, "search", { words: "  QUORUM " });
  assert.equal(found.words, "QUORUM");
  assert.deepEqual(found.results.map(({ textStatus, ...rest }) => rest), [
    {
      address: "huertos 4-A",
      heading: "Artículo 4-A",
      title: "Quórum.",
      readerLink: `${tool.url}provision?identity=huertos%204-A%20from%20compilacion-2025&address=huertos%204-A`,
      sentence: "Quórum.",
    },
    {
      address: "huertos 4-A",
      heading: "Artículo 4-A",
      title: "Quórum.",
      readerLink: `${tool.url}provision?identity=huertos%204-A%20from%20compilacion-2025&address=huertos%204-A`,
      sentence: "Tres miembros constituirán quórum.",
    },
  ]);
  assert.deepEqual(found.results.map((r) => r.textStatus?.mark), ["attention", "attention"], "each result carries its text status");
  assert.equal(found.registers.length, 2, "every served body of law's register");
  assert.match(found.registers[0], REGISTER_3);

  const nothing = await call(agent, "search", { words: "huertas" });
  assert.equal(nothing.split("\n\n")[0], "Nothing was found for “huertas”. No nearest words are offered.");
  const empty = await call(agent, "search", { words: "   " });
  assert.equal(empty.split("\n\n")[0], "Nothing was found: no words were searched for.");
});

test("an agent lists the bodies of law, their chapters and their provisions, each provision with its Reader link", async (t) => {
  const agent = await connect(tool, t);
  const bodies = await callJson<BodiesAnswer>(agent, "list_bodies_of_law");
  assert.deepEqual(
    bodies.bodiesOfLaw.map((b) => [b.shortName, b.title]),
    [
      ["huertos", "Ley de Huertos Comunitarios de Villa Inventada"],
      ["riego", "Reglamento de Riego de los Huertos de Villa Inventada"],
    ],
  );
  assert.match(bodies.bodiesOfLaw[0].register, REGISTER_3);
  assert.deepEqual(bodies.notServed, []);

  const chapters = await callJson<ChaptersAnswer>(agent, "list_chapters", { body_of_law: "huertos" });
  assert.deepEqual(
    chapters.chapters.map((c) => [c.chapter, c.depth, c.name, c.provisions]),
    [
      ["Título I", 0, "DISPOSICIONES GENERALES", []],
      [undefined, 1, "Nombre y propósito", ["huertos 1", "huertos 2"]],
      [undefined, 1, "Definiciones", ["huertos 3"]],
      ["Título II", 0, "ADMINISTRACIÓN DE LOS HUERTOS", []],
      [undefined, 1, "La Junta", ["huertos 4", "huertos 4-A"]],
      [undefined, 1, "Permisos", ["huertos 5", "huertos 6"]],
    ],
  );

  const provisions = await callJson<{ provisions: Listed[] }>(agent, "list_provisions", { body_of_law: "huertos", chapter: "Título I" });
  assert.deepEqual(provisions.provisions, [
    { address: "huertos 1", kind: "provision", heading: "Artículo 1", title: "Título breve.", status: "clear", readerLink: `${tool.url}provision?identity=huertos%201%20from%20compilacion-2025&address=huertos%201` },
    { address: "huertos 2", kind: "provision", heading: "Artículo 2", title: "Propósito.", status: "clear", readerLink: `${tool.url}provision?identity=huertos%202%20from%20compilacion-2025&address=huertos%202` },
    { address: "huertos 3", kind: "provision", heading: "Artículo 3", title: "Definiciones.", status: "clear", readerLink: `${tool.url}provision?identity=huertos%203%20from%20compilacion-2025&address=huertos%203` },
  ]);
  const all = await callJson<{ provisions: Listed[] }>(agent, "list_provisions", { body_of_law: "riego" });
  assert.deepEqual(
    all.provisions.slice(0, 3).map((p) => [p.address, p.kind]),
    [
      ["riego 1", "provision"],
      ["riego 2", "rule group"],
      ["riego 2.1", "provision"],
    ],
  );

  const noBody = await call(agent, "list_provisions", { body_of_law: "rpc" });
  assert.equal(noBody.split("\n\n")[0], "The Library holds no body of law with the short name “rpc”. Nothing is returned. It holds: huertos, riego.");
  const noChapter = await call(agent, "list_provisions", { body_of_law: "huertos", chapter: "Título IX" });
  assert.equal(noChapter.split("\n\n")[0], "Ley de Huertos Comunitarios de Villa Inventada has no chapter named “Título IX”. Nothing is returned. list_chapters names its chapters.");
});

test("the instructions given to agents carry the rules for quoting, text status and dates", async (t) => {
  const agent = await connect(tool, t);
  const instructions = agent.getInstructions() ?? "";
  assert.match(instructions, /Quote a provision's words exactly as this tool returns them, character for character\./);
  // Issue #20: the quote link check_quote returns, not the Reader link, goes with every quotation.
  assert.match(instructions, /give the quote link it returns with the quotation/);
  assert.match(instructions, /State the text status of every provision you quote/);
  assert.match(instructions, /Compute no date, deadline or term without the trigger facts\. Ask the lawyer for them\./);
  assert.match(instructions, /Verbatim, or nothing\./);
});

test("no tool but leave_suggestion lets an agent write anything", async (t) => {
  const agent = await connect(tool, t);
  const { tools } = await agent.listTools();
  for (const { name, annotations } of tools) {
    // Leaving a suggestion is the one write (issue #69); test/http/suggestions.test.ts tests it.
    assert.equal(annotations?.readOnlyHint, name !== "leave_suggestion", `${name} says whether it only reads`);
    assert.equal(annotations?.destructiveHint, false, name);
  }
  // Nothing an agent calls changes what is served.
  await call(agent, "get_provision", { address: "huertos 4-A" });
  const before = await (await fetch(tool.url)).text();
  await call(agent, "search", { words: "huerto" });
  await call(agent, "list_provisions", { body_of_law: "huertos" });
  assert.equal(await (await fetch(tool.url)).text(), before);
});

test("agent access answers programs on this machine, and refuses a web page's request", async () => {
  const mcp = new URL("/mcp", tool.url);
  const initialize = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "page", version: "1" } } });
  const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };

  const fromPage = await fetch(mcp, { method: "POST", headers: { ...headers, origin: "https://evil.example" }, body: initialize });
  assert.equal(fromPage.status, 403);
  const fromAgent = await fetch(mcp, { method: "POST", headers, body: initialize });
  assert.equal(fromAgent.status, 200);
  assert.equal((await fetch(mcp)).status, 405, "no stream is opened by GET");
});

test("an inciso's address fetches its provision, naming the inciso, and a rule group lists its members", async (t) => {
  const agent = await connect(tool, t);
  const inciso = await callJson<ProvisionAnswer>(agent, "get_provision", { address: "riego 3(b)" });
  assert.equal(inciso.address, "riego 3");
  assert.equal(inciso.inciso, "(b)");
  assert.ok(inciso.words?.some((p) => p.inciso === "(b)"));

  const group = await callJson<ProvisionAnswer>(agent, "get_provision", { address: "riego 2" });
  assert.equal(group.kind, "rule group");
  assert.deepEqual(
    (group.members ?? []).map((m) => m.address),
    ["riego 2.1", "riego 2.2", "riego 2.3", "riego 2.4", "riego 2.5", "riego 2.6", "riego 2.7", "riego 2.8", "riego 2.9", "riego 2.10", "riego 2.11", "riego 2.12"],
  );
});

test("a malformed request to agent access gets an error answer, and the tool keeps serving", async (t) => {
  const mcp = new URL("/mcp", tool.url);
  const headers = { "content-type": "application/json", accept: "application/json, text/event-stream" };
  for (const body of ["{not json", "[]", JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "get_provision", arguments: { address: 7 } } })]) {
    const answer = await fetch(mcp, { method: "POST", headers, body });
    assert.ok(answer.status >= 200 && answer.status < 500, `${body} → ${answer.status}`);
    await answer.text();
  }
  assert.equal((await fetch(tool.url)).status, 200, "the Reader still answers");
  const agent = await connect(tool, t);
  const after = await callJson<ProvisionAnswer>(agent, "get_provision", { address: "huertos 1" });
  assert.equal(after.title, "Título breve.");
});

test("an address over 200 characters is refused at once, on every tool that takes one", async (t) => {
  const agent = await connect(tool, t);
  const long = `huertos 1${"(a)".repeat(20_000)}x`;
  const started = Date.now();
  for (const [name, args] of [
    ["get_provision", { address: long }],
    ["check_quote", { address: long, words: "Título" }],
    ["leave_suggestion", { kind: "also-read", address: long, to: "huertos 2", agent: "Test", reason: "r" }],
    ["leave_suggestion", { kind: "also-read", address: "huertos 1", to: long, agent: "Test", reason: "r" }],
  ] as const) {
    const result = await agent.callTool({ name, arguments: args });
    assert.equal(result.isError, true, name);
  }
  assert.ok(Date.now() - started < 2000, `answered in ${Date.now() - started} ms`);
});

test("each search result carries its text status, so words under a number a law renumbers say so", async (t) => {
  const renumbered = await copyOfFixture();
  const file = join(renumbered, "registers", "huertos.json");
  const register = JSON.parse(await readFile(file, "utf8"));
  register.laws.push({
    law: "Ley 5-2026",
    link: "https://leyes.villa-inventada.example/ley-5-2026",
    includedInBaseText: { es: false },
    touches: [{ operation: "renumber", identity: "huertos 5 from compilacion-2025", addressAtTheTime: "huertos 5", becomes: "huertos 5-B" }],
  });
  await writeFile(file, JSON.stringify(register, null, 2));
  await signRegisterWithTestPassphrase(renumbered, "huertos");
  const other = await startTool(renumbered);
  t.after(() => other.stop());
  const agent = await connect(other, t);

  const found = await callJson<SearchAnswer>(agent, "search", { words: "solicitar" });
  assert.equal(found.results.length, 1);
  const [hit] = found.results;
  assert.equal(hit.address, "huertos 5");
  // A renumbering leaves the words current, so they are given, with the warning that the number is not.
  assert.equal(hit.sentence, "Todo grupo de vecinos podrá solicitar a la Junta un permiso para cultivar un huerto & cuidarlo por un término de dos años.");
  assert.equal(hit.textStatus?.mark, "superseded");
  assert.deepEqual(
    hit.textStatus?.laterLaws.map((law) => [law.law, law.statement]),
    [["Ley 5-2026", "known, and its renumbering as huertos 5-B is not approved; the number shown is superseded."]],
  );
  assert.equal(hit.textStatus?.source, "Compilación de la Ley de Huertos Comunitarios, 2025");
  // P. del S. 202 also flags Artículo 5 in the fixture's watch.
  assert.deepEqual(hit.textStatus?.pendingBills, ["P. del S. 202, sent to the Governor on a date not recorded"]);
  assert.match(hit.textStatus?.register ?? "", /amendment register no\. 4, signed on \d{4}-\d{2}-\d{2}; latest law Ley 5-2026\.$/);
});

test("a provision whose amendment the lawyer approved returns the law's wording, and its text status says it was applied by hand (issue #12)", async (t) => {
  const approved = await copyOfFixture();
  await approveLaw3(approved);
  const other = await startTool(approved);
  t.after(() => other.stop());
  const agent = await connect(other, t);

  const six = await callJson<ProvisionAnswer & { textStatus: { handApplied: unknown } }>(agent, "get_provision", { address: "huertos 6" });
  assert.deepEqual(six.words, [{ depth: 0, words: LAW_3_WORDING }]);
  assert.equal(six.wordingWithheld, undefined);
  assert.equal(six.textStatus.mark, "hand-applied");
  assert.equal(six.textStatus.source, "Ley 3-2026, applied by hand");
  const handApplied = six.textStatus.handApplied as Record<string, string>;
  assert.equal(handApplied.law, "Ley 3-2026");
  assert.equal(handApplied.pdf, LAW_3_PDF);
  assert.equal(handApplied.transcribedBy, "typed");
  assert.match(handApplied.approvedOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(six.textStatus.statement, /^Text status: hand-applied wording of Ley 3-2026/);
});

test("a draft's wording never reaches an agent (issue #12)", async (t) => {
  const drafted = await copyOfFixture();
  await enterLaw3WithAddition(drafted);
  await addLaw3Record(drafted);
  const other = await startTool(drafted);
  t.after(() => other.stop());
  const agent = await connect(other, t);

  const six = await callJson<ProvisionAnswer>(agent, "get_provision", { address: "huertos 6" });
  assert.equal(six.words, null);
  assert.equal(six.textStatus.mark, "superseded");
  assert.doesNotMatch(JSON.stringify(six), /tres meses/);
  assert.doesNotMatch(await call(agent, "search", { words: "tres meses" }), /tres meses el huerto|mayoría de sus miembros/);
});

test("when a later law is not approved, the reason names the hand-applied words it supersedes (issue #12)", async (t) => {
  const library = await copyOfFixture();
  await approveLaw3(library);
  const register = JSON.parse(await readFile(join(library, "registers", "huertos.json"), "utf8"));
  register.laws.push({
    law: "Ley 4-2026",
    link: "https://leyes.villa-inventada.example/ley-4-2026",
    includedInBaseText: { es: false },
    touches: [{ operation: "replace", identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" }],
  });
  await writeFile(join(library, "registers", "huertos.json"), JSON.stringify(register, null, 2));
  await signRegisterWithTestPassphrase(library, "huertos");
  const other = await startTool(library);
  t.after(() => other.stop());
  const agent = await connect(other, t);

  const six = await callJson<ProvisionAnswer>(agent, "get_provision", { address: "huertos 6" });
  assert.equal(six.words, null);
  assert.equal(
    six.wordingWithheld?.reason,
    "Ley 4-2026 amends this provision, and its wording is not approved here. The words of Ley 3-2026, applied by hand, are not current, so none are given.",
  );
});
