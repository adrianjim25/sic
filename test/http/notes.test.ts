// Test place two: the lawyer's notes and the CourtListener search link
// (issue #23), on the running tool with the invented fixture bodies of law. A
// note is written only by the Reader's own form, kept in the body of law's
// plain additions file, shown apart from the provision's words, and given to
// agents as the lawyer's judgment. The CourtListener link is a plain link the
// lawyer's browser follows; the tool sends nothing. Expected values are
// written by hand from the fixture's text and the spec.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { approveLaw7 } from "../fixtures/renumbering.ts";
import { cardOf, everyBodyPage, unescapeHtml, visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const FROM_THE_READER = (url: string) => ({ origin: new URL(url).origin, "sec-fetch-site": "same-origin" });

/** A form on a card, by its class: its action and its fields as the page fills them, a text area's included. */
function formOn(card: string, className: string): { action: string; fields: URLSearchParams } {
  const form = new RegExp(`<form\\b[^>]*class="${className}"[^>]*>([\\s\\S]*?)<\\/form>`).exec(card);
  assert.ok(form, `the card has a form "${className}"`);
  const action = /action="([^"]*)"/.exec(form[0])?.[1];
  assert.ok(action, "the form has an action");
  assert.match(form[0], /method="post"/);
  const fields = new URLSearchParams();
  for (const [input] of form[1].matchAll(/<input\b[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(input)?.[1];
    if (name !== undefined) fields.set(name, unescapeHtml(/value="([^"]*)"/.exec(input)?.[1] ?? ""));
  }
  for (const [, attributes, value] of form[1].matchAll(/<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/g)) {
    const name = /name="([^"]*)"/.exec(attributes)?.[1];
    if (name !== undefined) fields.set(name, unescapeHtml(value));
  }
  return { action: unescapeHtml(action), fields };
}

/** Submits a form as the lawyer's browser does from the Reader's page, with the fields typed into it. */
async function submit(tool: RunningTool, form: { action: string; fields: URLSearchParams }, typed: Record<string, string> = {}, headers: Record<string, string> = FROM_THE_READER(tool.url)) {
  const body = new URLSearchParams(form.fields);
  for (const [name, value] of Object.entries(typed)) body.set(name, value);
  return fetch(new URL(form.action, tool.url), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...headers }, body, redirect: "manual" });
}

/** A body of law's Reader page (issue #58): the first body's when none is named. */
async function readerPage(tool: RunningTool, body?: string): Promise<string> {
  return (await fetch(new URL(body === undefined ? "/" : `/?body=${body}`, tool.url))).text();
}

/** The note block on a card, without its forms, as visible text, or "" when there is none. */
function noteOf(card: string): string {
  const block = /<div\b[^>]*class="note addition"[^>]*>([\s\S]*?)<details\b/.exec(card)?.[1];
  return block === undefined ? "" : visibleText(block);
}

interface StoredNote {
  identity: string;
  addressAtTheTime: string;
  text: string;
}

async function storedNotes(library: string, shortName: string): Promise<StoredNote[]> {
  const stored = JSON.parse(await readFile(join(library, "additions", `${shortName}.json`), "utf8")) as { notes?: StoredNote[] };
  return stored.notes ?? [];
}

const NOTE = "En la práctica, el tribunal pide la lista de miembros presentes.\nVer también la minuta de la asamblea.";

test("a note added in the Reader's form appears on its card and in a plain text file", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const add = formOn(cardOf(await readerPage(tool), "huertos 6"), "add-note");
  const response = await submit(tool, add, { text: NOTE });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/#huertos-6");

  const card = cardOf(await readerPage(tool), "huertos 6");
  const note = noteOf(card);
  assert.ok(note.includes("En la práctica, el tribunal pide la lista de miembros presentes."), note);
  assert.ok(note.includes("Ver también la minuta de la asamblea."), note);
  assert.ok(card.indexOf('class="note addition"') < card.indexOf('<div class="text">'), "the note is above the provision's words, apart from them");

  assert.deepEqual(await storedNotes(library, "huertos"), [{ identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6", text: NOTE }]);
  const file = await readFile(join(library, "additions", "huertos.json"), "utf8");
  assert.ok(file.includes("\n  "), "the file is laid out to be read without the tool");
});

test("the lawyer edits a note and removes it through the Reader", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "add-note"), { text: "Primera nota." });
  await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 5"), "add-note"), { text: "Nota sobre otro artículo." });

  const editForm = formOn(cardOf(await readerPage(tool), "huertos 6"), "edit-note");
  assert.equal(editForm.fields.get("text"), "Primera nota.", "the edit form starts from the note as written");
  const edited = await submit(tool, editForm, { text: "Nota corregida.\r\nSegunda línea." });
  assert.equal(edited.status, 303);
  assert.equal(edited.headers.get("location"), "/#huertos-6");
  const note = noteOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(note.includes("Nota corregida. Segunda línea."), note);
  assert.ok(!note.includes("Primera nota."), note);

  const removed = await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "remove-note"));
  assert.equal(removed.status, 303);
  const card = cardOf(await readerPage(tool), "huertos 6");
  assert.equal(noteOf(card), "");
  assert.ok(card.includes('class="add-note"'), "a removed note leaves the form that adds one");

  assert.deepEqual(await storedNotes(library, "huertos"), [{ identity: "huertos 5 from compilacion-2025", addressAtTheTime: "huertos 5", text: "Nota sobre otro artículo." }], "the other note is untouched");
});

test("an empty note, or a second note on the same provision, is refused and changes nothing", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const add = formOn(cardOf(await readerPage(tool), "huertos 6"), "add-note");

  const empty = await submit(tool, add, { text: "  \n " });
  assert.equal(empty.status, 400);
  assert.match(visibleText(await empty.text()), /A note needs some text, up to 5000 characters\. Nothing was changed\./);

  const hidden = await submit(tool, add, { text: "Una nota con \u202e letras invertidas." });
  assert.equal(hidden.status, 400, "a character that hides what is written is refused");
  const tooLong = await submit(tool, add, { text: "a".repeat(5001) });
  assert.equal(tooLong.status, 400, "a note longer than 5000 characters is refused");

  await submit(tool, add, { text: "La primera." });
  // The same form, sent again from a page shown before the first note was added.
  const second = await submit(tool, add, { text: "La segunda." });
  assert.equal(second.status, 409);
  assert.match(visibleText(await second.text()), /There is already a note on huertos 6\. Edit it instead\. Nothing was changed\./);
  assert.deepEqual((await storedNotes(library, "huertos")).map((n) => n.text), ["La primera."]);

  const fromElsewhere = await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "remove-note"), {}, { origin: "http://evil.example" });
  assert.equal(fromElsewhere.status, 403);
  assert.deepEqual((await storedNotes(library, "huertos")).map((n) => n.text), ["La primera."], "a write from another site removes nothing");
});

test("an agent receives a provision's note labelled as the lawyer's judgment, and has no way to write one", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "add-note"), { text: NOTE });

  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());

  const { tools } = await agent.listTools();
  assert.deepEqual(tools.map((tool) => tool.name).sort(), ["check_quote", "get_provision", "leave_suggestion", "list_bodies_of_law", "list_chapters", "list_provisions", "list_terms", "search"], "no tool writes a note; the one that writes leaves a suggestion");
  for (const tool of tools) assert.equal(tool.annotations?.readOnlyHint, tool.name !== "leave_suggestion", `${tool.name} only reads, but for leaving a suggestion`);
  assert.match(agent.getInstructions() ?? "", /notes[^.]*as the lawyer's judgment/);

  const fetch = async (address: string) => {
    const result = await agent.callTool({ name: "get_provision", arguments: { address } });
    const content = Array.isArray(result.content) ? result.content : [];
    return JSON.parse(String(content[0]?.text)) as { words: { words: string }[]; lawyersAdditions: { statement: string; note: string | null } };
  };
  const fetched = await fetch("huertos 6");
  assert.match(fetched.lawyersAdditions.statement, /the lawyer's own judgment, not the text of the law/);
  assert.equal(fetched.lawyersAdditions.note, NOTE);
  assert.ok(!fetched.words.some((p) => p.words.includes("En la práctica")), "the note is never among the provision's words");
  assert.equal((await fetch("huertos 5")).lawyersAdditions.note, null, "a note shows only on its provision");
});

test("a note is marked as the lawyer's, keeps its line breaks, and is never copied with the text", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "add-note"), { text: NOTE });

  const card = cardOf(await readerPage(tool), "huertos 6");
  assert.match(card, /<div\b[^>]*class="note addition"[^>]*data-whose="lawyer"/);
  assert.match(noteOf(card), /^Note yours, not the text/);
  const words = /<div class="text">([\s\S]*?)<\/div>/.exec(card)?.[1] ?? "";
  assert.ok(!visibleText(words).includes("En la práctica"), "the note is not among the words");
  const copied = /<template class="copy-text-content">([\s\S]*?)<\/template>/.exec(card)?.[1] ?? "";
  assert.ok(copied.includes("Text status:"), "copy text is found");
  assert.ok(!unescapeHtml(copied).includes("En la práctica"), "copy text carries the words, not the lawyer's note");

  const css = await (await fetch(new URL("/reader.css", tool.url))).text();
  assert.match(css, /\.note-text\b[^{]*\{[^}]*white-space:\s*pre-wrap/, "the stylesheet keeps the note's line breaks");
});

test("a rule group takes a note too", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const groupOf = (html: string) => new RegExp(`<div\\b[^>]*data-rule-group="riego 2"[^>]*>[\\s\\S]*?<p class="label">Members</p>`).exec(html)?.[0] ?? "";

  const response = await submit(tool, formOn(groupOf(await readerPage(tool, "riego")), "add-note"), { text: "Las normas de turno se leen juntas." });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/?body=riego#riego-2");
  assert.ok(noteOf(groupOf(await readerPage(tool, "riego"))).includes("Las normas de turno se leen juntas."));
});

test("after a law renumbers provisions, a note stays on its provision and the one that took over the old number has none", async (t) => {
  const library = await copyOfFixture();
  // Written through the Reader before Ley 7-2026 renumbered Norma 3 as Norma 4 and added a new Norma 3.
  await mkdir(join(library, "additions"));
  await writeFile(
    join(library, "additions", "riego.json"),
    JSON.stringify({ notes: [{ identity: "riego 3 from reglamento-2025", addressAtTheTime: "riego 3", text: "Las excepciones se prueban con el registro de turnos." }] }),
  );
  await approveLaw7(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const page = await readerPage(tool, "riego");

  assert.ok(noteOf(cardOf(page, "riego 4")).includes("Las excepciones se prueban con el registro de turnos."), "the note moved with its provision");
  assert.equal(noteOf(cardOf(page, "riego 3")), "", "the provision that took over the number has no note");
});

test("a second note on one provision, written in the file by hand, is reported and the file is not rewritten", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "additions"));
  const written = JSON.stringify({
    notes: [
      { identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6", text: "Una." },
      { identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6", text: "Otra." },
    ],
  });
  await writeFile(join(library, "additions", "huertos.json"), written);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const page = await readerPage(tool);
  assert.match(visibleText(page), /Your additions file for this body of law could not be read: note 2 in "notes" is a second note on huertos 6; a provision has one note\./);
  assert.equal(noteOf(cardOf(page, "huertos 6")), "", "nothing from an unreadable file is shown");
  const refused = await submit(tool, formOn(cardOf(page, "huertos 5"), "add-note"), { text: "Nueva." });
  assert.equal(refused.status, 409);
  assert.equal(await readFile(join(library, "additions", "huertos.json"), "utf8"), written, "the file is left as it was");
});

/** The CourtListener link on a card: the whole anchor and where it leads. */
function courtListenerLinkOf(card: string): { anchor: string; url: URL } {
  const anchor = /<a\b[^>]*class="courtlistener"[^>]*>[\s\S]*?<\/a>/.exec(card)?.[0];
  assert.ok(anchor, "the card has a CourtListener link");
  const href = /href="([^"]*)"/.exec(anchor)?.[1];
  assert.ok(href, "the link has an address");
  return { anchor, url: new URL(unescapeHtml(href)) };
}

test("each provision has a plain link that opens CourtListener's own search with words for that provision", async (t) => {
  const tool = await startTool(await copyOfFixture());
  t.after(() => tool.stop());
  const page = await everyBodyPage(tool.url);

  const { anchor, url } = courtListenerLinkOf(cardOf(page, "huertos 4-A"));
  assert.equal(url.origin, "https://www.courtlistener.com");
  assert.equal(url.pathname, "/");
  assert.equal(url.searchParams.get("type"), "o", "it searches opinions");
  assert.equal(url.searchParams.get("q"), '"Artículo 4-A" Ley de Huertos Comunitarios de Villa Inventada');
  assert.match(anchor, /target="_blank"/, "it opens in the browser, beside the Reader");
  assert.match(anchor, /rel="noopener noreferrer"/, "CourtListener is not told the Reader's address");
  assert.match(visibleText(anchor), /Search CourtListener/);

  assert.equal(courtListenerLinkOf(cardOf(page, "riego 3")).url.searchParams.get("q"), '"Norma 3" Reglamento de Riego de los Huertos de Villa Inventada');
  const cards = [...page.matchAll(/<article\b[^>]*class="provision"/g)].length;
  assert.equal([...page.matchAll(/class="courtlistener"/g)].length, cards, "every provision card has one");
});

test("the tool makes no request of its own for the CourtListener link: it is only a link the lawyer follows", async (t) => {
  const tool = await startTool(await copyOfFixture());
  t.after(() => tool.stop());
  const page = await readerPage(tool);

  // CourtListener is named only in the address of a plain link: never a script, image, frame or style the page loads.
  const mentions = [...page.matchAll(/courtlistener\.com/gi)].length;
  const inLinks = [...page.matchAll(/<a\b[^>]*class="courtlistener"[^>]*href="https:\/\/www\.courtlistener\.com\/[^"]*"/g)].length;
  assert.ok(mentions > 0);
  assert.equal(mentions, inLinks, "every mention of CourtListener is a link's address");
  assert.doesNotMatch(page, /<(?:script|img|iframe|link)\b[^>]*(?:src|href)="https?:/i, "the page loads nothing from outside");
  assert.doesNotMatch(page, /rel="[^"]*(?:prefetch|preconnect|dns-prefetch|prerender)/i, "the browser is not asked to reach CourtListener ahead of a click");
  const script = await (await fetch(new URL("/reader.js", tool.url))).text();
  assert.doesNotMatch(script, /courtlistener/i, "the Reader's script never reaches CourtListener");
});

test("an edit sent from a page that showed an older note is refused, keeps the newer note, and shows the lawyer's draft back", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "add-note"), { text: "La nota original." });

  // Two tabs show the same note. The first saves a change; the second still shows the original.
  const staleTab = cardOf(await readerPage(tool), "huertos 6");
  const saved = await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "edit-note"), { text: "La nota corregida en la primera pestaña." });
  assert.equal(saved.status, 303);

  const stale = await submit(tool, formOn(staleTab, "edit-note"), { text: "Un borrador escrito en la segunda pestaña." });
  assert.equal(stale.status, 409);
  const answer = visibleText(await stale.text());
  assert.match(answer, /The note has changed since this page showed it\. Read it again before you change it\. Nothing was changed\./);
  assert.ok(answer.includes("Un borrador escrito en la segunda pestaña."), "the draft the lawyer typed is shown back, so it is not lost");

  assert.deepEqual((await storedNotes(library, "huertos")).map((n) => n.text), ["La nota corregida en la primera pestaña."], "the newer note is kept");
});

test("a removal sent from a page that showed an older note is refused and removes nothing", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "add-note"), { text: "La nota original." });

  const staleTab = cardOf(await readerPage(tool), "huertos 6");
  await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "edit-note"), { text: "La nota corregida." });

  const stale = await submit(tool, formOn(staleTab, "remove-note"));
  assert.equal(stale.status, 409);
  assert.match(visibleText(await stale.text()), /The note has changed since this page showed it\. Read it again before you change it\. Nothing was changed\./);
  assert.deepEqual((await storedNotes(library, "huertos")).map((n) => n.text), ["La nota corregida."], "the newer note is not removed");

  // A removal from the page as it is now still works.
  const current = await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "remove-note"));
  assert.equal(current.status, 303);
  assert.deepEqual(await storedNotes(library, "huertos"), []);
});

test("after another copy of the tool changes a note, a refused change lets the lawyer read the newer note and edit it", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "additions"));
  await writeFile(join(library, "additions", "huertos.json"), JSON.stringify({ notes: [{ identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6", text: "La nota original." }] }));
  const [first, second] = await Promise.all([startTool(library), startTool(library)]);
  t.after(() => Promise.all([first.stop(), second.stop()]).then(() => undefined));

  // The second copy's page is open in a tab from before the first copy's edit. A page loaded after it would
  // already show the newer note, since each copy reads the additions again before every page (#77).
  const shownBefore = formOn(cardOf(await readerPage(second), "huertos 6"), "edit-note");
  const edited = await submit(first, formOn(cardOf(await readerPage(first), "huertos 6"), "edit-note"), { text: "La nota corregida en la primera copia." });
  assert.equal(edited.status, 303);

  const stale = await submit(second, shownBefore, { text: "Un borrador en la segunda copia." });
  assert.equal(stale.status, 409, "the second copy's page showed the original note");

  // Reading the page again, as the refusal says, shows the newer note, and an edit from it is made.
  const again = cardOf(await readerPage(second), "huertos 6");
  assert.ok(noteOf(again).includes("La nota corregida en la primera copia."), noteOf(again));
  const retried = await submit(second, formOn(again, "edit-note"), { text: "Un borrador en la segunda copia." });
  assert.equal(retried.status, 303);
  assert.deepEqual((await storedNotes(library, "huertos")).map((n) => n.text), ["Un borrador en la segunda copia."]);
});

test("a note filed under another body of law is reported, kept in its file and not shown: each file vouches for its own body of law", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "additions"));
  const written = JSON.stringify({ notes: [{ identity: "riego 3 from reglamento-2025", addressAtTheTime: "riego 3", text: "Una nota fuera de lugar." }] });
  await writeFile(join(library, "additions", "huertos.json"), written);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  assert.match(visibleText(await readerPage(tool)), /The note on riego 3 is in the additions file for huertos, but names riego 3 from reglamento-2025, a provision of riego\. It is not shown\./);
  const riegoCard = cardOf(await readerPage(tool, "riego"), "riego 3");
  assert.equal(noteOf(riegoCard), "", "the misplaced note is not shown, since it could be neither edited nor removed from here");
  // The lawyer can still write a note of their own, in riego's own file.
  assert.equal((await submit(tool, formOn(riegoCard, "add-note"), { text: "Nueva." })).status, 303);
  assert.equal(await readFile(join(library, "additions", "huertos.json"), "utf8"), written, "the misplaced note is kept in its file");
});
