// Test place one: the agent's reading (issue #160, ADR 0008), reading.json in
// a body of law's folder. No signature covers it, so a change to it stops
// nothing; a file the schema refuses leaves its body of law served without a
// reading; and the sweep lists each sentence that looks like a definition and
// is neither declared nor explained. Expected values are written by hand from
// the fixtures' text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary } from "../../src/library/build.ts";
import { sweepForDefinitions } from "../../src/library/defined-terms.ts";
import type { LibraryBuild } from "../../src/library/build.ts";
import { formatBaseTextReport } from "../../src/library/outputs.ts";
import { formatTrialReport, trialBuild } from "../../src/library/trial.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { signedCopyOfRepositoryLibrary } from "../fixtures/passphrase.ts";

const HUERTO_SENTENCE = "Para fines de esta Ley, “huerto” significa un terreno público que la Junta asigna a un grupo de vecinos para el cultivo.";

function reportOf(build: LibraryBuild, shortName: string) {
  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === shortName);
  assert.ok(report, `the check report has ${shortName}`);
  return report;
}

/** A body of law's part of the check report, as written. */
function checkReportOf(build: LibraryBuild, shortName: string): string {
  return formatBaseTextReport(reportOf(build, shortName)).join("\n");
}

function servedIn(build: LibraryBuild, shortName: string) {
  const body = build.library.bodiesOfLaw.find((b) => b.shortName === shortName);
  assert.ok(body, `${shortName} is served`);
  return body;
}

/** Writes a body of law's reading.json in a library folder. Nothing is signed again. */
async function writeReading(library: string, shortName: string, reading: object | string): Promise<void> {
  await writeFile(join(library, "bodies", shortName, "reading.json"), typeof reading === "string" ? reading : JSON.stringify(reading));
}

const reading = (fields: object) => ({ writtenBy: "an agent", writtenOn: "2026-12-02", definedTerms: [], notDefinitions: [], ...fields });

test("a change to reading.json leaves the register's signature valid and every provision served", async () => {
  const library = await copyOfFixture();
  await writeReading(library, "huertos", reading({ definedTerms: [{ term: "Junta", forms: ["Junta"], definedIn: "4", appliesIn: "body of law" }] }));
  const build = await buildLibrary(library);
  assert.equal(reportOf(build, "huertos").problem, undefined);
  assert.ok(reportOf(build, "huertos").register, "the register still verifies");
  assert.equal(servedIn(build, "huertos").provisions.length, 7);
  assert.deepEqual(servedIn(build, "huertos").definedTerms.map((t) => t.term), ["Junta"]);
  // Artículos 3, 4, 5 and 6 say "Junta".
  assert.deepEqual(reportOf(build, "huertos").reading?.uses, [{ term: "Junta", provisions: 4 }]);
});

test("a reading.json with an unknown field is refused with the field named, and its body of law is served without a reading", async () => {
  const library = await copyOfFixture();
  await writeReading(library, "huertos", reading({ glossary: [] }));
  const build = await buildLibrary(library);
  assert.equal(reportOf(build, "huertos").reading?.refused, 'reading.json is refused: "glossary" is a field the schema does not know.');
  assert.equal(servedIn(build, "huertos").provisions.length, 7);
  assert.deepEqual(servedIn(build, "huertos").definedTerms, []);
  assert.match(checkReportOf(build, "huertos"), /\*\*Refused\.\*\* reading\.json is refused: "glossary" is a field the schema does not know\. The body of law is served without a reading\./);
});

test("a reading.json that is not JSON, holds a value of the wrong kind, a character a terminal could act on, or a reason too long is refused, and its body of law is still served", async () => {
  for (const [written, problem] of [
    ["{", /^reading\.json is refused: it is not JSON/],
    [reading({ definedTerms: "huerto" }), /"definedTerms" must be a list, but it is the text "huerto"\./],
    [reading({ writtenBy: "an agent\u001b[2K" }), /it holds a character that a terminal could act on instead of showing \(U\+001B\)\./],
    [reading({ notDefinitions: [{ provision: "3", words: HUERTO_SENTENCE, reason: "x".repeat(301) }] }), /"notDefinitions\[0\]\.reason" must be one line of up to 300 characters\./],
    [reading({ definedTerms: [{ term: "parcela", forms: ["parcela"], definedIn: "3", appliesIn: "defining inciso" }] }), /"definedTerms\[0\]\.definedIn" names no inciso/],
    [reading({ definedTerms: [{ term: "huerto", forms: ["huerto", "h".repeat(301)], definedIn: "3", appliesIn: "body of law" }] }), /"definedTerms\[0\]\.forms\[1\]" must be one line of up to 300 characters\./],
    [reading({ writtenOn: "2 December" }), /"writtenOn" must be a day written as 2026-12-02\./],
  ] as const) {
    const library = await copyOfFixture();
    await writeReading(library, "huertos", written);
    const build = await buildLibrary(library);
    assert.match(reportOf(build, "huertos").reading?.refused ?? "", problem);
    assert.equal(servedIn(build, "huertos").provisions.length, 7);
  }
});

test("a body of law with no reading.json is served, with no defined term", async () => {
  const library = await copyOfFixture();
  await rm(join(library, "bodies", "riego", "reading.json"));
  const build = await buildLibrary(library);
  assert.deepEqual(servedIn(build, "riego").definedTerms, []);
  assert.equal(reportOf(build, "riego").reading?.refused, undefined);
  assert.match(checkReportOf(build, "riego"), /There is no reading\.json in its folder\./);
});

test("a defining sentence a declared term accounts for is not listed", async () => {
  const build = await buildLibrary(await copyOfFixture());
  assert.deepEqual(reportOf(build, "huertos").reading?.unaccounted, []);
  assert.deepEqual(reportOf(build, "huertos").reading?.written, { by: "Claude Code", on: "2026-12-02" });
});

test("an unaccounted defining sentence is listed in the trial report and the check report, and fails neither build", async () => {
  const library = await copyOfFixture();
  await writeReading(library, "huertos", reading({}));
  const build = await buildLibrary(library);
  assert.deepEqual(reportOf(build, "huertos").reading?.unaccounted, [{ provision: "huertos 3", words: HUERTO_SENTENCE }]);
  assert.equal(servedIn(build, "huertos").provisions.length, 7);
  const listed = `Sentences that look like definitions and are not declared, each to be declared as a term or explained in the reading. They stop nothing:\n\n- huertos 3: ${HUERTO_SENTENCE}`;
  assert.ok(checkReportOf(build, "huertos").includes(listed));
  const trial = await trialBuild(library, "huertos");
  assert.equal(trial.passed, true);
  assert.ok(formatTrialReport(trial).includes(listed));
});

test("a defining sentence the reading explains, in its exact words, is not listed; spacing and the style of quotation marks aside", async () => {
  const library = await copyOfFixture();
  const words = HUERTO_SENTENCE.replace("“huerto”", '"huerto"').replace("un terreno", "un  terreno");
  await writeReading(library, "huertos", reading({ notDefinitions: [{ provision: "3", words, reason: "Explained for the test." }] }));
  const build = await buildLibrary(library);
  assert.deepEqual(reportOf(build, "huertos").reading?.unaccounted, []);
  assert.deepEqual(reportOf(build, "huertos").reading?.problems, []);
});

test("a sentence that says a term is \"definido como\" (or \"defined as\") is listed until it is declared or explained (issue #185)", async () => {
  const huertos = servedIn(await buildLibrary(await copyOfFixture()), "huertos");
  const words = "Para fines de esta Ley, el huerto, definido como un terreno público que la Junta asigna, se cultiva en común.";
  const english = "For this Act, a garden, defined as public land the Board assigns, is tilled in common.";
  const withWords = (text: string) => ({ ...huertos, provisions: huertos.provisions.map((p) => (p.identity.numberOnEntry === "3" ? { ...p, text: [{ depth: 0, words: text }] } : p)) });
  const listed = (text: string) => [{ provision: "huertos 3", words: text }];
  // Not declared: listed, in either language.
  assert.deepEqual(sweepForDefinitions({ ...withWords(words), definedTerms: [] }, "es", []).unaccounted, listed(words));
  assert.deepEqual(sweepForDefinitions({ ...withWords(english), definedTerms: [] }, "en", []).unaccounted, listed(english));
  // Declared: the reading's "huerto", defined in Artículo 3, accounts for it.
  assert.deepEqual(sweepForDefinitions(withWords(words), "es", []).unaccounted, []);
  // Explained in notDefinitions.
  assert.deepEqual(sweepForDefinitions({ ...withWords(words), definedTerms: [] }, "es", [{ provision: "3", words, reason: "Explained for the test." }]).unaccounted, []);
});

test("an explanation whose words are not a sentence a defining phrase matches in its provision is left out and reported, and the sentence stays listed", async () => {
  const library = await copyOfFixture();
  const words = HUERTO_SENTENCE.replace("público", "privado");
  await writeReading(library, "huertos", reading({ notDefinitions: [{ provision: "3", words, reason: "Explained for the test." }] }));
  const build = await buildLibrary(library);
  assert.deepEqual(reportOf(build, "huertos").reading?.unaccounted, [{ provision: "huertos 3", words: HUERTO_SENTENCE }]);
  assert.deepEqual(reportOf(build, "huertos").reading?.problems, [
    `An explained sentence is left out: no sentence of huertos 3 that a defining phrase matches reads "${words}".`,
  ]);
});

test("a term whose defining provision has no such inciso, or whose inciso does not use it, is left out with the reason", async () => {
  const library = await copyOfFixture();
  await writeReading(
    library,
    "riego",
    reading({
      definedTerms: [
        { term: "parcela", forms: ["parcela"], definedIn: "3(z)", appliesIn: "defining inciso" },
        { term: "lluvia", forms: ["lluvia"], definedIn: "3(b)", appliesIn: "defining inciso" },
      ],
    }),
  );
  const build = await buildLibrary(library);
  assert.deepEqual(reportOf(build, "riego").definedTerms?.problems, [
    '"parcela" is not served: riego 3, which the list says defines it, has no inciso (z).',
    '"lluvia" is not served: the words of inciso (b) of riego 3, which the list says defines it, do not use it.',
  ]);
  // Both are in the trial build's report, with the reason.
  const report = formatTrialReport(await trialBuild(library, "riego"));
  assert.ok(report.includes('- "parcela" is not served: riego 3, which the list says defines it, has no inciso (z).'));
});

test("the trial build's report lists each term kept with the number of provisions that use it", async () => {
  const report = formatTrialReport(await trialBuild(await copyOfFixture(), "huertos"));
  // Artículos 3, 5 and 6 say "huerto".
  assert.ok(report.includes('Each term kept, with the number of provisions that use it:\n\n- "huerto": 3'));
});

test("the repository's own readings are read, nothing in them is left out, and the Rules' list of sentences not declared is empty", async () => {
  const library = await signedCopyOfRepositoryLibrary();
  const build = await buildLibrary(library);
  for (const report of build.checkReport.bodiesOfLaw) {
    assert.equal(report.reading?.refused, undefined, report.shortName);
    assert.deepEqual(report.definedTerms?.problems, [], report.shortName);
    assert.deepEqual(report.reading?.problems, [], report.shortName);
  }
  // The Reglamento's concepts and implied meanings are all kept. (The Rules' quote words that approved
  // amendments replaced, and this copy's test keys do not verify those approvals, so some are left out here.)
  assert.deepEqual(reportOf(build, "rtspr").reading?.inferredLeftOut, []);
  assert.ok((reportOf(build, "rtspr").reading?.inferred?.concepts ?? 0) > 0);
  // Each of the ten passages of the Rules that issue #159 names is a declared term, and nothing else is listed.
  assert.equal(reportOf(build, "rpc").definedTerms?.terms.length, 10);
  assert.deepEqual(reportOf(build, "rpc").reading?.unaccounted, []);
  // The Reglamento's “Tribunal” is a definition its reading cannot declare (see the note in its reading.json), so it stays listed.
  assert.deepEqual(reportOf(build, "rtspr").reading?.unaccounted, [
    { provision: "rtspr 3", words: "En este Reglamento, el término “Tribunal” incluirá cualquiera de sus salas, cuando ello sea compatible con el propósito de la regla." },
  ]);
  // The register does not name the reading.
  assert.ok(!(await readFile(join(library, "registers", "rpc.json"), "utf8")).includes("reading.json"));
});
