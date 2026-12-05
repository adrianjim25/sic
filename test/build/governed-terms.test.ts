// Test place one: governed terms (issue #161), from the agent's reading. A
// governed term is kept only when each provision or rule group said to govern
// it exists and its title or words use it; any other is left out and
// reported, and its body of law is still served. Expected values are written
// by hand from the fixtures' text: Artículo 5 of the Ley de Huertos says
// "solicitar a la Junta un permiso";
// Artículo 1 never says "Alcalde"; the members of Norma 2 of the Reglamento
// de Riego each say "turno".

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary } from "../../src/library/build.ts";
import type { LibraryBuild } from "../../src/library/build.ts";
import { formatBaseTextReport } from "../../src/library/outputs.ts";
import { formatTrialReport, trialBuild } from "../../src/library/trial.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { signWithTestPassphrase } from "../fixtures/passphrase.ts";

const reading = (fields: object) => JSON.stringify({ writtenBy: "an agent", writtenOn: "2026-12-02", definedTerms: [], notDefinitions: [], ...fields });

function reportOf(build: LibraryBuild, shortName: string) {
  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === shortName);
  assert.ok(report, `the check report has ${shortName}`);
  return report;
}

function servedIn(build: LibraryBuild, shortName: string) {
  const body = build.library.bodiesOfLaw.find((b) => b.shortName === shortName);
  assert.ok(body, `${shortName} is served`);
  return body;
}

test("a governed term whose governing provision does not use it, or does not exist, is left out and reported with the reason", async () => {
  const library = await copyOfFixture();
  await writeFile(
    join(library, "bodies", "huertos", "reading.json"),
    reading({
      governedTerms: [
        { term: "permiso", forms: ["permiso"], governedBy: ["5"] },
        { term: "Alcalde", forms: ["Alcalde"], governedBy: ["1"] },
        { term: "quórum", forms: ["quórum"], governedBy: ["9"] },
      ],
    }),
  );
  const build = await buildLibrary(library);
  const huertos = servedIn(build, "huertos");
  assert.equal(huertos.provisions.length, 7);
  assert.deepEqual(huertos.governedTerms.map((t) => t.term), ["permiso"]);
  assert.deepEqual(reportOf(build, "huertos").governedTerms, {
    terms: [{ term: "permiso", governedBy: ["huertos 5"] }],
    problems: [
      '"Alcalde" is not served: the title and words of huertos 1, which the list says governs it, do not use it.',
      '"quórum" is not served: no provision or rule group entered the Library as huertos 9 from compilacion-2025.',
    ],
  });
  const written = formatBaseTextReport(reportOf(build, "huertos")).join("\n");
  assert.match(written, /### Governed terms\n\n[^\n]*\n\n- "permiso", governed by huertos 5\n\n\*\*Not served\.\*\*/);
});

test("a governed term its governing provision prints only inside a longer term is left out: the longer is taken", async () => {
  // Artículo 6 ("Revocación") prints "permiso" only in "revocar un permiso por voto".
  const library = await copyOfFixture();
  await writeFile(
    join(library, "bodies", "huertos", "reading.json"),
    reading({
      governedTerms: [
        { term: "un permiso por voto", forms: ["un permiso por voto"], governedBy: ["6"] },
        { term: "permiso", forms: ["permiso"], governedBy: ["6"] },
      ],
    }),
  );
  const build = await buildLibrary(library);
  assert.deepEqual(reportOf(build, "huertos").governedTerms, {
    terms: [{ term: "un permiso por voto", governedBy: ["huertos 6"] }],
    problems: ['"permiso" is not served: the title and words of huertos 6, which the list says governs it, do not use it.'],
  });
});

test("a rule group governs a term its members' words use, though its own title does not", async () => {
  const library = await copyOfFixture();
  await writeFile(join(library, "bodies", "riego", "reading.json"), reading({ governedTerms: [{ term: "turno", forms: ["turno"], governedBy: ["2"] }] }));
  const build = await buildLibrary(library);
  // "Turnos de riego" is not the form "turno": the members' words are what use it.
  assert.deepEqual(servedIn(build, "riego").governedTerms.map((t) => t.term), ["turno"]);
  assert.deepEqual(reportOf(build, "riego").governedTerms, { terms: [{ term: "turno", governedBy: ["riego 2"] }], problems: [] });
});

test("a form that is both a defined and a governed term's refuses the reading, and its body of law is served without one", async () => {
  const library = await copyOfFixture();
  await writeFile(
    join(library, "bodies", "huertos", "reading.json"),
    reading({
      definedTerms: [{ term: "huerto", forms: ["huerto"], definedIn: "3", appliesIn: "body of law" }],
      governedTerms: [{ term: "huerto", forms: ["huerto"], governedBy: ["5"] }],
    }),
  );
  const build = await buildLibrary(library);
  assert.equal(reportOf(build, "huertos").reading?.refused, 'The reading of huertos, governed term "huerto": the form "huerto" is also a form of "huerto", a defined term.');
  assert.deepEqual(servedIn(build, "huertos").governedTerms, []);
});

test("the trial report lists the titles whose words other provisions use, and the body of law passes with none of them declared", async () => {
  const library = await copyOfFixture();
  const baseText = join(library, "bodies", "riego", "texto.txt");
  // Norma 2.2, a member of Norma 2 ("Turnos de riego"), now names both its group's title and Norma 2.1's ("Primer turno").
  await writeFile(baseText, (await readFile(baseText, "utf8")).replace("El segundo turno comienza a las seis.", "El segundo turno comienza a las seis, tras los turnos de riego del primer turno."));
  await signWithTestPassphrase(library, baseText);
  await writeFile(join(library, "bodies", "riego", "reading.json"), reading({}));
  const trial = await trialBuild(library, "riego");
  assert.equal(trial.passed, true);
  const report = formatTrialReport(trial);
  const list = report.slice(report.indexOf("## Titles other provisions use"), report.indexOf("## The build's report"));
  // Norma 2's own member does not count for it, so its title is left out.
  assert.match(list, /^- riego 2\.1 "Primer turno": 1$/m);
  assert.doesNotMatch(list, /"Turnos de riego"/);
});
