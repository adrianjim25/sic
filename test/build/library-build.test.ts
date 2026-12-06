// Test place one: the Library build (issue #1, Testing Decisions).

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary, serializeLibrary } from "../../src/library/build.ts";
import {
  HUERTOS_PROVISIONS,
  HUERTOS_PROVISION_WORD,
  HUERTOS_SOURCE,
} from "../fixtures/huertos-expected.ts";
import { FIXTURE_LIBRARY, copyOfFixture } from "../fixtures/copy.ts";
import { assertRefused } from "../fixtures/definition-file.ts";
import { signChangedBaseText, signRegisterWithTestPassphrase, signDefinitionWithTestPassphrase } from "../fixtures/passphrase.ts";

test("the build splits the fixture body of law into its provisions, in order, with exact words", async () => {
  const { library } = await buildLibrary(FIXTURE_LIBRARY);

  assert.deepEqual(
    library.bodiesOfLaw.map((body) => body.shortName),
    ["huertos", "riego"],
  );
  const huertos = library.bodiesOfLaw[0];
  assert.equal(huertos.title, "Ley de Huertos Comunitarios de Villa Inventada");
  assert.equal(huertos.provisionWord, HUERTOS_PROVISION_WORD);
  assert.deepEqual(
    huertos.provisions.map(({ address, title, structure, text }) => ({
      number: address.number,
      title,
      structure,
      text: text.map((paragraph) => paragraph.words),
    })),
    HUERTOS_PROVISIONS,
  );
});

test("the build is deterministic: the same inputs give the same Library, byte for byte", async () => {
  // The same inputs, copied to two different places on disk.
  const first = await copyOfFixture();
  const second = await copyOfFixture();

  const a = serializeLibrary((await buildLibrary(first)).library);
  const b = serializeLibrary((await buildLibrary(second)).library);
  const c = serializeLibrary((await buildLibrary(first)).library);

  assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(b)), 0);
  assert.equal(Buffer.compare(Buffer.from(a), Buffer.from(c)), 0);
});

test("each provision carries its address and its provision identity", async () => {
  const { library } = await buildLibrary(FIXTURE_LIBRARY);
  const huertos = library.bodiesOfLaw[0];

  for (const [i, provision] of huertos.provisions.entries()) {
    const number = HUERTOS_PROVISIONS[i].number;
    // Address: body of law + number as printed (+ inciso label, none here).
    assert.deepEqual(provision.address, { bodyOfLaw: "huertos", number });
    // Identity: body of law + number on entering the Library + the source
    // that brought it in. Here every provision came in with the base text.
    assert.deepEqual(provision.identity, {
      bodyOfLaw: "huertos",
      numberOnEntry: number,
      source: HUERTOS_SOURCE,
    });
  }
});

test("the heading word, its separator and the levels of structure come from the definition alone", async () => {
  // The same body of law, printed with other headings: "Sección 4-A. Quórum."
  // under "PARTE" and "SUBPARTE". Only the definition is told.
  const library = await copyOfFixture();
  await rewrite(library, "texto.txt", (text) =>
    text
      .replace(/^Artículo (\S+?)\.- /gmu, "Sección $1. ")
      .replace(/^TÍTULO /gmu, "PARTE ")
      .replace(/^CAPÍTULO /gmu, "SUBPARTE "),
  );
  await rewrite(library, "definition.json", (definition) =>
    definition
      .replace('"word": "Artículo"', '"word": "Sección"')
      .replace('"separator": ".-"', '"separator": "."')
      .replace('"name": "Título", "word": "TÍTULO"', '"name": "Parte", "word": "PARTE"')
      .replace('"name": "Capítulo", "word": "CAPÍTULO"', '"name": "Subparte", "word": "SUBPARTE"'),
  );
  await signChangedBaseText(library, "huertos", join(library, "bodies", "huertos", "texto.txt"));

  const huertos = (await buildLibrary(library)).library.bodiesOfLaw[0];

  assert.equal(huertos.provisionWord, "Sección");
  const renamedLevel: Record<string, string> = { Título: "Parte", Capítulo: "Subparte" };
  assert.deepEqual(
    huertos.provisions.map(({ address, title, structure, text }) => ({
      number: address.number,
      title,
      structure,
      text: text.map((paragraph) => paragraph.words),
    })),
    HUERTOS_PROVISIONS.map((p) => ({
      ...p,
      structure: p.structure.map((unit) => ({ ...unit, level: renamedLevel[unit.level] })),
    })),
  );
});

test("the number form comes from the definition alone", async () => {
  // Told that numbers are digits only, the build does not take "Artículo 4-A.-" as a heading.
  // The cross-reference example that names "4-A" no longer reads as it says, so it goes too.
  // A line that opens like the heading of a provision not found must be declared as text, or the build
  // fails rather than lose a provision in silence (issue #195).
  const library = await copyOfFixture();
  await rewrite(library, "definition.json", (definition) =>
    definition
      .replace('"number": "\\\\d+(?:-[A-Z])?"', '"number": "\\\\d+"')
      .replace('{ "phrase": "Artículos 4, 4-A y 5", "names": ["4", "4-A", "5"] },', "")
      .replace('"spacingFixes": [],', '"spacingFixes": [],\n  "notHeadings": [{ "page": 1, "printed": "Artículo 4-A.-" }],'),
  );
  // Its provisions are no longer the register's identity history, so it needs a new register.
  await signChangedBaseText(library, "huertos", join(library, "bodies", "huertos", "texto.txt"));

  const huertos = (await buildLibrary(library)).library.bodiesOfLaw[0];

  assert.deepEqual(
    huertos.provisions.map((p) => p.address.number),
    ["1", "2", "3", "4", "5", "6"],
  );
});

test("a base text that cannot be split is reported and set aside, and every other body of law is still built", async () => {
  // A second body of law whose definition names a base text that is not there.
  const library = await copyOfFixture();
  await mkdir(join(library, "bodies", "roto"));
  const huertos = await readFile(join(library, "bodies", "huertos", "definition.json"), "utf8");
  await writeFile(
    join(library, "bodies", "roto", "definition.json"),
    huertos.replace('"shortName": "huertos"', '"shortName": "roto"').replace('"file": "texto.txt"', '"file": "no-existe.txt"'),
  );

  const { library: built, checkReport } = await buildLibrary(library);

  assert.deepEqual(built.bodiesOfLaw.map((body) => body.shortName), ["huertos", "riego"]);
  const roto = checkReport.bodiesOfLaw.find((report) => report.shortName === "roto");
  assert.match(roto?.problem ?? "", /no-existe\.txt/);
  assert.equal(checkReport.bodiesOfLaw.find((report) => report.shortName === "huertos")?.problem, undefined);
});

async function rewrite(library: string, file: string, change: (text: string) => string) {
  const path = join(library, "bodies", "huertos", file);
  const before = await readFile(path, "utf8");
  const after = change(before);
  assert.notEqual(after, before, `the test failed to change ${file}`);
  await writeFile(path, after);
  // A changed definition needs the lawyer's signature again (ADR 0007).
  if (file === "definition.json") await signDefinitionWithTestPassphrase(library, "huertos");
}

test("the build runs the mechanical check on each base text, and the check report records the result, the date and the reading", async () => {
  const { checkReport } = await buildLibrary(FIXTURE_LIBRARY, { now: new Date(2026, 10, 28, 23, 30) });

  const huertos = checkReport.bodiesOfLaw.find((report) => report.shortName === "huertos");
  assert.deepEqual(huertos?.check, { passed: true, on: "2026-11-28", reading: "the text file, read a second time" });
});

test("a failed mechanical check leaves that body of law out of the Library and says why; every other body of law is still built", async () => {
  // A second body of law, "otro", with the same text and a declared fix that
  // joins two words. The second reading has them apart, so the check fails.
  const library = await copyOfFixture();
  await mkdir(join(library, "bodies", "otro"));
  // The same bytes, so the lawyer's signed record for them holds there too.
  for (const file of ["texto.txt", "texto.txt.signature.json"]) {
    await writeFile(join(library, "bodies", "otro", file), await readFile(join(library, "bodies", "huertos", file)));
  }
  const huertos = await readFile(join(library, "bodies", "huertos", "definition.json"), "utf8");
  const otro = huertos
    .replace('"shortName": "huertos"', '"shortName": "otro"')
    .replace('"spacingFixes": []', '"spacingFixes": [{ "page": 1, "printed": "Tres miembros", "reads": "Tresmiembros" }]');
  assert.notEqual(otro.replace('"shortName": "otro"', ""), huertos.replace('"shortName": "huertos"', ""), "the test declared the fix");
  await writeFile(join(library, "bodies", "otro", "definition.json"), otro);
  await signRegisterWithTestPassphrase(library, "otro");

  const { library: built, checkReport } = await buildLibrary(library, { now: new Date(2026, 10, 28) });

  assert.deepEqual(built.bodiesOfLaw.map((body) => body.shortName), ["huertos", "riego"]);
  const report = checkReport.bodiesOfLaw.find((r) => r.shortName === "otro");
  assert.equal(report?.check?.passed, false);
  assert.equal(report?.check?.on, "2026-11-28");
  assert.match(report?.problem ?? "", /mechanical check failed/);
  assert.match(report?.problem ?? "", /otro 4-A has "[^"]*Tresmiembros/);
  assert.match(report?.problem ?? "", /second reading has, at page 1, "[^"]*Tres miembros/);
});

test("a declared fix that matches no line of its page sets that base text aside, and says which fix", async () => {
  const library = await copyOfFixture();
  await rewrite(library, "definition.json", (definition) =>
    definition.replace('"spacingFixes": []', '"spacingFixes": [{ "page": 1, "printed": "Cuatro miem bros", "reads": "Cuatro miembros" }]'),
  );

  const { library: built, checkReport } = await buildLibrary(library);

  assert.deepEqual(built.bodiesOfLaw.map((body) => body.shortName), ["riego"]);
  assert.match(checkReport.bodiesOfLaw[0].problem ?? "", /"Cuatro miem bros"[^\n]*page 1/);
});

test("a declared fix may only close gaps, never change a letter: a fix that does refuses that definition, and the other body of law is still served", async () => {
  const library = await copyOfFixture();
  await rewrite(library, "definition.json", (definition) =>
    definition.replace('"spacingFixes": []', '"spacingFixes": [{ "page": 1, "printed": "Tres miembros", "reads": "Dos miembros" }]'),
  );

  assertRefused(await buildLibrary(library), "huertos", /"Dos miembros" is not "Tres miembros" with gaps closed/);
});
