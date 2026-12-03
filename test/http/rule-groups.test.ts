// Test place two: rule groups in the running tool, over HTTP (issue #19). In
// the Reader a rule group has a heading card listing its members, a typed jump
// to its number lands there, and each member's card shows the references made
// to the whole rule. Expected values are written by hand from the fixture's
// text (test/fixtures/rule-groups.ts).

import { test } from "node:test";
import assert from "node:assert/strict";

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { signRegisterWithTestPassphrase } from "../fixtures/passphrase.ts";
import { GROUP_OWN_WORDS, copyOfFixtureWithRuleGroupReferences } from "../fixtures/rule-groups.ts";
import { visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const tool = await startTool(await copyOfFixtureWithRuleGroupReferences());
// riego, the body of law with the rule group, is read on its own page (issue #58).
const page = await (await fetch(new URL("/?body=riego", tool.url))).text();
test.after(() => tool.stop());

const MEMBERS = ["2.1", "2.2", "2.3", "2.4", "2.5", "2.6", "2.7", "2.8", "2.9", "2.10", "2.11", "2.12"];

test("a rule group's card lists its members in order, each a link to its card, and shows its own words", () => {
  const card = groupCard("riego 2");
  const members = /<ul\b[^>]*class="members"[^>]*>([\s\S]*?)<\/ul>/.exec(card);
  assert.ok(members, "the card lists its members");
  const links = [...members[1].matchAll(/<a\b[^>]*href="#([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map(([, href, words]) => [href, visibleText(words)]);
  assert.deepEqual(links, MEMBERS.map((n) => [`riego-${n}`, `Norma ${n}`]));
  assert.match(visibleText(members[1]), /Norma 2\.1 Primer turno\. Norma 2\.2 Segundo turno\./);
  assert.match(visibleText(card), new RegExp(GROUP_OWN_WORDS.replace(/\./g, "\\.")));
});

test("a typed jump to \"Norma 2\" lands on the rule group's card", async () => {
  // A bare "2" is also an Artículo of huertos; the Rules' own test jumps to a bare "36".
  const jump = await fetch(new URL(`/jump?to=${encodeURIComponent("Norma 2")}`, tool.url), { redirect: "manual" });
  assert.equal(jump.headers.get("location"), "/?body=riego#riego-2");
  assert.match(page, /<div class="rule-group" id="riego-2"/);
});

test("the rule group's card shows what refers to the group, and a reference to the group is a link to it", () => {
  const referredTo = /<div\b[^>]*class="referred-to-by"[^>]*>([\s\S]*?)<\/div>/.exec(groupCard("riego 2"));
  assert.match(visibleText(referredTo?.[1] ?? ""), /Referred to by Norma 6 Norma 2 inciso \(c\) de la Norma 2/);
  assert.match(card("riego 6"), /<a class="xref" href="#riego-2" title="Norma 2, Reglamento de Riego de los Huertos de Villa Inventada">Norma 2<\/a>/);
});

test("each member's card shows the references made to the whole rule, marked as such", () => {
  for (const number of MEMBERS) {
    const referredTo = /<div\b[^>]*class="referred-to-by"[^>]*>([\s\S]*?)<\/div>/.exec(card(`riego ${number}`));
    const text = visibleText(referredTo?.[1] ?? "");
    assert.match(text, /Norma 6 Norma 2 \(to the whole Norma 2\)/, `riego ${number}: ${text}`);
    // The reference to an inciso of the group names no member, and is not shown as one to the whole rule.
    assert.doesNotMatch(text, /inciso \(c\)/, `riego ${number}`);
  }
  // 2.1 is also named by Norma 3's range, on its own.
  const first = visibleText(/<div\b[^>]*class="referred-to-by"[^>]*>([\s\S]*?)<\/div>/.exec(card("riego 2.1"))?.[1] ?? "");
  assert.match(first, /Norma 3 Normas 2\.1 a 2\.12/);
});

test("a reference to an inciso of a rule group links to the group, flagged that the member is not determined", () => {
  const link = /<a class="([^"]*)" href="#riego-2" title="([^"]*)">inciso \(c\) de la Norma 2<\/a>/.exec(card("riego 6"));
  assert.ok(link, "the words link to the group");
  assert.ok(link[1].split(" ").includes("member-not-determined"));
  assert.equal(link[2], "Norma 2, Reglamento de Riego de los Huertos de Villa Inventada is a rule group: which of its members has the inciso (c) is not determined.");
});

// Through agent access (issue #18): a fetched provision that refers to a rule
// group names the group and lists its members, and a fetched group returns its
// heading, its own words and its members in order, each under the approval gate.

interface Fetched {
  address: string;
  kind?: string;
  heading?: string;
  title?: string | null;
  words: { inciso?: string; words: string }[] | null;
  wordingWithheld?: { reason: string; law: string; link: string };
  textStatus?: { mark: string; statement: string };
  members?: Fetched[];
  refersTo: (Partial<Fetched> & { namingWords: string; statement?: string })[];
}

test("fetching Norma 6 names the rule group 2 and lists its members, and flags the inciso whose member is not determined", async (t) => {
  const agent = await connect(tool, t);
  const six = await fetchProvision(agent, "riego 6");
  const [toGroup, toInciso] = six.refersTo;
  assert.equal(toGroup?.namingWords, "Norma 2");
  assert.equal(toGroup?.address, "riego 2");
  assert.equal(toGroup?.kind, "rule group");
  assert.deepEqual(toGroup?.members?.map((m) => m.address), MEMBERS.map((n) => `riego ${n}`));

  assert.equal(toInciso?.namingWords, "inciso (c) de la Norma 2");
  assert.equal(toInciso?.address, "riego 2");
  assert.equal(toInciso?.statement, "riego 2 is a rule group: which of its members has the inciso (c) is not determined.");
  assert.deepEqual(toInciso?.members?.map((m) => m.address), MEMBERS.map((n) => `riego ${n}`));
});

test("fetching the rule group 2 returns its heading, its own words and its members in order, each with its words and text status", async (t) => {
  const agent = await connect(tool, t);
  const group = await fetchProvision(agent, "riego 2");
  assert.equal(group.kind, "rule group");
  assert.equal(group.heading, "Norma 2");
  assert.equal(group.title, "Turnos de riego.");
  assert.deepEqual(group.words?.map((p) => p.words), [GROUP_OWN_WORDS]);
  assert.deepEqual(group.members?.map((m) => m.address), MEMBERS.map((n) => `riego ${n}`));
  const [first, , third] = group.members ?? [];
  assert.equal(first?.title, "Primer turno.");
  assert.deepEqual(first?.words?.map((p) => p.words), ["El primer turno comienza a las cinco."]);
  assert.deepEqual(third?.words?.map((p) => p.words), ["El tercer turno comienza a las siete."]);
  assert.equal(first?.textStatus?.mark, "clear");
  assert.match(first?.textStatus?.statement ?? "", /^Text status: Reglamento de Riego de los Huertos de Villa Inventada, 2025/);
});

test("a member whose amendment is not approved arrives in its group's fetch without wording, with the reason", async (t) => {
  const amended = await startTool(await withNorma23Replaced());
  t.after(() => amended.stop());
  const agent = await connect(amended, t);

  const group = await fetchProvision(agent, "riego 2");
  const third = group.members?.find((m) => m.address === "riego 2.3");
  assert.equal(third?.words, null);
  assert.equal(third?.title, null);
  assert.equal(third?.wordingWithheld?.law, "Ley 5-2026");
  assert.doesNotMatch(JSON.stringify(group), /las siete/, "the superseded words are not given");
  // Its neighbours still arrive with their words.
  assert.deepEqual(group.members?.find((m) => m.address === "riego 2.4")?.words?.map((p) => p.words), ["El cuarto turno comienza a las ocho."]);
});

test("in the rule group's member list, a member whose amendment is not approved shows the superseded notice beside its title", async (t) => {
  const amended = await startTool(await withNorma23Replaced());
  t.after(() => amended.stop());
  const html = await (await fetch(new URL("/?body=riego", amended.url))).text();
  const list = /<div\b[^>]*\bdata-rule-group="riego 2"[^>]*>[\s\S]*?<ul\b[^>]*class="members"[^>]*>([\s\S]*?)<\/ul>/.exec(html)?.[1] ?? "";
  const entries = [...list.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map(([, inner]) => inner);
  const third = entries.find((e) => e.includes("Norma 2.3"));
  assert.ok(third, "2.3 is listed");
  assert.match(third, /class="superseded"/);
  assert.match(visibleText(third), /Norma 2\.3 Tercer turno\. Superseded\. Ley 5-2026 .* not current\./);
  for (const other of entries.filter((e) => e !== third)) assert.doesNotMatch(other, /superseded/, visibleText(other));
});

test("a rule group whose own wording a known but unapproved law replaces shows the superseded notice above its words", async (t) => {
  const amended = await startTool(await withLaw5([{ operation: "replace", identity: "riego 2 from reglamento-2025", addressAtTheTime: "riego 2" }]));
  t.after(() => amended.stop());
  const html = await (await fetch(new URL("/?body=riego", amended.url))).text();
  const card = /<div\b[^>]*\bdata-rule-group="riego 2"[^>]*>([\s\S]*?)<ul\b[^>]*class="members"/.exec(html)?.[1] ?? "";
  const notice = /<p\b[^>]*class="superseded"[^>]*>([\s\S]*?)<\/p>/.exec(card);
  assert.ok(notice, "the group's card carries the superseded notice");
  assert.ok(visibleText(notice[1]).startsWith("Superseded. Ley 5-2026 amends this provision, and its wording is not approved here."), visibleText(notice[1]));
  assert.ok(notice.index < card.indexOf(GROUP_OWN_WORDS), "the notice stands above the group's words");
});

test("a provision a known but unapproved law adds after a rule group stands after the group's card, on the page and in list_provisions", async (t) => {
  const amended = await startTool(
    await withLaw5([{ operation: "add", identity: "riego 2-A from ley-5-2026", addressAtTheTime: "riego 2-A", after: "riego 2 from reglamento-2025" }]),
  );
  t.after(() => amended.stop());
  const html = await (await fetch(new URL("/?body=riego", amended.url))).text();
  const added = html.indexOf('data-added-address="riego 2-A"');
  assert.ok(added > html.indexOf('data-rule-group="riego 2"'), "it is on the page, after the group's card");
  assert.ok(added < html.indexOf('data-address="riego 2.1"'), "and before the group's first member");

  const agent = await connect(amended, t);
  const result = await agent.callTool({ name: "list_provisions", arguments: { body_of_law: "riego" } });
  const first: unknown = Array.isArray(result.content) ? result.content[0] : undefined;
  assert.ok(typeof first === "object" && first !== null && "text" in first && typeof first.text === "string", "the answer is text");
  const addresses: string[] = JSON.parse(first.text).provisions.map((p: { address: string }) => p.address);
  assert.deepEqual(addresses.slice(1, 4), ["riego 2", "riego 2-A", "riego 2.1"]);
});

/** A copy of the rule-group fixture whose register enters Ley 5-2026, which replaces Norma 2.3 and is not approved. */
async function withNorma23Replaced(): Promise<string> {
  return withLaw5([{ operation: "replace", identity: "riego 2.3 from reglamento-2025", addressAtTheTime: "riego 2.3" }]);
}

/** A copy of the rule-group fixture whose register enters Ley 5-2026, not approved, with the touches given. */
async function withLaw5(touches: object[]): Promise<string> {
  const library = await copyOfFixtureWithRuleGroupReferences();
  const file = join(library, "registers", "riego.json");
  const register = JSON.parse(await readFile(file, "utf8"));
  register.laws.push({
    law: "Ley 5-2026",
    link: "https://leyes.villa-inventada.example/ley-5-2026",
    includedInBaseText: { es: false },
    touches,
  });
  await writeFile(file, JSON.stringify(register, null, 2));
  await signRegisterWithTestPassphrase(library, "riego");
  return library;
}

async function connect(running: RunningTool, t: { after(fn: () => Promise<void>): void }): Promise<Client> {
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", running.url)));
  t.after(() => client.close());
  return client;
}

async function fetchProvision(agent: Client, address: string): Promise<Fetched> {
  const result = await agent.callTool({ name: "get_provision", arguments: { address } });
  const content = Array.isArray(result.content) ? result.content : [];
  const first: unknown = content[0];
  assert.ok(typeof first === "object" && first !== null && "text" in first && typeof first.text === "string", "the answer is text");
  return JSON.parse(first.text);
}

/** The HTML inside the card with this address. */
function card(address: string): string {
  const match = new RegExp(`<article\\b[^>]*\\bdata-address="${address.replace(/\./g, "\\.")}"[^>]*>([\\s\\S]*?)</article>`).exec(page);
  assert.ok(match, `the page has a card for ${address}`);
  return match[1];
}

/** The HTML of a rule group's card, up to its first member's card. */
function groupCard(address: string): string {
  const match = new RegExp(`<div\\b[^>]*\\bdata-rule-group="${address.replace(/\./g, "\\.")}"[^>]*>([\\s\\S]*?)<article\\b`).exec(page);
  assert.ok(match, `the page has a card for the rule group ${address}`);
  return match[1];
}
