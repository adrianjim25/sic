// Test place one: the Library build keeps each body of law's defined terms
// (issue #26) from the list in its agent's reading (reading.json, issue #160),
// each with the provision that defines it. Expected values are written by hand from the
// fixtures' text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary } from "../../src/library/build.ts";
import type { LibraryBuild } from "../../src/library/build.ts";
import { copyOfFixture } from "../fixtures/copy.ts";

function bodyIn(build: LibraryBuild, shortName: string) {
  const body = build.library.bodiesOfLaw.find((b) => b.shortName === shortName);
  assert.ok(body, `${shortName} is in the Library`);
  return body;
}

function reportOf(build: LibraryBuild, shortName: string) {
  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === shortName);
  assert.ok(report, `the check report has ${shortName}`);
  return report;
}

async function rewrite(library: string, shortName: string, change: (text: string) => string): Promise<void> {
  // The reading is outside the signature (ADR 0008): nothing is signed again.
  const path = join(library, "bodies", shortName, "reading.json");
  await writeFile(path, change(await readFile(path, "utf8")));
}

/** Checks that a build refused one body of law's reading, saying why, and still serves the body of law, without a term. */
function assertReadingRefused(build: LibraryBuild, shortName: string, problem: RegExp): void {
  assert.match(reportOf(build, shortName).reading?.refused ?? "", problem);
  assert.deepEqual(bodyIn(build, shortName).definedTerms, []);
  assert.equal(reportOf(build, shortName).problem, undefined);
  assert.equal(build.library.bodiesOfLaw.length, 2);
}

test("a term whose defining provision's words do not use it is left out and reported, and the body of law is still served", async () => {
  const library = await copyOfFixture();
  // Artículo 2 does not say "huerto".
  await rewrite(library, "huertos", (d) => d.replace('"definedIn": "3"', '"definedIn": "2"'));
  const build = await buildLibrary(library);
  assert.deepEqual(bodyIn(build, "huertos").definedTerms, []);
  assert.deepEqual(reportOf(build, "huertos").definedTerms, {
    terms: [],
    problems: ['"huerto" is not served: the words of huertos 2, which the list says defines it, do not use it.'],
  });
  assert.equal(bodyIn(build, "huertos").provisions.length, 7);
});

test("a term whose defining provision is not in the Library is left out and reported", async () => {
  const library = await copyOfFixture();
  await rewrite(library, "huertos", (d) => d.replace('"definedIn": "3"', '"definedIn": "30"'));
  const build = await buildLibrary(library);
  assert.deepEqual(bodyIn(build, "huertos").definedTerms, []);
  assert.deepEqual(reportOf(build, "huertos").definedTerms?.problems, [
    '"huerto" is not served: no provision entered the Library as huertos 30 from compilacion-2025.',
  ]);
});

test("a list whose term is not one of its own forms refuses that reading, naming the body of law and the term; both bodies of law are still served", async () => {
  const library = await copyOfFixture();
  await rewrite(library, "riego", (d) => d.replace('"forms": ["parcela", "parcelas"]', '"forms": ["parcelas"]'));
  assertReadingRefused(await buildLibrary(library), "riego", /riego, defined term "parcela": the term must be one of its forms/);
});

test("a form given to two terms refuses that reading; both bodies of law are still served", async () => {
  const library = await copyOfFixture();
  await rewrite(library, "riego", (d) =>
    d.replace('"definedTerms": [', '"definedTerms": [{ "term": "parcelas", "forms": ["parcelas"], "definedIn": "3", "appliesIn": "body of law" }, '),
  );
  assertReadingRefused(await buildLibrary(library), "riego", /riego, defined term "parcela": the form "parcelas" is also a form of "parcelas"/);
});
