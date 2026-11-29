// Test place two: the lawyer's additions read again before they are shown
// (issue #77), on two running copies of the tool that share one Library. What
// one copy saves (a note, an also-read link, a pinned case, a comparison with
// the page) must show in the other copy's Reader and agent answers on the next
// page load or request, without a restart; and an additions file damaged after
// start must be reported there while everything else keeps being served. The
// tool fetches opinions only from the Judiciary's site or CourtListener
// (ADR 0001); here a stand-in on this machine answers for both. Expected
// values are written by hand from the fixture and the spec.
//
// That an unchanged file is not parsed again is counted in
// test/library/plain-files.test.ts: the additions are read again through the
// same store, and over HTTP an unchanged file looks the same either way.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { cardOf, everyBodyPage, unescapeHtml, visibleText } from "./cards.ts";
import { inventedPdf } from "./opinion-pdf.ts";
import { startTool, type RunningTool } from "./tool.ts";

const FROM_THE_READER = (url: string) => ({ origin: new URL(url).origin, "sec-fetch-site": "same-origin" });

const OPINION = inventedPdf("Comunidad Los Huertos v. Junta de Riego, opinión inventada");
const OPINION_SHA256 = createHash("sha256").update(OPINION).digest("hex");
const OPINION_PATH = "/ts/2026/2026tspr41.pdf";
const JUDICIARY_LINK = `https://dts.poderjudicial.pr${OPINION_PATH}`;

const NOTE = "Nota guardada en la segunda copia.";
const REASON = "Ambos tratan del permiso.";
const HOLDS = "La revocación de un permiso exige el quórum del artículo 4-A.";
const RIEGO_NOTE = "Nota de riego, que sigue a la vista.";

/** A stand-in for the opinion sites, on this machine, answering the one opinion's path and 404 to the rest. */
async function standIn(t: TestContext): Promise<string> {
  const server = createServer((request, response) => {
    if (request.url === OPINION_PATH) response.writeHead(200, { "content-type": "application/pdf" }).end(OPINION);
    else response.writeHead(404, { "content-type": "text/plain" }).end("No encontrado\n");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const address = server.address();
  assert.ok(typeof address === "object" && address);
  return `http://127.0.0.1:${address.port}`;
}

/** Two copies of the tool on one Library, both fetching opinions from the stand-in. */
async function twoCopies(t: TestContext): Promise<{ library: string; first: RunningTool; second: RunningTool }> {
  const site = await standIn(t);
  const library = await copyOfFixture();
  const env = { LEX_WORKBENCH_OPINION_STAND_IN: site };
  const [first, second] = await Promise.all([startTool(library, { env }), startTool(library, { env })]);
  t.after(() => Promise.all([first.stop(), second.stop()]).then(() => undefined));
  return { library, first, second };
}

/** Both fixture bodies of law's Reader pages, one after another: since issue #58 each is on its own page. */
async function readerPage(tool: RunningTool): Promise<string> {
  return everyBodyPage(tool.url);
}

/** A form of a class on a card: its action and every field as the page fills it. */
function formOn(card: string, kind: string): { action: string; fields: URLSearchParams } {
  const form = new RegExp(`<form\\b[^>]*class="${kind}"[^>]*>([\\s\\S]*?)<\\/form>`).exec(card);
  assert.ok(form, `the card has a form of class ${kind}`);
  const action = /action="([^"]*)"/.exec(form[0])?.[1];
  assert.ok(action);
  const fields = new URLSearchParams();
  for (const [input] of form[1].matchAll(/<input\b[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(input)?.[1];
    if (name !== undefined) fields.set(name, unescapeHtml(/value="([^"]*)"/.exec(input)?.[1] ?? ""));
  }
  return { action: unescapeHtml(action), fields };
}

/** Sends a form on a card of this copy's Reader, as the lawyer does, with what is typed over it. */
async function submit(tool: RunningTool, address: string, kind: string, typed: Record<string, string> = {}): Promise<void> {
  const form = formOn(cardOf(await readerPage(tool), address), kind);
  for (const [name, value] of Object.entries(typed)) form.fields.set(name, value);
  const response = await fetch(new URL(form.action, tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", ...FROM_THE_READER(tool.url) },
    body: form.fields,
    redirect: "manual",
  });
  assert.equal(response.status, 303, `${kind} on ${address}: ${await response.text()}`);
}

/** Saves a note, an also-read link, a pinned case and a comparison on huertos 6 through this copy. */
async function saveEveryKind(tool: RunningTool): Promise<void> {
  await submit(tool, "huertos 6", "add-note", { text: NOTE });
  await submit(tool, "huertos 6", "add-also-read", { to: "huertos 5", reason: REASON });
  await submit(tool, "huertos 6", "pin-case", {
    name: "Comunidad Los Huertos v. Junta de Riego",
    citation: "2026 TSPR 41",
    court: "Tribunal Supremo de Puerto Rico",
    decided: "2026-03-12",
    judiciary: JUDICIARY_LINK,
    holds: HOLDS,
  });
  await submit(tool, "huertos 6", "record-comparison");
}

async function connect(tool: RunningTool, t: TestContext): Promise<Client> {
  const client = new Client({ name: "test-agent", version: "1.0.0" });
  await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => client.close());
  return client;
}

/** What an agent receives for a provision, parsed. */
async function provisionForAgent(agent: Client, address: string): Promise<ProvisionAnswer> {
  const result = await agent.callTool({ name: "get_provision", arguments: { address } });
  const content = Array.isArray(result.content) ? result.content : [];
  return JSON.parse(String(content[0]?.text)) as ProvisionAnswer;
}

interface ProvisionAnswer {
  lawyersAdditions: { note: string | null; alsoRead: { address: string | null; reason: string }[]; pinnedCases: { citation: string; holds: string; keptCopy: { matchesFingerprint: boolean } | null }[] };
  textStatus?: { comparedWithPageByTheLawyer?: { on: string } | null };
}

/** The value under `key` wherever it is in an answer: the comparison sits inside the text status. */
function found(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  if (key in value) return (value as Record<string, unknown>)[key];
  for (const inner of Object.values(value)) {
    const there = found(inner, key);
    if (there !== undefined) return there;
  }
  return undefined;
}

function todayHere(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

test("a note, an also-read link, a pinned case and a comparison saved through one copy show in the other copy's Reader on the next page load", async (t) => {
  const { first, second } = await twoCopies(t);
  // The first copy has shown its page, so what it holds of the additions is as they were.
  const before = cardOf(await readerPage(first), "huertos 6");
  assert.ok(!visibleText(before).includes(NOTE));

  await saveEveryKind(second);

  const card = cardOf(await readerPage(first), "huertos 6");
  const text = visibleText(card);
  assert.ok(text.includes(NOTE), "the note");
  assert.match(text, new RegExp(`Also read your links, not the text [^]*Artículo 5[^]*${REASON}`), "the also-read link");
  assert.ok(text.includes("2026 TSPR 41") && text.includes(HOLDS), "the pinned case");
  assert.match(card, new RegExp(`<a\\b[^>]*href="/opinion/${OPINION_SHA256}\\.pdf"[^>]*>Open the kept copy</a>`), "its kept copy, checked and shown");
  assert.equal((await fetch(new URL(`/opinion/${OPINION_SHA256}.pdf`, first.url))).status, 200, "and served by this copy too");
  assert.match(text, new RegExp(`Compared with its page by you: ${todayHere()}`), "the comparison");
});

test("what one copy saves is in the other copy's agent answers for that provision", async (t) => {
  const { first, second } = await twoCopies(t);
  const agent = await connect(first, t);
  // The first copy has answered once, so what it holds of the additions is as they were.
  const before = await provisionForAgent(agent, "huertos 6");
  assert.equal(before.lawyersAdditions.note, null);

  await saveEveryKind(second);

  const after = await provisionForAgent(agent, "huertos 6");
  assert.equal(after.lawyersAdditions.note, NOTE);
  assert.deepEqual(after.lawyersAdditions.alsoRead.map((link) => [link.address, link.reason]), [["huertos 5", REASON]]);
  assert.deepEqual(
    after.lawyersAdditions.pinnedCases.map((pinned) => [pinned.citation, pinned.holds, pinned.keptCopy?.matchesFingerprint]),
    [["2026 TSPR 41", HOLDS, true]],
  );
  assert.equal((found(after, "comparedWithPageByTheLawyer") as { on: string } | null)?.on, todayHere());
});

test("an additions file damaged after start is reported on the next page load, and the Reader and agent access keep serving everything else", async (t) => {
  const { library, first, second } = await twoCopies(t);
  await submit(second, "huertos 6", "add-note", { text: NOTE });
  await submit(second, "riego 3", "add-note", { text: RIEGO_NOTE });
  const agent = await connect(first, t);
  assert.ok(visibleText(cardOf(await readerPage(first), "huertos 6")).includes(NOTE));

  await writeFile(join(library, "additions", "huertos.json"), "{ esto no es JSON");

  const page = await readerPage(first);
  assert.match(visibleText(page), /Your additions file for this body of law could not be read: it is not JSON\. None of its additions are shown, and it will not be changed until it can be read\./);
  assert.ok(!visibleText(cardOf(page, "huertos 6")).includes(NOTE), "nothing from the damaged file is shown");
  assert.ok(visibleText(cardOf(page, "riego 3")).includes(RIEGO_NOTE), "the other body of law's additions are still shown");
  assert.ok(visibleText(cardOf(page, "huertos 6")).includes("La Junta podrá revocar un permiso por voto unánime de sus miembros"), "the provision's words are still served");

  const huertos = await provisionForAgent(agent, "huertos 6");
  assert.equal(huertos.lawyersAdditions.note, null);
  assert.equal((await provisionForAgent(agent, "riego 3")).lawyersAdditions.note, RIEGO_NOTE);

  // Put right by hand, the file is read again on the next page load.
  await writeFile(join(library, "additions", "huertos.json"), JSON.stringify({ notes: [{ identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6", text: NOTE }] }));
  const mended = await readerPage(first);
  assert.doesNotMatch(visibleText(mended), /Your additions file for this body of law could not be read/);
  assert.ok(visibleText(cardOf(mended, "huertos 6")).includes(NOTE));
});

test("an additions file replaced by a named pipe after start is reported as unreadable, and nothing else waits on it", async (t) => {
  const { library, first, second } = await twoCopies(t);
  await submit(second, "huertos 6", "add-note", { text: NOTE });
  await submit(second, "riego 3", "add-note", { text: RIEGO_NOTE });
  const agent = await connect(first, t);
  assert.ok(visibleText(cardOf(await readerPage(first), "huertos 6")).includes(NOTE));

  // A named pipe with no writer, which a plain read would wait on for ever.
  const file = join(library, "additions", "huertos.json");
  await rm(file);
  execFileSync("mkfifo", [file]);
  const quickly = { signal: AbortSignal.timeout(10_000) };

  const response = await fetch(first.url, quickly);
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.match(visibleText(page), /Your additions file for this body of law could not be read: it is not a plain file, so it was not read\. None of its additions are shown, and it will not be changed until it can be read\./);
  assert.ok(!visibleText(cardOf(page, "huertos 6")).includes(NOTE), "nothing from the pipe's body of law is shown");
  // riego is read on its own page (issue #58).
  const riegoPage = await (await fetch(new URL("/?body=riego", first.url), quickly)).text();
  assert.ok(visibleText(cardOf(riegoPage, "riego 3")).includes(RIEGO_NOTE), "the other body of law's additions are still shown");

  // Agent access answers at once, for both bodies of law.
  const huertos = await agent.callTool({ name: "get_provision", arguments: { address: "huertos 6" } }, undefined, { timeout: 5_000 });
  const riego = await agent.callTool({ name: "get_provision", arguments: { address: "riego 3" } }, undefined, { timeout: 5_000 });
  const noteIn = (result: typeof huertos) => (JSON.parse(String((Array.isArray(result.content) ? result.content : [])[0]?.text)) as ProvisionAnswer).lawyersAdditions.note;
  assert.equal(noteIn(huertos), null);
  assert.equal(noteIn(riego), RIEGO_NOTE);

  // A change to the other body of law's additions is made; one to the pipe's is refused, and the pipe is left as it is.
  const riegoCard = cardOf(await readerPage(first), "riego 3");
  const edit = formOn(riegoCard, "edit-note");
  edit.fields.set("text", "Nota de riego, corregida.");
  const edited = await fetch(new URL(edit.action, first.url), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...FROM_THE_READER(first.url) }, body: edit.fields, redirect: "manual", ...quickly });
  assert.equal(edited.status, 303);
  const add = formOn(cardOf(await readerPage(first), "huertos 5"), "add-note");
  add.fields.set("text", "Una nota nueva.");
  const refused = await fetch(new URL(add.action, first.url), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...FROM_THE_READER(first.url) }, body: add.fields, redirect: "manual", ...quickly });
  assert.equal(refused.status, 409);
  assert.match(visibleText(await refused.text()), /The additions file for huertos could not be read: it is not a plain file, so it was not read\. It is left as it is, and nothing was changed\./);
});

test("an additions file and a suggestions file larger than the most a plain file may hold are reported, not read, and everything else is still served", async (t) => {
  const { library, first, second } = await twoCopies(t);
  await submit(second, "huertos 6", "add-note", { text: NOTE });
  await submit(second, "riego 3", "add-note", { text: RIEGO_NOTE });
  const agent = await connect(first, t);
  assert.ok(visibleText(cardOf(await readerPage(first), "huertos 6")).includes(NOTE));

  // One byte over the limit of 8 MiB, written by hand: the size alone decides, so what the file holds does not matter.
  const overLimit = Buffer.alloc(8 * 1024 * 1024 + 1, " ");
  await writeFile(join(library, "additions", "huertos.json"), overLimit);
  await mkdir(join(library, "suggestions"), { recursive: true });
  await writeFile(join(library, "suggestions", "riego.json"), overLimit);
  const quickly = { signal: AbortSignal.timeout(10_000) };

  const response = await fetch(first.url, quickly);
  assert.equal(response.status, 200);
  // The suggestions file reported is riego's, which is read on its own page (issue #58).
  const page = visibleText(`${await response.text()}${await (await fetch(new URL("/?body=riego", first.url), quickly)).text()}`);
  assert.match(page, /Your additions file for this body of law could not be read: it is larger than 8 MB, the most a plain file of the tool may hold, so it was not read\. None of its additions are shown/);
  assert.match(page, /The agents' suggestions file for this body of law could not be read: it is larger than 8 MB, the most a plain file of the tool may hold, so it was not read\. None of its suggestions are shown/);
  const html = `${await (await fetch(first.url, quickly)).text()}${await (await fetch(new URL("/?body=riego", first.url), quickly)).text()}`;
  assert.ok(!visibleText(cardOf(html, "huertos 6")).includes(NOTE), "nothing from the oversized additions file is shown");
  assert.ok(visibleText(cardOf(html, "riego 3")).includes(RIEGO_NOTE), "the other body of law's additions are still shown");
  assert.ok(visibleText(cardOf(html, "huertos 6")).includes("La Junta podrá revocar un permiso por voto unánime de sus miembros"), "the provision's words are still served");

  const huertos = await agent.callTool({ name: "get_provision", arguments: { address: "huertos 6" } }, undefined, { timeout: 5_000 });
  const riego = await agent.callTool({ name: "get_provision", arguments: { address: "riego 3" } }, undefined, { timeout: 5_000 });
  const noteIn = (result: typeof huertos) => (JSON.parse(String((Array.isArray(result.content) ? result.content : [])[0]?.text)) as ProvisionAnswer).lawyersAdditions.note;
  assert.equal(noteIn(huertos), null);
  assert.equal(noteIn(riego), RIEGO_NOTE);
});
