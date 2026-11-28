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

test("the build splits the fixture body of law into its provisions, in order, with exact words", async () => {
  const { library } = await buildLibrary(FIXTURE_LIBRARY);

  assert.deepEqual(
    library.bodiesOfLaw.map((body) => body.shortName),
    ["huertos"],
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
  await rewrite(library, "definition.ts", (definition) =>
    definition
      .replace('word: "Artículo"', 'word: "Sección"')
      .replace('separator: ".-"', 'separator: "."')
      .replace('name: "Título", word: "TÍTULO"', 'name: "Parte", word: "PARTE"')
      .replace('name: "Capítulo", word: "CAPÍTULO"', 'name: "Subparte", word: "SUBPARTE"'),
  );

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
  const library = await copyOfFixture();
  await rewrite(library, "definition.ts", (definition) =>
    definition.replace("number: /\\d+(?:-[A-Z])?/", "number: /\\d+/"),
  );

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
  const huertos = await readFile(join(library, "bodies", "huertos", "definition.ts"), "utf8");
  await writeFile(
    join(library, "bodies", "roto", "definition.ts"),
    huertos.replace('shortName: "huertos"', 'shortName: "roto"').replace('file: "texto.txt"', 'file: "no-existe.txt"'),
  );

  const { library: built, checkReport } = await buildLibrary(library);

  assert.deepEqual(built.bodiesOfLaw.map((body) => body.shortName), ["huertos"]);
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
}
