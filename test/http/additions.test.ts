// Test place two: the lawyer's also-read links and "compared with its page"
// records (issue #21), on the running tool with the invented fixture bodies of
// law. Additions are written only by the Reader's own forms, kept as plain
// files in the repository, shown apart from a provision's words, and given to
// agents as the lawyer's judgment. Expected values are written by hand from
// the fixture's text and the spec.

import { test } from "node:test";
import { spawn } from "node:child_process";
import assert from "node:assert/strict";
import { readFile, readlink, rm, symlink, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { copyOfFixture } from "../fixtures/copy.ts";
import { approveLaw7 } from "../fixtures/renumbering.ts";
import { approveLaw3 } from "../fixtures/amendments.ts";
import { cardOf, statusOf, unescapeHtml, visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const FROM_THE_READER = (url: string) => ({ origin: new URL(url).origin, "sec-fetch-site": "same-origin" });

/** A form on a card, by its class: its action and its fields as the page fills them. */
function formOn(card: string, className: string, nth = 0): { action: string; fields: URLSearchParams } {
  const forms = [...card.matchAll(new RegExp(`<form\\b[^>]*class="${className}"[^>]*>([\\s\\S]*?)<\\/form>`, "g"))];
  const form = forms[nth];
  assert.ok(form, `the card has a form "${className}"`);
  const action = /action="([^"]*)"/.exec(form[0])?.[1];
  assert.ok(action, "the form has an action");
  assert.match(form[0], /method="post"/);
  const fields = new URLSearchParams();
  for (const [input] of form[1].matchAll(/<input\b[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(input)?.[1];
    if (name !== undefined) fields.set(name, unescapeHtml(/value="([^"]*)"/.exec(input)?.[1] ?? ""));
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

/** The "Also read" block at the top of a card, its label and links without the form that adds one, as visible text, or "" when there is none. */
function alsoReadOf(card: string): string {
  const block = /<div\b[^>]*class="also-read[^"]*"[^>]*>([\s\S]*?)<details class="add-also-read-form">/.exec(card)?.[1];
  return block === undefined ? "" : visibleText(block);
}

test("an also-read link added in the Reader's form appears at the top of its card and in a plain text file", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const add = formOn(cardOf(await readerPage(tool), "huertos 6"), "add-also-read");
  const response = await submit(tool, add, { to: "huertos 4-A", reason: "El quórum decide si la revocación es válida." });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/#huertos-6");

  const card = cardOf(await readerPage(tool), "huertos 6");
  const alsoRead = alsoReadOf(card);
  assert.ok(alsoRead.includes("Artículo 4-A"), alsoRead);
  assert.ok(alsoRead.includes("El quórum decide si la revocación es válida."), alsoRead);
  assert.match(card, /<div\b[^>]*class="also-read[^"]*"[^>]*>[\s\S]*?<a\b[^>]*href="#huertos-4-A"/, "the link opens the card it names");
  assert.ok(card.indexOf('class="also-read') < card.indexOf('<div class="text">'), "the link is above the provision's words");

  const file = await readFile(join(library, "additions", "huertos.json"), "utf8");
  const stored: unknown = JSON.parse(file);
  assert.deepEqual((stored as { alsoRead: unknown[] }).alsoRead, [
    {
      from: { identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" },
      to: { identity: "huertos 4-A from compilacion-2025", addressAtTheTime: "huertos 4-A" },
      reason: "El quórum decide si la revocación es válida.",
    },
  ]);
  assert.ok(file.includes("\n  "), "the file is laid out to be read without the tool");
});

test("the lawyer edits a link's reason and removes the link through the Reader", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());

  await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "add-also-read"), { to: "4-A", reason: "Primera razón." });
  await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "add-also-read"), { to: "riego 2", reason: "El riego también se revoca." });

  const edited = await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "edit-also-read", 0), { reason: "El quórum decide la revocación." });
  assert.equal(edited.status, 303);
  let alsoRead = alsoReadOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(alsoRead.includes("El quórum decide la revocación."), alsoRead);
  assert.ok(!alsoRead.includes("Primera razón."), alsoRead);
  assert.ok(alsoRead.includes("El riego también se revoca."), "the other link is untouched");

  const removed = await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "remove-also-read", 0));
  assert.equal(removed.status, 303);
  alsoRead = alsoReadOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(!alsoRead.includes("El quórum decide la revocación."), alsoRead);
  assert.ok(!alsoRead.includes("Artículo 4-A"), alsoRead);
  assert.ok(alsoRead.includes("El riego también se revoca."), alsoRead);

  const stored = JSON.parse(await readFile(join(library, "additions", "huertos.json"), "utf8")) as { alsoRead: { to: { addressAtTheTime: string }; reason: string }[] };
  assert.deepEqual(stored.alsoRead.map((l) => [l.to.addressAtTheTime, l.reason]), [["riego 2", "El riego también se revoca."]]);
});

test("a link to a number no provision has, or with no reason, is refused and changes nothing", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const add = formOn(cardOf(await readerPage(tool), "huertos 6"), "add-also-read");

  const nowhere = await submit(tool, add, { to: "99", reason: "Una razón." });
  assert.equal(nowhere.status, 404);
  assert.match(visibleText(await nowhere.text()), /No provision has the address or number “99”\. Nothing was changed\./);
  const noReason = await submit(tool, add, { to: "4-A", reason: "  " });
  assert.equal(noReason.status, 400);
  assert.equal(alsoReadOf(cardOf(await readerPage(tool), "huertos 6")).includes("Artículo 4-A"), false);
});

test("a write that does not come from the Reader's pages, or comes from another origin, is refused", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const card = cardOf(await readerPage(tool), "huertos 6");
  const add = formOn(card, "add-also-read");
  const typed = { to: "4-A", reason: "Una razón." };

  const attempts: Record<string, string>[] = [
    {},
    { origin: "http://evil.example" },
    { origin: "null" },
    { origin: new URL(tool.url).origin, "sec-fetch-site": "cross-site" },
  ];
  for (const headers of attempts) {
    const response = await submit(tool, add, typed, headers);
    assert.equal(response.status, 403, JSON.stringify(headers));
    const compared = await submit(tool, { action: "/additions/compared", fields: new URLSearchParams({ identity: "huertos 6 from compilacion-2025" }) }, {}, headers);
    assert.equal(compared.status, 403, JSON.stringify(headers));
  }
  assert.equal((await fetch(new URL("/additions/also-read/add", tool.url))).status, 405, "a link followed in the browser writes nothing");
  assert.equal(alsoReadOf(cardOf(await readerPage(tool), "huertos 6")).includes("Artículo 4-A"), false);
  await assert.rejects(readFile(join(library, "additions", "huertos.json")), "no additions file was written");
});

test("an additions file that cannot be read is reported, every card is still served, and it is not overwritten", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "additions"));
  const broken = `{ "alsoRead": "no es una lista" }`;
  await writeFile(join(library, "additions", "huertos.json"), broken);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const page = await readerPage(tool);
  assert.match(visibleText(page), /Your additions file for this body of law could not be read: "alsoRead" is not a list\./);
  assert.match(tool.output(), /The additions file for huertos could not be read/);
  assert.ok(statusOf(cardOf(page, "huertos 6")));

  const response = await submit(tool, formOn(cardOf(page, "huertos 6"), "add-also-read"), { to: "4-A", reason: "Una razón." });
  assert.equal(response.status, 409);
  assert.equal(await readFile(join(library, "additions", "huertos.json"), "utf8"), broken);
});

/** Today's date on this computer, as the lawyer would write it: 2026-11-28. */
function todayHere(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

test("recording a comparison with the page stores the date and shows it in the text status", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const before = statusOf(cardOf(await readerPage(tool), "huertos 6"));
  assert.ok(before?.detail.includes("Compared with its page by you: No comparison is recorded."), before?.detail);

  const response = await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "record-comparison"));
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/#huertos-6");

  const page = await readerPage(tool);
  const after = statusOf(cardOf(page, "huertos 6"));
  assert.ok(after?.detail.includes(`Compared with its page by you: ${todayHere()} I compared it`), after?.detail);
  assert.ok(statusOf(cardOf(page, "huertos 5"))?.detail.includes("No comparison is recorded."), "only that provision's record changes");

  const stored = JSON.parse(await readFile(join(library, "additions", "huertos.json"), "utf8")) as { comparedWithPage: unknown };
  const [record] = stored.comparedWithPage as { identity: string; addressAtTheTime: string; on: string; wordingFingerprint: string }[];
  assert.deepEqual({ ...record, wordingFingerprint: undefined }, { identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6", on: todayHere(), wordingFingerprint: undefined });
  assert.match(record.wordingFingerprint, /^[0-9a-f]{64}$/, "the record names the words that were compared");
});

test("an agent receives a provision's also-read links labelled as the lawyer's judgment, and has no way to write one", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "add-also-read"), { to: "4-A", reason: "El quórum decide si la revocación es válida." });
  await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "record-comparison"));

  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());

  const { tools } = await agent.listTools();
  assert.deepEqual(tools.map((tool) => tool.name).sort(), ["check_quote", "get_provision", "leave_suggestion", "list_bodies_of_law", "list_chapters", "list_provisions", "list_terms", "search"], "no tool writes an addition; the one that writes leaves a suggestion");
  for (const tool of tools) assert.equal(tool.annotations?.readOnlyHint, tool.name !== "leave_suggestion", `${tool.name} only reads, but for leaving a suggestion`);
  assert.match(agent.getInstructions() ?? "", /also-read links[^.]*as the lawyer's judgment/);

  const result = await agent.callTool({ name: "get_provision", arguments: { address: "huertos 6" } });
  const content = Array.isArray(result.content) ? result.content : [];
  const fetched = JSON.parse(String(content[0]?.text)) as {
    words: { words: string }[];
    lawyersAdditions: { statement: string; alsoRead: { address: string; heading: string; readerLink: string; reason: string }[] };
    textStatus: { comparedWithPageByTheLawyer: { on: string; ofTheseWords: boolean } | null };
  };
  assert.match(fetched.lawyersAdditions.statement, /the lawyer's own judgment, not the text of the law/);
  assert.deepEqual(fetched.lawyersAdditions.alsoRead, [
    {
      address: "huertos 4-A",
      heading: "Artículo 4-A",
      readerLink: `${new URL(tool.url).origin}/provision?identity=huertos%204-A%20from%20compilacion-2025&address=huertos%204-A`,
      reason: "El quórum decide si la revocación es válida.",
    },
  ]);
  assert.deepEqual(fetched.textStatus.comparedWithPageByTheLawyer, { on: todayHere(), ofTheseWords: true });
  assert.ok(!fetched.words.some((p) => p.words.includes("quórum decide")), "the reason is never among the provision's words");

  const other = await agent.callTool({ name: "get_provision", arguments: { address: "huertos 5" } });
  const otherContent = Array.isArray(other.content) ? other.content : [];
  const plain = JSON.parse(String(otherContent[0]?.text)) as { lawyersAdditions: { alsoRead: unknown[] } };
  assert.deepEqual(plain.lawyersAdditions.alsoRead, [], "a link shows only on the provision it starts from");
});

test("additions are shown apart from the provision's words, marked as the lawyer's, and never copied with the text", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "add-also-read"), { to: "4-A", reason: "El quórum decide si la revocación es válida." });

  const card = cardOf(await readerPage(tool), "huertos 6");
  assert.match(card, /<div\b[^>]*class="also-read addition"[^>]*data-whose="lawyer"/);
  assert.match(alsoReadOf(card), /^Also read your links, not the text/);
  const words = /<div class="text">([\s\S]*?)<\/div>/.exec(card)?.[1] ?? "";
  assert.ok(!visibleText(words).includes("El quórum decide"), "the reason is not among the words");
  await submit(tool, formOn(card, "record-comparison"));
  const copied = /<template class="copy-text-content">([\s\S]*?)<\/template>/.exec(cardOf(await readerPage(tool), "huertos 6"))?.[1] ?? "";
  assert.ok(copied.includes("Text status:"), "copy text is found");
  assert.ok(!unescapeHtml(copied).includes("El quórum decide"), "copy text carries the words, not the lawyer's links");
  assert.ok(!unescapeHtml(copied).includes("compared"), "nor the lawyer's comparison record");

  const css = await (await fetch(new URL("/reader.css", tool.url))).text();
  assert.match(css, /\.addition\b[^{]*\{[^}]*border/, "the stylesheet sets additions apart");
});

/** The also-read block of a rule group's heading, as visible text. */
function ruleGroupAlsoReadOf(html: string, address: string): string {
  const group = new RegExp(`<div\\b[^>]*data-rule-group="${address}"[^>]*>([\\s\\S]*?)<details class="add-also-read-form">`).exec(html)?.[1] ?? "";
  return visibleText(/class="also-read[^"]*"[^>]*>([\s\S]*)$/.exec(group)?.[1] ?? "");
}

test("a rule group takes also-read links too", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const group = new RegExp(`<div\\b[^>]*data-rule-group="riego 2"[^>]*>[\\s\\S]*?(?:<div class="(?:text|rule-group)|<article)`).exec(await readerPage(tool, "riego"))?.[0] ?? "";
  const response = await submit(tool, formOn(group, "add-also-read"), { to: "riego 4", reason: "Las sanciones por regar fuera de turno." });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/?body=riego#riego-2");
  const alsoRead = ruleGroupAlsoReadOf(await readerPage(tool, "riego"), "riego 2");
  assert.ok(alsoRead.includes("Norma 4") && alsoRead.includes("Las sanciones por regar fuera de turno."), alsoRead);
});

test("a link added in the file by hand with a field the tool does not know is reported, and the file is never rewritten without it", async (t) => {
  const library = await copyOfFixture();
  await mkdir(join(library, "additions"));
  const written = JSON.stringify({
    alsoRead: [
      {
        from: { identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" },
        to: { identity: "huertos 5 from compilacion-2025", addressAtTheTime: "huertos 5" },
        reason: "Los permisos.",
        note: "una nota que el formulario no conoce",
      },
    ],
  });
  await writeFile(join(library, "additions", "huertos.json"), written);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const page = await readerPage(tool);
  assert.match(visibleText(page), /Your additions file for this body of law could not be read: link 1 in "alsoRead" has a field the tool does not know: "note"\./);
  const response = await submit(tool, formOn(cardOf(page, "huertos 6"), "record-comparison"));
  assert.equal(response.status, 409);
  assert.equal(await readFile(join(library, "additions", "huertos.json"), "utf8"), written);
});

test("a file spoiled after the tool started is reported when a change is refused, and its old contents are no longer shown", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "add-also-read"), { to: "5", reason: "Los permisos." });
  await writeFile(join(library, "additions", "huertos.json"), "no es JSON");

  const response = await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "record-comparison"));
  assert.equal(response.status, 409);
  const page = await readerPage(tool);
  assert.match(visibleText(page), /Your additions file for this body of law could not be read: it is not JSON\./);
  assert.ok(!alsoReadOf(cardOf(page, "huertos 6")).includes("Los permisos."));
});

test("after a law renumbers provisions, each addition stays on its provision and the one that took over the old number has none", async (t) => {
  const library = await copyOfFixture();
  // Made through the Reader before Ley 7-2026 renumbered Norma 3 as Norma 4 and added a new Norma 3.
  await mkdir(join(library, "additions"));
  await writeFile(
    join(library, "additions", "riego.json"),
    JSON.stringify({
      alsoRead: [
        {
          from: { identity: "riego 3 from reglamento-2025", addressAtTheTime: "riego 3" },
          to: { identity: "riego 5 from reglamento-2025", addressAtTheTime: "riego 5" },
          reason: "La prueba de una excepción.",
        },
        {
          from: { identity: "riego 1 from reglamento-2025", addressAtTheTime: "riego 1" },
          to: { identity: "riego 3 from reglamento-2025", addressAtTheTime: "riego 3" },
          reason: "Las excepciones al alcance.",
        },
      ],
    }),
  );
  const before = await startTool(library);
  await submit(before, formOn(cardOf(await readerPage(before, "riego"), "riego 3"), "record-comparison"));
  await before.stop();
  await approveLaw7(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const page = await readerPage(tool, "riego");

  const moved = cardOf(page, "riego 4");
  assert.ok(alsoReadOf(moved).includes("La prueba de una excepción."), alsoReadOf(moved));
  assert.ok(statusOf(moved)?.detail.includes(`Compared with its page by you: ${todayHere()} I compared it`), "a renumbering leaves the words compared, so the comparison still holds");

  const newcomer = cardOf(page, "riego 3");
  assert.ok(!alsoReadOf(newcomer).includes("La prueba de una excepción."), alsoReadOf(newcomer));
  assert.ok(statusOf(newcomer)?.detail.includes("Compared with its page by you: No comparison is recorded."), statusOf(newcomer)?.detail);

  const scope = alsoReadOf(cardOf(page, "riego 1"));
  assert.ok(scope.includes("Norma 4 Las excepciones al alcance."), "a link to the renumbered provision names it by its number today");
  assert.match(cardOf(page, "riego 1"), /class="also-read[^"]*"[^>]*>[\s\S]*?href="#riego-4"/);
});

test("a comparison of words that a law has since replaced is shown as a comparison of earlier words, not of these", async (t) => {
  const library = await copyOfFixture();
  const before = await startTool(library);
  for (const address of ["huertos 6", "huertos 5"]) await submit(before, formOn(cardOf(await readerPage(before), address), "record-comparison"));
  await before.stop();
  // Ley 3-2026 replaces Artículo 6's words; the lawyer approves them, and the tool is started again.
  await approveLaw3(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const page = await readerPage(tool);

  const replaced = statusOf(cardOf(page, "huertos 6"))?.detail ?? "";
  assert.ok(
    replaced.replace(/ ;/g, ";").includes(`Compared with its page by you: not these words. You compared earlier words on ${todayHere()}; the words have changed since.`),
    replaced,
  );
  assert.ok(statusOf(cardOf(page, "huertos 5"))?.detail.includes(`Compared with its page by you: ${todayHere()} I compared it`), "words that did not change keep their comparison");

  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  const result = await agent.callTool({ name: "get_provision", arguments: { address: "huertos 6" } });
  const content = Array.isArray(result.content) ? result.content : [];
  const fetched = JSON.parse(String(content[0]?.text)) as { textStatus: { comparedWithPageByTheLawyer: unknown } };
  assert.deepEqual(fetched.textStatus.comparedWithPageByTheLawyer, { on: todayHere(), ofTheseWords: false });

  // Comparing the new words records them, and the comparison holds again.
  await submit(tool, formOn(cardOf(page, "huertos 6"), "record-comparison"));
  assert.ok(statusOf(cardOf(await readerPage(tool), "huertos 6"))?.detail.includes(`Compared with its page by you: ${todayHere()} I compared it`));
});

test("a comparison sent from a page that showed words a law has since replaced is refused, and nothing is recorded", async (t) => {
  const library = await copyOfFixture();
  const before = await startTool(library);
  // The lawyer's tab still shows the compilation's words for Artículo 6.
  const shown = formOn(cardOf(await readerPage(before), "huertos 6"), "record-comparison");
  await before.stop();
  // Ley 3-2026's wording is approved, and the tool is started again behind the open tab.
  await approveLaw3(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const response = await submit(tool, shown);
  assert.equal(response.status, 409);
  assert.match(visibleText(await response.text()), /The words have changed since this page showed them\. Read them again before recording a comparison\. Nothing was changed\./);
  assert.ok(statusOf(cardOf(await readerPage(tool), "huertos 6"))?.detail.includes("Compared with its page by you: No comparison is recorded."));
  await assert.rejects(readFile(join(library, "additions", "huertos.json")), "no comparison was written");

  const missing = new URLSearchParams(shown.fields);
  missing.delete("wordingFingerprint");
  const unnamed = await submit(tool, { action: shown.action, fields: missing });
  assert.equal(unnamed.status, 409, "a comparison that does not name the words shown is refused too");
});

test("a link added from a page shown before a renumbering is refused, so a reused number never gets the link", async (t) => {
  const library = await copyOfFixture();
  const before = await startTool(library);
  // The lawyer's tab shows Norma 3 as the exceptions, before Ley 7-2026 moves them to Norma 4 and gives the number 3 to a new provision.
  const shown = formOn(cardOf(await readerPage(before, "riego"), "riego 1"), "add-also-read");
  await before.stop();
  await approveLaw7(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const response = await submit(tool, shown, { to: "riego 3", reason: "Las excepciones al alcance." });
  assert.equal(response.status, 409);
  assert.match(
    visibleText(await response.text()),
    /The Library's numbering has changed since this page showed it: a law renumbered provisions\. Read the page again and add the link from there\. Nothing was changed\./,
  );
  await assert.rejects(readFile(join(library, "additions", "riego.json")), "no link was written");

  const missing = new URLSearchParams(shown.fields);
  missing.delete("numbering");
  const unnamed = await submit(tool, { action: shown.action, fields: missing }, { to: "riego 4", reason: "Las excepciones al alcance." });
  assert.equal(unnamed.status, 409, "a link that does not name the numbering the page showed is refused too");

  // From the page as it is now, the same link goes where the lawyer means.
  const added = await submit(tool, formOn(cardOf(await readerPage(tool, "riego"), "riego 1"), "add-also-read"), { to: "riego 4", reason: "Las excepciones al alcance." });
  assert.equal(added.status, 303);
});

test("two copies of the tool serving the same Library at once both keep every link they report as added", async (t) => {
  const library = await copyOfFixture();
  const [first, second] = await Promise.all([startTool(library), startTool(library)]);
  t.after(() => Promise.all([first.stop(), second.stop()]).then(() => undefined));

  const numbers = ["1", "2", "3", "4", "4-A", "5", "6"];
  const pages = { first: await readerPage(first), second: await readerPage(second) };
  const sent = numbers.flatMap((number) => [
    { tool: first, page: pages.first, number, to: "riego 1" },
    { tool: first, page: pages.first, number, to: "riego 4" },
    { tool: second, page: pages.second, number, to: "riego 5" },
    { tool: second, page: pages.second, number, to: "riego 2" },
  ]);
  const responses = await Promise.all(
    sent.map(({ tool, page, number, to }) => submit(tool, formOn(cardOf(page, `huertos ${number}`), "add-also-read"), { to, reason: `De ${number} a ${to}.` })),
  );
  assert.deepEqual(responses.map((r) => r.status), sent.map(() => 303), "every link is reported as added");

  const stored = JSON.parse(await readFile(join(library, "additions", "huertos.json"), "utf8")) as { alsoRead: { reason: string }[] };
  assert.deepEqual(stored.alsoRead.map((l) => l.reason).sort(), sent.map(({ number, to }) => `De ${number} a ${to}.`).sort(), "and every link is in the file");
});

test("a lock left by a copy of the tool that has ended does not stop the lawyer's change", async (t) => {
  const library = await copyOfFixture();
  // A process that has ended, as a copy of the tool that stopped while it held the lock.
  const ended = spawn(process.execPath, ["-e", ""]);
  await new Promise((resolve) => ended.once("exit", resolve));
  await mkdir(join(library, "additions"));
  // Its lock names it as the tool writes one: its pid, when it started and its pid namespace, here this one's.
  // Only Linux has pid namespaces; elsewhere the tool writes none, and neither does this lock.
  const pidNamespace = await readlink("/proc/self/ns/pid").catch(() => undefined);
  await writeFile(join(library, "additions", "huertos.json.lock"), JSON.stringify({ pid: ended.pid, startTime: "1", pidNamespace }));
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const response = await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "add-also-read"), { to: "5", reason: "Los permisos." });
  assert.equal(response.status, 303);
  assert.ok(alsoReadOf(cardOf(await readerPage(tool), "huertos 6")).includes("Los permisos."));
  await assert.rejects(readFile(join(library, "additions", "huertos.json.lock")), "the lock is released");
});

test("a lock held by a copy of the tool in another pid namespace is waited on, not taken, even when its pid is free here", async (t) => {
  const library = await copyOfFixture();
  // A pid no process has here, as a copy of the tool in another sandbox may hold: there it is a running process.
  const ended = spawn(process.execPath, ["-e", ""]);
  await new Promise((resolve) => ended.once("exit", resolve));
  await mkdir(join(library, "additions"));
  const lockPath = join(library, "additions", "huertos.json.lock");
  await writeFile(lockPath, JSON.stringify({ pid: ended.pid, startTime: "1", pidNamespace: "pid:[1]" }));
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const submitting = submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "add-also-read"), { to: "5", reason: "Los permisos." });
  const settled = await Promise.race([submitting.then(() => "answered"), new Promise((resolve) => setTimeout(() => resolve("waiting"), 300))]);
  assert.equal(settled, "waiting", "the change waits for the other copy");
  await rm(lockPath);
  assert.equal((await submitting).status, 303, "and is made once that copy lets the lock go");
});

test("a copy of the tool in another pid namespace with the same pid does not disturb this one's taking of a lock", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  // What such a copy, with this pid, would have written as it takes the lock, or a link put there: either is left alone.
  await mkdir(join(library, "additions"), { recursive: true });
  const theirs = join(library, "additions", `huertos.json.lock.${tool.pid}.taking`);
  const elsewhere = join(library, "not-a-lock.txt");
  await writeFile(elsewhere, "Not the tool's.\n");
  await symlink(elsewhere, theirs);

  const response = await submit(tool, formOn(cardOf(await readerPage(tool), "huertos 6"), "add-also-read"), { to: "5", reason: "Los permisos." });
  assert.equal(response.status, 303);
  assert.equal(await readFile(theirs, "utf8"), "Not the tool's.\n", "the other copy's file is still there, and what it points to is as it was");
});

test("a lock an older version left, naming only a pid, is not taken over, and the lawyer is told how to clear it", async (t) => {
  const library = await copyOfFixture();
  // Such a lock cannot say which pid namespace it came from, so even a pid that has ended here proves nothing.
  const ended = spawn(process.execPath, ["-e", ""]);
  await new Promise((resolve) => ended.once("exit", resolve));
  await mkdir(join(library, "additions"));
  const lockPath = join(library, "additions", "huertos.json.lock");
  await writeFile(lockPath, String(ended.pid));
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const form = formOn(cardOf(await readerPage(tool), "huertos 6"), "add-also-read");
  const refused = await submit(tool, form, { to: "5", reason: "Los permisos." });
  assert.equal(refused.status, 503);
  assert.ok(visibleText(await refused.text()).includes(`If no other copy of the tool is running, the lock was left by one that stopped: delete ${lockPath} and try again.`));
  await rm(lockPath);
  assert.equal((await submit(tool, form, { to: "5", reason: "Los permisos." })).status, 303, "once it is deleted, the change is made");
});
