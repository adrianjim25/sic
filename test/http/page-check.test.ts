// Test place two: the page check on a definition's review page (issue #89).
// OCR reads every page of the base PDF, and each page where it sees wording
// the page's reading does not have at that place is flagged, shown whole
// beside its reading, and marked by the lawyer once compared. The base PDFs
// are drawn by test/fixtures/drawn-pdf.ts, with lines printed as a picture or
// as shapes that no text reading sees. Expected values are written by hand
// from the lines each test draws.

import { test } from "node:test";
import assert from "node:assert/strict";

import { createHash } from "node:crypto";
import { access, chmod, cp, mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { drawnPdf, type DrawnLine } from "../fixtures/drawn-pdf.ts";
import { signRegisterWithTestPassphrase, signWithTestPassphrase, TEST_PASSPHRASE } from "../fixtures/passphrase.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";
import { changeDefinition, copyWithUnregisteredPlazas } from "../fixtures/trial.ts";
import { visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const REVIEW = (shortName: string) => `/definition-review/${shortName}`;
/** How long a test waits for the page check of a few pages to finish. */
const CHECK_LIMIT_MS = 90_000;

const HEADER = "Reglamento de Plazas";
const headerRule = (definition: Record<string, unknown>) => {
  definition.exclusions = [{ name: "Running header", line: "^Reglamento de Plazas$" }];
};

/** Plazas' three pages, each under its running header, with `added` drawn at the foot of page 2 after a blank line. */
function plazasWith(added: DrawnLine[]): DrawnLine[][] {
  return [
    [HEADER, "Artículo 1. Alcance.", "Este Reglamento rige las plazas de Villa Inventada."],
    [HEADER, "Artículo 2. Horario.", "Las plazas abren a las seis de la mañana.", "", ...added],
    [HEADER, "Artículo 3. Fiestas.", "En días de fiesta las plazas cierran a la medianoche."],
  ];
}

/** The page check's part of a page, or "" when it has none. */
function pageCheckOf(html: string): string {
  return /<section\b[^>]*class="page-check"[^>]*>[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
}

/** The checklist at the top of a review page, or "" when it has none. */
function checklistOf(html: string): string {
  return /<section\b[^>]*class="checklist"[^>]*>[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
}

/** Opens the review page, then follows the page check's progress, as the page does, until it is no longer running. */
async function finishedPageCheck(tool: RunningTool, shortName: string): Promise<{ first: string; section: string }> {
  const first = await (await fetch(new URL(REVIEW(shortName), tool.url))).text();
  let section = pageCheckOf(first);
  const until = Date.now() + CHECK_LIMIT_MS;
  while (/\bdata-running\b/.test(section)) {
    if (Date.now() > until) throw new Error(`the page check did not finish within ${CHECK_LIMIT_MS} ms:\n${section}`);
    const progress = /\bdata-progress="([^"]*)"/.exec(section)?.[1];
    assert.ok(progress, "a running page check says where its progress is read");
    await new Promise((resolve) => setTimeout(resolve, 250));
    section = await (await fetch(new URL(progress.replace(/&amp;/g, "&"), tool.url))).text();
  }
  return { first, section };
}

interface FlaggedPage {
  page: number;
  /** OCR's words marked as not found in the reading, each as printed. */
  unfound: string[];
  reading: string;
  machineRead: string;
  image?: string;
  compared: boolean;
}

/** Each flagged page the page check shows, in order. */
function flaggedPages(section: string): FlaggedPage[] {
  return [...section.matchAll(/<article\b([^>]*class="flagged-page"[^>]*)>([\s\S]*?)<\/article>/g)].map(([, attributes, inside]) => {
    const image = /<img\b[^>]*src="([^"]*)"/.exec(inside)?.[1];
    return {
      page: Number(/data-page="(\d+)"/.exec(attributes)?.[1]),
      unfound: [...inside.matchAll(/<mark class="unfound">([\s\S]*?)<\/mark>/g)].map((m) => visibleText(m[1])),
      reading: visibleText(/<pre class="reading">([\s\S]*?)<\/pre>/.exec(inside)?.[1] ?? ""),
      machineRead: visibleText(/<div class="machine-read">([\s\S]*?)<\/div>/.exec(inside)?.[1] ?? ""),
      ...(image ? { image: image.replace(/&amp;/g, "&") } : {}),
      compared: /\bdata-compared\b/.test(attributes),
    };
  });
}

test("a page that carries a scanned paragraph under a running header that is real text passes the trial build, and the page check flags it", async (t) => {
  const pdf = await drawnPdf(plazasWith([{ image: "Las zarzamoras crecen junto a la fuente mayor de la plaza." }]));
  const tool = await startTool(await copyWithUnregisteredPlazas(pdf, { definition: headerRule }));
  t.after(() => tool.stop());

  const { first, section } = await finishedPageCheck(tool, "plazas");

  assert.match(visibleText(first), /Trial build Passed/);
  assert.match(visibleText(pageCheckOf(first)), /Page check: 0 of 3 pages read\./);
  assert.match(visibleText(section), /Page check: finished\. 3 pages read; 1 flagged\./);
  const flagged = flaggedPages(section);
  assert.deepEqual(
    flagged.map(({ page }) => page),
    [2],
  );
  const [page] = flagged;
  // The paragraph is the last thing on the page, so none of its letters has a match after the reading's last words.
  assert.deepEqual(page.unfound, ["Las", "zarzamoras", "crecen", "junto", "a", "la", "fuente", "mayor", "de", "la", "plaza."]);
  assert.ok(page.reading.includes("Las plazas abren a las seis de la mañana."), page.reading);
  assert.ok(!page.reading.includes("zarzamoras"), "the reading does not have the scanned paragraph");
  assert.ok(page.machineRead.includes("Las zarzamoras crecen junto a la fuente mayor de la plaza."), page.machineRead);
  assert.ok(page.image, "the flagged page is shown whole");
  const image = await fetch(new URL(page.image, tool.url));
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.equal(page.compared, false);
});

test("a page with lettering drawn as shapes beside ordinary text passes the trial build, and the page check flags it", async (t) => {
  const pdf = await drawnPdf(plazasWith(["Se reclama ante la Junta de Plazas.", { shapes: "PLAZO DE TREINTA DÍAS PARA RECLAMAR" }]));
  const tool = await startTool(await copyWithUnregisteredPlazas(pdf, { definition: headerRule }));
  t.after(() => tool.stop());

  const { first, section } = await finishedPageCheck(tool, "plazas");

  assert.match(visibleText(first), /Trial build Passed/);
  const flagged = flaggedPages(section);
  assert.deepEqual(
    flagged.map(({ page }) => page),
    [2],
  );
  assert.deepEqual(flagged[0].unfound, ["PLAZO", "DE", "TREINTA", "DÍAS", "PARA", "RECLAMAR"]);
});

test("a page whose reading has everything OCR sees, though OCR runs two words together and adds a single character, is not flagged", async (t) => {
  // Printed with "plazasde" run together, and a lone "2" in the gap after the sentence, as OCR reads a page of the
  // Rules: the reading has the words apart and no "2".
  const pdf = await drawnPdf(
    plazasWith([
      { image: "Las plazasde Villa Inventada cierran los lunes.", reads: "Las plazas de Villa Inventada cierran los lunes." },
      { image: "Se resolverá conforme al Artículo 3.        2", reads: "Se resolverá conforme al Artículo 3." },
    ]),
  );
  const tool = await startTool(await copyWithUnregisteredPlazas(pdf, { definition: headerRule }));
  t.after(() => tool.stop());

  const { section } = await finishedPageCheck(tool, "plazas");

  assert.match(visibleText(section), /Page check: finished\. 3 pages read; none flagged\./);
  assert.deepEqual(flaggedPages(section), []);
});

/** The page check of plazas with `added` at the foot of page 2, finished: its flagged pages. */
async function flaggedWith(t: { after(fn: () => Promise<void>): void }, added: DrawnLine[]): Promise<FlaggedPage[]> {
  const tool = await startTool(await copyWithUnregisteredPlazas(await drawnPdf(plazasWith(added)), { definition: headerRule }));
  t.after(() => tool.stop());
  return flaggedPages((await finishedPageCheck(tool, "plazas")).section);
}

test("a reading that lacks the \"no\" in \"el tribunal no podrá\" is flagged at that place", async (t) => {
  const flagged = await flaggedWith(t, [{ image: "Pasado el plazo, el tribunal no podrá extenderlo.", reads: "Pasado el plazo, el tribunal podrá extenderlo." }]);

  assert.deepEqual(
    flagged.map(({ page, unfound }) => [page, unfound]),
    [[2, ["no"]]],
  );
});

test("a reading that lacks a deadline's number is flagged at that place", async (t) => {
  const flagged = await flaggedWith(t, [{ image: "La parte contestará dentro de 30 días.", reads: "La parte contestará dentro de días." }]);

  assert.deepEqual(
    flagged.map(({ page, unfound }) => [page, unfound]),
    [[2, ["30"]]],
  );
});

test("a reading that lacks one of two occurrences of the same phrase on the page is flagged at that place", async (t) => {
  const flagged = await flaggedWith(t, [
    "Las plazas cierran en días de fiesta.",
    { image: "Las plazas cierran en días de fiesta.", reads: "" },
    "Nadie vende en ellas sin permiso.",
  ]);

  assert.deepEqual(
    flagged.map(({ page }) => page),
    [2],
  );
  // Either occurrence may be the one lined up with the reading; the other's words are marked.
  assert.deepEqual(flagged[0].unfound, ["Las", "plazas", "cierran", "en", "días", "de", "fiesta."]);
});

test("two single characters the reading lacks, apart but within 20 characters of each other, are flagged, as when the alignment splits a missing \"36\"", async (t) => {
  // The reading lacks the "3" and the "6", each alone, with matched letters between them.
  const flagged = await flaggedWith(t, [{ image: "Se abren entre el día 3 y el día 6 del mes.", reads: "Se abren entre el día y el día del mes." }]);

  assert.deepEqual(
    flagged.map(({ page, unfound }) => [page, unfound]),
    [[2, ["3", "6"]]],
  );
});

test("a page ending \"Se resolverá conforme a la Regla 36.\" over the page number \"6\", whose reading lacks the \"36\", is flagged", async (t) => {
  // The page number stands centred a line below, where OCR reads it. (Far down the page, OCR drops a lone "6"; then
  // the reading's "6" can take the "6" of "36", leaving one lone "3", which no rule of two characters flags.)
  const flagged = await flaggedWith(t, [{ image: "Se resolverá conforme a la Regla 36.", reads: "Se resolverá conforme a la Regla." }, "", `${" ".repeat(50)}6`]);

  assert.deepEqual(
    flagged.map(({ page }) => page),
    [2],
  );
  assert.ok(flagged[0].unfound.includes("36."), flagged[0].unfound.join(" "));
});

const FROM_THE_READER = (url: string) => ({ origin: new URL(url).origin, "sec-fetch-site": "same-origin", "content-type": "application/x-www-form-urlencoded" });

/** Sends a flagged page's form, as the button on it does, and gives the answer. */
async function markCompared(tool: RunningTool, section: string, page: number, headers: Record<string, string> = FROM_THE_READER(tool.url)): Promise<Response> {
  const form = new RegExp(`<form\\b[^>]*action="([^"]*)"[^>]*>(?:(?!</form>)[\\s\\S])*name="page" value="${page}"[\\s\\S]*?</form>`).exec(section);
  assert.ok(form, `page ${page} has a form to mark it as compared`);
  const fields = new URLSearchParams([...form[0].matchAll(/<input\b[^>]*name="([^"]*)"[^>]*value="([^"]*)"/g)].map(([, name, value]) => [name, value]));
  return fetch(new URL(form[1], tool.url), { method: "POST", headers, body: fields.toString(), redirect: "manual" });
}

const SCANNED = { image: "Las zarzamoras crecen junto a la fuente mayor de la plaza." };

test("a flagged page can be marked as compared, and a mark made on another base PDF does not count", async (t) => {
  const library = await copyWithUnregisteredPlazas(await drawnPdf(plazasWith([SCANNED])), { definition: headerRule });
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { section } = await finishedPageCheck(tool, "plazas");
  assert.match(visibleText(section), /1 flagged page is still to be compared\./);
  // The checklist counts the flagged pages as the page check does, and the register cannot be signed yet.
  const before = checklistOf(await (await fetch(new URL(REVIEW("plazas"), tool.url))).text());
  assert.match(visibleText(before), /○ Pages to compare: 0 of 1 done\.\s+Page 2\s+○ Sign the amendment register, once the steps above are done\./);
  assert.match(before, /<a href="#page-check-2">Page 2<\/a>/);

  // A write from anywhere but the Reader's own pages marks nothing.
  assert.equal((await markCompared(tool, section, 2, { "content-type": "application/x-www-form-urlencoded" })).status, 403);
  const marked = await markCompared(tool, section, 2);

  assert.equal(marked.status, 303);
  assert.equal(marked.headers.get("location"), "/definition-review/plazas#page-check-2");
  const after = (await finishedPageCheck(tool, "plazas")).section;
  assert.deepEqual(
    flaggedPages(after).map(({ page, compared }) => [page, compared]),
    [[2, true]],
  );
  assert.match(visibleText(after), /Every flagged page has been compared\./);
  const ready = checklistOf(await (await fetch(new URL(REVIEW("plazas"), tool.url))).text());
  assert.match(visibleText(ready), /✓ Pages to compare: 1 of 1 done\.\s+Page 2\s*, compared\s+○ Sign the amendment register with your passphrase\./);
  assert.match(ready, /<a href="#signing">Sign the amendment register<\/a>/);

  // A new compilation, signed, with the same scanned paragraph on page 2.
  const baseText = join(library, "bodies", "plazas", "texto.pdf");
  const pages = plazasWith([SCANNED]);
  pages[2].push("Nadie vende en ellas sin permiso.");
  await writeFile(baseText, await drawnPdf(pages));
  await signWithTestPassphrase(library, baseText);
  const again = (await finishedPageCheck(tool, "plazas")).section;

  assert.deepEqual(
    flaggedPages(again).map(({ page, compared }) => [page, compared]),
    [[2, false]],
  );
  assert.match(visibleText(again), /1 flagged page is still to be compared\./);
  // The earlier PDF's form marks nothing now.
  assert.equal((await markCompared(tool, section, 2)).status, 409);
});

test("marks made on a flagged page survive a restart; marks saved for another base PDF fingerprint are ignored (issue #191, 2b)", async (t) => {
  const library = await copyWithUnregisteredPlazas(await drawnPdf(plazasWith([SCANNED])), { definition: headerRule });
  const first = await startTool(library);
  t.after(() => first.stop());
  const { section } = await finishedPageCheck(first, "plazas");
  assert.equal((await markCompared(first, section, 2)).status, 303);
  await first.stop();

  // Kept in a folder git ignores, one file for this PDF's fingerprint.
  const marks = await readdir(join(library, ".page-marks"));
  assert.equal(marks.length, 1);
  assert.ok((await readFile(new URL("../../.gitignore", import.meta.url), "utf8")).split("\n").includes(".page-marks/"));

  const second = await startTool(library);
  t.after(() => second.stop());
  const restored = (await finishedPageCheck(second, "plazas")).section;
  assert.match(visibleText(restored), /Page 2 Marked earlier, not yet counted/, "the mark survives the restart, shown as made earlier");
  assert.equal((await keepEarlier(second, restored)).status, 303);
  const kept = (await finishedPageCheck(second, "plazas")).section;
  assert.deepEqual(flaggedPages(kept).map(({ page, compared }) => [page, compared]), [[2, true]], "kept, it counts");
  assert.match(visibleText(kept), /Every flagged page has been compared\./);
  await second.stop();

  // A new compilation, signed: the earlier PDF's marks are not its own, nor is a file under its name that names another fingerprint.
  const baseText = join(library, "bodies", "plazas", "texto.pdf");
  const pages = plazasWith([SCANNED]);
  pages[2].push("Nadie vende en ellas sin permiso.");
  const bytes = await drawnPdf(pages);
  await writeFile(baseText, bytes);
  await signWithTestPassphrase(library, baseText);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  await writeFile(join(library, ".page-marks", `${sha256}.json`), JSON.stringify({ sha256: marks[0].replace(".json", ""), compared: [2] }));
  const third = await startTool(library);
  t.after(() => third.stop());
  const fresh = (await finishedPageCheck(third, "plazas")).section;
  assert.deepEqual(flaggedPages(fresh).map(({ page, compared }) => [page, compared]), [[2, false]], "no mark counts for another PDF");
  assert.match(visibleText(fresh), /1 flagged page is still to be compared\./);
});

/** Presses "Keep the pages I compared earlier" in a finished page check. */
async function keepEarlier(tool: RunningTool, section: string): Promise<Response> {
  const form = /<form\b[^>]*action="([^"]*\/keep-earlier)"[^>]*>([\s\S]*?)<\/form>/.exec(section);
  assert.ok(form, `the page check offers to keep the marks made earlier:\n${section}`);
  const fields = new URLSearchParams([...form[2].matchAll(/<input\b[^>]*name="([^"]*)"[^>]*value="([^"]*)"/g)].map(([, name, value]) => [name, value]));
  return fetch(new URL(form[1], tool.url), { method: "POST", headers: FROM_THE_READER(tool.url), body: fields.toString(), redirect: "manual" });
}

/** Signs the register with the review page's form and the test passphrase, and gives the answer. */
async function signOnPage(tool: RunningTool): Promise<Response> {
  const form = /<form\b[^>]*class="sign"[^>]*action="([^"]*)"[^>]*>([\s\S]*?)<\/form>/.exec(await (await fetch(new URL(REVIEW("plazas"), tool.url))).text());
  assert.ok(form, "the review page has a form to sign the register");
  const fields = new URLSearchParams([...form[2].matchAll(/<input\b[^>]*type="hidden"[^>]*name="([^"]*)"[^>]*value="([^"]*)"/g)].map(([, name, value]) => [name, value]));
  fields.append("passphrase", TEST_PASSPHRASE);
  return fetch(new URL(form[1], tool.url), { method: "POST", headers: FROM_THE_READER(tool.url), body: fields.toString(), redirect: "manual" });
}

test("a marks file written for the right PDF does not let a signing through until the lawyer keeps its marks on the page; marks made in this run count at once", async (t) => {
  const library = await copyWithUnregisteredPlazas(await drawnPdf(plazasWith([SCANNED])), { definition: headerRule });
  // Written by anything on this computer, with the PDF's public fingerprint and the flagged page.
  const sha256 = createHash("sha256").update(await readFile(join(library, "bodies", "plazas", "texto.pdf"))).digest("hex");
  await mkdir(join(library, ".page-marks"));
  await writeFile(join(library, ".page-marks", `${sha256}.json`), JSON.stringify({ sha256, compared: [1, 2, 3] }));
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { section } = await finishedPageCheck(tool, "plazas");
  assert.deepEqual(flaggedPages(section).map(({ page, compared }) => [page, compared]), [[2, false]], "a mark read from the file is not counted");
  assert.match(visibleText(section), /Page 2 was marked as compared before the tool last started\. That mark is not counted until you keep it\./);
  const page = await (await fetch(new URL(REVIEW("plazas"), tool.url))).text();
  assert.match(visibleText(/<section class="signing"[\s\S]*?<\/section>/.exec(page)?.[0] ?? ""), /1 page marked as compared before the tool last started is not counted yet/);

  const refused = await signOnPage(tool);
  assert.equal(refused.status, 409);
  assert.match(visibleText(await refused.text()), /Flagged page 2 was marked as compared before the tool last started, and is not counted until you keep it on the page check\./);
  assert.equal(await readFile(join(library, "registers", "plazas.json"), "utf8").catch(() => undefined), undefined, "nothing was signed");

  assert.equal((await keepEarlier(tool, section)).status, 303);
  assert.deepEqual(flaggedPages((await finishedPageCheck(tool, "plazas")).section).map(({ page, compared }) => [page, compared]), [[2, true]]);
  assert.equal((await signOnPage(tool)).status, 200, "kept by the lawyer, the mark counts");
});

test("a mark made in this run of the tool counts toward signing at once", async (t) => {
  const library = await copyWithUnregisteredPlazas(await drawnPdf(plazasWith([SCANNED])), { definition: headerRule });
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { section } = await finishedPageCheck(tool, "plazas");
  assert.equal((await markCompared(tool, section, 2)).status, 303);
  assert.equal((await signOnPage(tool)).status, 200);
});

/** Every file under a folder, by its path, with its contents read as text. */
async function filesIn(folder: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) files.set(join(entry.parentPath, entry.name), await readFile(join(entry.parentPath, entry.name), "latin1"));
  }
  return files;
}

test("the page check's words appear in no agent answer, in no record the build writes, in no file, and in no provision", async (t) => {
  // Plazas is served under a signed register, and is still offered for review.
  const library = await copyWithUnregisteredPlazas(await drawnPdf(plazasWith([SCANNED])), { definition: headerRule });
  await signRegisterWithTestPassphrase(library, "plazas");
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { section } = await finishedPageCheck(tool, "plazas");
  assert.ok(flaggedPages(section)[0]?.machineRead.includes("zarzamoras"), "OCR read the scanned paragraph");

  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  t.after(() => agent.close());
  const answer = async (name: string, args: Record<string, string>) => JSON.stringify(await agent.callTool({ name, arguments: args }));

  // Plazas' own words are found, so the searches reach it.
  assert.match(await answer("search", { words: "abren a las seis", body_of_law: "plazas" }), /plazas 2/);
  // The answer repeats the words searched for, and finds nothing.
  assert.match(await answer("search", { words: "zarzamoras" }), /Nothing was found for “zarzamoras”/);
  assert.doesNotMatch(await answer("get_provision", { address: "plazas 2" }), /zarzamoras/i);
  assert.match(await (await fetch(new URL("/?body=plazas", tool.url))).text(), /abren a las seis/);
  assert.doesNotMatch(await (await fetch(new URL("/?body=plazas", tool.url))).text(), /zarzamoras/i);
  assert.doesNotMatch(visibleText(await (await fetch(new URL("/search?q=zarzamoras", tool.url))).text()), /plazas 2/);
  for (const [path, contents] of await filesIn(library)) assert.doesNotMatch(contents, /zarzamora/i, path);
});

/** A folder for the tool's PATH holding poppler's programs and no Tesseract, and, when `tesseract` is given, a Tesseract that lists those languages. */
async function pathWithout(tesseract?: { languages: string[] }): Promise<string> {
  const folder = await temporaryFolder();
  for (const program of ["pdftotext", "pdftoppm", "pdfinfo"]) {
    const found = await firstOnPath(program);
    assert.ok(found, `${program} is installed`);
    await symlink(found, join(folder, program));
  }
  if (tesseract) {
    const script = join(folder, "tesseract");
    await writeFile(script, `#!/bin/sh\necho 'List of available languages in "/nowhere/" (${tesseract.languages.length}):'\n${tesseract.languages.map((l) => `echo ${l}`).join("\n")}\n`);
    await chmod(script, 0o755);
  }
  return folder;
}

async function firstOnPath(program: string): Promise<string | undefined> {
  for (const folder of (process.env.PATH ?? "").split(delimiter)) {
    const path = join(folder, program);
    try {
      await access(path);
      return path;
    } catch {}
  }
  return undefined;
}

for (const { missing, tesseract, says, english } of [
  { missing: "Tesseract", tesseract: undefined, says: /The page check needs Tesseract, which was not found\. Install it with its Spanish data: on Arch, tesseract and tesseract-data-spa; on Debian or Ubuntu, tesseract-ocr and tesseract-ocr-spa\./ },
  { missing: "Tesseract's Spanish data", tesseract: { languages: ["eng", "osd"] }, says: /The page check needs Tesseract's Spanish data, which was not found: .* on Arch, tesseract-data-spa; on Debian or Ubuntu, tesseract-ocr-spa\./ },
  // A base text whose official language is English is read with Tesseract's English data (issue #152).
  { missing: "Tesseract's English data (for an English base text)", tesseract: { languages: ["spa", "osd"] }, english: true, says: /The page check needs Tesseract's English data, which was not found: Tesseract lists no "eng" language\. .* on Arch, tesseract-data-eng; on Debian or Ubuntu, tesseract-ocr-eng\./ },
]) {
  test(`with ${missing} missing, the review page says so plainly and the rest of the Reader keeps serving`, async (t) => {
    const definition = (d: Record<string, unknown>) => {
      headerRule(d);
      if (english) (d.baseText as Record<string, unknown>).language = "en";
    };
    const library = await copyWithUnregisteredPlazas(await drawnPdf(plazasWith([SCANNED])), { definition });
    const tool = await startTool(library, { env: { PATH: await pathWithout(tesseract) } });
    t.after(() => tool.stop());

    const review = await fetch(new URL(REVIEW("plazas"), tool.url));

    assert.equal(review.status, 200);
    const html = await review.text();
    assert.match(visibleText(pageCheckOf(html)), says);
    assert.doesNotMatch(pageCheckOf(html), /data-running/);
    assert.match(visibleText(html), /Trial build Passed/);
    const reader = await fetch(new URL("/", tool.url));
    assert.equal(reader.status, 200);
    assert.match(await reader.text(), /class="provision/);
  });
}

// Issue #195, slice A: the page check asks the lawyer to compare only pages whose words can be in the Library, and a
// flagged page can be marked as not matching.

/** Plazas over four pages: the scanned paragraph at the foot of Artículo 1's page, and page 2 a table of contents drawn as a picture. */
function plazasWithContents(): DrawnLine[][] {
  return [
    [HEADER, "Artículo 1. Alcance.", "Este Reglamento rige las plazas de Villa Inventada.", "", SCANNED],
    [HEADER, { image: "Índice. Artículo 1, Alcance. Artículo 2, Horario. Artículo 3, Fiestas." }],
    [HEADER, "Artículo 2. Horario.", "Las plazas abren a las seis de la mañana."],
    [HEADER, "Artículo 3. Fiestas.", "En días de fiesta las plazas cierran a la medianoche."],
  ];
}

/** The contents page, set aside whole: an exclusion with pages and neither a line nor a "from". */
const CONTENTS = { name: "Table of contents", pages: { first: 2, last: 2 } };

/** The running header, and the rules given, set aside. */
const headerAnd =
  (exclusions: Record<string, unknown>[], frontMatter: Record<string, unknown>[] = []) =>
  (definition: Record<string, unknown>) => {
    definition.exclusions = [{ name: "Running header", line: "^Reglamento de Plazas$" }, ...exclusions];
    definition.frontMatter = frontMatter;
  };

/** The fold of flagged pages set aside whole, or "" when the page check shows none. */
function setAsideWholeOf(section: string): string {
  return /<details class="set-aside-whole">[\s\S]*?<\/details>\s*<\/details>/.exec(section)?.[0] ?? "";
}

/** The page check once finished, as the review page shows it when opened again, as its script does: only that page's trial build says which pages are set aside whole. */
async function reopenedPageCheck(tool: RunningTool): Promise<{ first: string; section: string }> {
  const { first } = await finishedPageCheck(tool, "plazas");
  return { first, section: pageCheckOf(await (await fetch(new URL(REVIEW("plazas"), tool.url))).text()) };
}

/** Sends a form of the page check to `action`, as its button does, and gives the answer. */
async function pressOnPage(tool: RunningTool, action: string, fields: Record<string, string>): Promise<Response> {
  return fetch(new URL(`${REVIEW("plazas")}/page-check/${action}`, tool.url), { method: "POST", headers: FROM_THE_READER(tool.url), body: new URLSearchParams(fields).toString(), redirect: "manual" });
}

/** The base PDF's fingerprint, as the page check's forms send it. */
function shownPdf(section: string): string {
  const pdf = /name="pdf" value="([0-9a-f]{64})"/.exec(section)?.[1];
  assert.ok(pdf, "the page check's forms name the base PDF");
  return pdf;
}

test("a flagged page an exclusion rule sets aside whole is shown apart with its image, is not to compare, and signing is accepted once the other flagged pages are marked", async (t) => {
  const tool = await startTool(await copyWithUnregisteredPlazas(await drawnPdf(plazasWithContents()), { definition: headerAnd([CONTENTS]) }));
  t.after(() => tool.stop());

  const { first, section } = await reopenedPageCheck(tool);

  assert.match(visibleText(first), /Trial build Passed/);
  assert.match(visibleText(section), /Page check: finished\. 4 pages read; 2 flagged, 1 to compare\./);
  assert.deepEqual(flaggedPages(section).map(({ page }) => page), [1]);
  assert.match(visibleText(section), /1 flagged page is still to be compared\./);
  const apart = setAsideWholeOf(section);
  assert.match(visibleText(apart), /1 flagged page is set aside whole by the definition, and not compared/);
  assert.match(visibleText(apart), /Page 2 is set aside whole by “Table of contents”\. Nothing on it is served, so it is not compared\./);
  assert.doesNotMatch(apart, /<form\b/, "a page set aside whole asks nothing of the lawyer");
  const image = /<details class="set-aside-page" data-page="2">[\s\S]*?<img\b[^>]*src="([^"]*)"/.exec(apart)?.[1];
  assert.ok(image, "the page set aside whole is shown");
  assert.equal((await fetch(new URL(image.replace(/&amp;/g, "&"), tool.url))).headers.get("content-type"), "image/png");
  const checklist = checklistOf(await (await fetch(new URL(REVIEW("plazas"), tool.url))).text());
  assert.match(visibleText(checklist), /○ Pages to compare: 0 of 1 done\.\s+Page 1\s+○/);

  const refused = await signOnPage(tool);
  assert.equal(refused.status, 409);
  assert.match(visibleText(await refused.text()), /Flagged page 1 is still to be compared\./);
  assert.equal((await markCompared(tool, section, 1)).status, 303);
  assert.equal((await signOnPage(tool)).status, 200, "the page set aside whole does not block signing");
});

for (const { setAside, definition, label } of [
  { setAside: "by a rule that names a line", definition: headerAnd([{ ...CONTENTS, line: "Índice" }]) },
  { setAside: "as front matter", definition: headerAnd([], [CONTENTS]) },
  // A range given by its pages and "until" may end before its last page does, so it never sets a page aside whole.
  {
    setAside: "by a range rule with \"until\"",
    definition: (definition: Record<string, unknown>) => {
      headerAnd([])(definition);
      definition.exclusions = [{ ...CONTENTS, pages: { first: 2, last: 3 }, until: "^Reglamento de Plazas$" }, ...(definition.exclusions as unknown[])];
    },
    label: /exclusion, pages 2–3, from the first line of its pages through the line matching \^Reglamento de Plazas\$ ?; 2 lines with words taken/,
  },
]) {
  test(`the same page set aside ${setAside} is still flagged, still to compare, and still blocks signing`, async (t) => {
    const tool = await startTool(await copyWithUnregisteredPlazas(await drawnPdf(plazasWithContents()), { definition }));
    t.after(() => tool.stop());

    const { first, section } = await reopenedPageCheck(tool);

    assert.match(visibleText(first), /Trial build Passed/);
    if (label) assert.match(visibleText(first), label, "the review page says where the range starts and ends");
    assert.match(visibleText(section), /Page check: finished\. 4 pages read; 2 flagged\./);
    assert.deepEqual(flaggedPages(section).map(({ page }) => page), [1, 2]);
    assert.equal(setAsideWholeOf(section), "");
    assert.equal((await markCompared(tool, section, 1)).status, 303);
    const refused = await signOnPage(tool);
    assert.equal(refused.status, 409);
    assert.match(visibleText(await refused.text()), /Flagged page 2 is still to be compared\./);
  });
}

test("a definition changed between two openings of the review page so that a page is no longer set aside whole: the page must then be compared, with no restart", async (t) => {
  const library = await copyWithUnregisteredPlazas(await drawnPdf(plazasWithContents()), { definition: headerAnd([CONTENTS]) });
  const tool = await startTool(library);
  t.after(() => tool.stop());
  assert.deepEqual(flaggedPages((await reopenedPageCheck(tool)).section).map(({ page }) => page), [1]);

  await changeDefinition(join(library, "bodies", "plazas", "definition.json"), headerAnd([]));
  const page = await (await fetch(new URL(REVIEW("plazas"), tool.url))).text();
  const section = pageCheckOf(page);

  assert.doesNotMatch(section, /data-running/, "the check of these bytes is held, not run again");
  assert.deepEqual(flaggedPages(section).map(({ page }) => page), [1, 2]);
  assert.equal(setAsideWholeOf(section), "");
  assert.match(visibleText(section), /2 flagged pages are still to be compared\./);
});

test("\"This page does not match\" blocks signing, offers the choices and a request naming the body of law, the page and the note, shown escaped; withdrawing it restores the page to compare; a note over the limit is refused", async (t) => {
  const library = await copyWithUnregisteredPlazas(await drawnPdf(plazasWith([SCANNED])), { definition: headerRule });
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { section } = await reopenedPageCheck(tool);
  const pdf = shownPdf(section);
  assert.match(section, /<button type="submit">This page does not match<\/button>/);

  const tooLong = await pressOnPage(tool, "mismatched", { pdf, page: "2", note: "x".repeat(501) });
  assert.equal(tooLong.status, 409);
  assert.match(await tooLong.text(), /The note is longer than 500 characters\. Shorten it\. No page was marked\./);

  const note = `<b>falta</b> el "no" & la fecha`;
  const marked = await pressOnPage(tool, "mismatched", { pdf, page: "2", note });
  assert.equal(marked.status, 303);
  assert.equal(marked.headers.get("location"), "/definition-review/plazas#page-check-2");
  const after = (await reopenedPageCheck(tool)).section;
  assert.match(after, /<article\b[^>]*data-page="2"[^>]*data-mismatched/);
  assert.doesNotMatch(after, /<b>falta<\/b>/, "the note is never markup");
  assert.match(after, /&lt;b&gt;falta&lt;\/b&gt; el &quot;no&quot; &amp; la fecha/);
  assert.match(visibleText(after), /Page 2 Does not match/);
  assert.match(visibleText(after), /You marked page 2 as not matching\. The register cannot be signed while a page is marked so\./);
  assert.match(visibleText(after), /Give your agent a different PDF of this law/);
  const request = visibleText(/<textarea readonly[^>]*>([\s\S]*?)<\/textarea>/.exec(after)?.[1] ?? "");
  assert.equal(
    request,
    `In the Library, the body of law "plazas": I marked page 2 of its base PDF texto.pdf as not matching what the tool read from it. My note: ${note} Find out why, and tell me what you found and what you would change. Do not sign anything.`,
  );
  assert.equal((await pressOnPage(tool, "compared", { pdf, page: "2" })).status, 409, "a page marked as not matching is not also compared");
  const review = await (await fetch(new URL(REVIEW("plazas"), tool.url))).text();
  assert.match(visibleText(review), /Next: settle page 2, marked as not matching\./);

  const refused = await signOnPage(tool);
  assert.equal(refused.status, 409);
  assert.match(visibleText(await refused.text()), /You marked page 2 as not matching\. The register cannot be signed while a page is marked so\. Nothing was signed\./);
  assert.equal(await readFile(join(library, "registers", "plazas.json"), "utf8").catch(() => undefined), undefined, "nothing was signed");

  assert.equal((await pressOnPage(tool, "withdraw-mismatch", { pdf, page: "2" })).status, 303);
  const withdrawn = (await reopenedPageCheck(tool)).section;
  assert.doesNotMatch(withdrawn, /data-mismatched/);
  assert.deepEqual(flaggedPages(withdrawn).map(({ page, compared }) => [page, compared]), [[2, false]]);
  assert.match(visibleText(withdrawn), /1 flagged page is still to be compared\./);
  assert.equal((await pressOnPage(tool, "withdraw-mismatch", { pdf, page: "2" })).status, 409, "there is no mark left to withdraw");
});

test("a saved \"does not match\" mark blocks signing at once after a restart, with no press; one saved for other bytes does not count", async (t) => {
  const library = await copyWithUnregisteredPlazas(await drawnPdf(plazasWith([SCANNED])), { definition: headerRule });
  const first = await startTool(library);
  t.after(() => first.stop());
  const { section } = await finishedPageCheck(first, "plazas");
  const pdf = shownPdf(section);
  assert.equal((await pressOnPage(first, "mismatched", { pdf, page: "2", note: "" })).status, 303);
  await first.stop();

  const second = await startTool(library);
  t.after(() => second.stop());
  const restored = (await finishedPageCheck(second, "plazas")).section;
  assert.match(restored, /<article\b[^>]*data-page="2"[^>]*data-mismatched/);
  assert.doesNotMatch(restored, /Your note/, "an empty note is not shown");
  const refused = await signOnPage(second);
  assert.equal(refused.status, 409);
  assert.match(visibleText(await refused.text()), /You marked page 2 as not matching\./);
  await second.stop();

  // The same file, saying it was saved for other bytes.
  const file = join(library, ".page-marks", `${pdf}.json`);
  const saved = JSON.parse(await readFile(file, "utf8"));
  assert.deepEqual(saved.mismatched, [{ page: 2, note: "" }]);
  await writeFile(file, JSON.stringify({ ...saved, sha256: "0".repeat(64) }));
  const third = await startTool(library);
  t.after(() => third.stop());
  const fresh = (await finishedPageCheck(third, "plazas")).section;
  assert.doesNotMatch(fresh, /data-mismatched/);
  assert.match(visibleText(fresh), /1 flagged page is still to be compared\./);
});

test("a saved \"does not match\" mark on a page OCR does not flag this time still blocks, is shown with its mark, and can be withdrawn; one on a page the PDF does not have names nothing", async (t) => {
  // Page 1 is not flagged; the file says the lawyer marked it as not matching, as after a run where OCR timed out on it.
  const library = await copyWithUnregisteredPlazas(await drawnPdf(plazasWith([SCANNED])), { definition: headerRule });
  const sha256 = createHash("sha256").update(await readFile(join(library, "bodies", "plazas", "texto.pdf"))).digest("hex");
  await mkdir(join(library, ".page-marks"));
  await writeFile(join(library, ".page-marks", `${sha256}.json`), JSON.stringify({ sha256, compared: [], mismatched: [{ page: 1, note: "falta una línea" }, { page: 9, note: "" }] }));
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const { section } = await reopenedPageCheck(tool);

  assert.match(section, /<article\b[^>]*data-page="1"[^>]*data-mismatched/);
  assert.match(visibleText(section), /The page check did not flag this page this time\. It is shown because you marked it as not matching\./);
  assert.match(visibleText(section), /You marked page 1 as not matching\. The register cannot be signed/);
  assert.doesNotMatch(section, /data-page="9"/);
  const refused = await signOnPage(tool);
  assert.equal(refused.status, 409);
  assert.match(visibleText(await refused.text()), /You marked page 1 as not matching\. The register cannot be signed while a page is marked so\./);

  assert.equal((await pressOnPage(tool, "withdraw-mismatch", { pdf: sha256, page: "1" })).status, 303);
  assert.doesNotMatch((await reopenedPageCheck(tool)).section, /data-mismatched/);
});

test("a \"does not match\" press and an \"I have compared\" press sent together never leave a page both: the mark that blocks stands", async (t) => {
  const tool = await startTool(await copyWithUnregisteredPlazas(await drawnPdf(plazasWith([SCANNED])), { definition: headerRule }));
  t.after(() => tool.stop());
  const pdf = shownPdf((await reopenedPageCheck(tool)).section);

  const [mismatched, compared] = await Promise.all([pressOnPage(tool, "mismatched", { pdf, page: "2", note: "" }), pressOnPage(tool, "compared", { pdf, page: "2" })]);

  assert.equal(mismatched.status, 303);
  // Written first, the comparison is undone by the mark; written second, it is refused.
  assert.ok([303, 409].includes(compared.status), String(compared.status));
  const section = (await reopenedPageCheck(tool)).section;
  assert.match(section, /<article\b[^>]*data-page="2"[^>]*data-mismatched/);
  assert.doesNotMatch(section, /data-compared/);
  assert.match(section, /Withdraw the mark on page 2/);
});

test("two bodies of law over the same PDF share its marks: a \"does not match\" pressed through one blocks the other, and a mark made through the other keeps it, after a restart too", async (t) => {
  const library = await copyWithUnregisteredPlazas(await drawnPdf(plazasWith([SCANNED])), { definition: headerRule });
  // A second body of law resting on the very same bytes, as when one PDF holds two series of rules.
  const second = join(library, "bodies", "plazas-dos");
  await cp(join(library, "bodies", "plazas"), second, { recursive: true });
  await changeDefinition(join(second, "definition.json"), (definition) => {
    definition.shortName = "plazas-dos";
    definition.title = "Reglamento Segundo de Plazas de Villa Inventada";
    definition.citedAs = ["Reglamento Segundo de Plazas"];
  });
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const pdf = shownPdf((await reopenedPageCheck(tool)).section);
  await finishedPageCheck(tool, "plazas-dos");
  const pressIn = (shortName: string, action: string, fields: Record<string, string>) =>
    fetch(new URL(`${REVIEW(shortName)}/page-check/${action}`, tool.url), { method: "POST", headers: FROM_THE_READER(tool.url), body: new URLSearchParams(fields).toString(), redirect: "manual" });

  assert.equal((await pressIn("plazas", "mismatched", { pdf, page: "2", note: "falta" })).status, 303);
  // The other body's press on the same page is refused, rather than writing over the mark.
  assert.equal((await pressIn("plazas-dos", "compared", { pdf, page: "2" })).status, 409);
  assert.match(pageCheckOf(await (await fetch(new URL(REVIEW("plazas-dos"), tool.url))).text()), /data-mismatched/);
  await tool.stop();

  const again = await startTool(library);
  t.after(() => again.stop());
  assert.match((await reopenedPageCheck(again)).section, /<article\b[^>]*data-page="2"[^>]*data-mismatched/);
});

test("a \"does not match\" saved by another copy of the tool on the same Library is taken before each write and each signing: a stale copy neither writes over it nor signs past it", async (t) => {
  const library = await copyWithUnregisteredPlazas(await drawnPdf(plazasWith([SCANNED])), { definition: headerRule });
  const first = await startTool(library);
  t.after(() => first.stop());
  const second = await startTool(library);
  t.after(() => second.stop());
  // Both copies hold the finished check, with no mark, before either is pressed.
  const pdf = shownPdf((await reopenedPageCheck(first)).section);
  await reopenedPageCheck(second);
  const pressIn = (tool: RunningTool, action: string) =>
    fetch(new URL(`${REVIEW("plazas")}/page-check/${action}`, tool.url), { method: "POST", headers: FROM_THE_READER(tool.url), body: `pdf=${pdf}&page=2&note=`, redirect: "manual" });

  assert.equal((await pressIn(first, "mismatched")).status, 303);

  assert.equal((await pressIn(second, "compared")).status, 409, "the stale copy sees the mark before it writes");
  const refused = await signOnPage(second);
  assert.equal(refused.status, 409);
  assert.match(visibleText(await refused.text()), /You marked page 2 as not matching\./);
  assert.deepEqual(JSON.parse(await readFile(join(library, ".page-marks", `${pdf}.json`), "utf8")).mismatched, [{ page: 2, note: "" }]);
});
