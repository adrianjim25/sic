// Footnote markers glued to words (issue #138): a definition lists each one,
// with the word it is glued to and its page, and the split drops the marker
// from the heading or text it is in. The mechanical check's second reading
// must show the same marker in the same place, or the check fails.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary } from "../../src/library/build.ts";
import { checkWords } from "../../src/library/check.ts";
import { readDefinition } from "../../src/library/definition-file.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { assertRefused } from "../fixtures/definition-file.ts";
import {
  signChangedBaseText,
  signDefinitionWithTestPassphrase,
  signedCopyOfRepositoryLibrary,
} from "../fixtures/passphrase.ts";

/** The fixture with Artículo 4-A's heading and text carrying footnote markers, and the definition declaring the markers given. */
async function huertosWithMarkers(markers: string, textMarker = "1"): Promise<string> {
  const library = await copyOfFixture();
  const body = join(library, "bodies", "huertos");
  const text = await readFile(join(body, "texto.txt"), "utf8");
  const marked = text
    .replace("Artículo 4-A.- Quórum.\n", "Artículo 4-A.- Quórum.*\n")
    .replace("constituirán quórum. Las", `constituirán quórum.${textMarker} Las`);
  assert.notEqual(marked, text);
  await writeFile(join(body, "texto.txt"), marked);
  await signChangedBaseText(library, "huertos", join(body, "texto.txt"));
  const definition = await readFile(join(body, "definition.json"), "utf8");
  const declared = definition.replace('"spacingFixes": []', `"spacingFixes": [], "footnoteMarkers": ${markers}`);
  assert.notEqual(declared, definition);
  await writeFile(join(body, "definition.json"), declared);
  await signDefinitionWithTestPassphrase(library, "huertos");
  return library;
}

const BOTH = '[{ "page": 1, "printed": "Quórum.*", "marker": "*" }, { "page": 1, "printed": "quórum.1", "marker": "1" }]';

test("each declared footnote marker is dropped from the heading and the text it is glued to, the check passes, and the report lists each", async () => {
  const { library, checkReport } = await buildLibrary(await huertosWithMarkers(BOTH));

  const huertos = library.bodiesOfLaw.find((b) => b.shortName === "huertos");
  const provision = huertos?.provisions.find((p) => p.address.number === "4-A");
  assert.equal(provision?.title, "Quórum.");
  assert.equal(provision?.text[0].words.startsWith("Tres miembros constituirán quórum. Las decisiones"), true);
  const report = checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos");
  assert.equal(report?.check?.passed, true);
  assert.deepEqual(report?.footnoteMarkers, [
    { page: 1, printed: "Quórum.*", marker: "*" },
    { page: 1, printed: "quórum.1", marker: "1" },
  ]);
});

test("a marker left undeclared stays in the words, as printed", async () => {
  const { library } = await buildLibrary(await huertosWithMarkers('[{ "page": 1, "printed": "Quórum.*", "marker": "*" }]'));

  const provision = library.bodiesOfLaw.find((b) => b.shortName === "huertos")?.provisions.find((p) => p.address.number === "4-A");
  assert.equal(provision?.text[0].words.startsWith("Tres miembros constituirán quórum.1 Las"), true);
});

test("a declared marker that is found on no line of its page, or more than once, sets that base text aside and says which", async () => {
  const missing = await buildLibrary(await huertosWithMarkers('[{ "page": 1, "printed": "quórum.12", "marker": "12" }]'));
  assert.deepEqual(missing.library.bodiesOfLaw.map((b) => b.shortName), ["riego"]);
  assert.match(missing.checkReport.bodiesOfLaw[0].problem ?? "", /footnote marker "quórum\.12" is found on no line of page 1/);

  // "quórum.1" is the start of "quórum.12" only: a marker found inside a longer word is not that marker.
  const inside = await buildLibrary(await huertosWithMarkers('[{ "page": 1, "printed": "quórum.1", "marker": "1" }]', "12"));
  assert.match(inside.checkReport.bodiesOfLaw[0].problem ?? "", /footnote marker "quórum\.1" is found on no line of page 1/);
});

test("a marker may be only digits and the signs * † ‡, glued to a word, not inside a number: any other refuses the definition", async () => {
  for (const [markers, refusal] of [
    ['[{ "page": 1, "printed": "Tres miembros", "marker": "miembros" }]', /"miembros" is not a footnote marker's form/],
    ['[{ "page": 1, "printed": "quórum. Las", "marker": " Las" }]', /" Las" is not a footnote marker's form/],
    ['[{ "page": 1, "printed": "Artículo 6", "marker": "6" }]', /"6" in "Artículo 6" is not glued to a word/],
    ['[{ "page": 1, "printed": "Ley 52", "marker": "2" }]', /"2" in "Ley 52" is not glued to a word/],
    ['[{ "page": 1, "printed": "1", "marker": "1" }]', /"1" in "1" is not glued to a word/],
    ['[{ "page": 1, "printed": "Regla 52.2", "marker": "2" }]', /"2" in "Regla 52\.2" is inside a number/],
    ['[{ "page": 1, "printed": "quórum", "marker": "1" }]', /"quórum" does not end with its marker "1"/],
  ] as const) {
    const library = await huertosWithMarkers(markers);
    assertRefused(await buildLibrary(library), "huertos", refusal);
  }
});

test("the mechanical check fails where the second reading does not show a declared marker where the definition says", async () => {
  const library = await huertosWithMarkers(BOTH);
  const { library: built } = await buildLibrary(library);
  const body = built.bodiesOfLaw.find((b) => b.shortName === "huertos");
  assert.ok(body);
  const read = await readDefinition(join(library, "bodies", "huertos"));
  assert.equal(read.kind, "read");
  const text = await readFile(join(library, "bodies", "huertos", "texto.txt"), "utf8");

  assert.deepEqual(checkWords(read.definition, body, text), { passed: true });
  const outcome = checkWords(read.definition, body, text.replace("quórum.1 Las", "quórum. Las"));
  assert.equal(outcome.passed, false);
  assert.match(outcome.passed ? "" : outcome.difference, /footnote marker "quórum\.1" is found on no line of page 1 of the second reading/);
});

test("the Reglamento del Tribunal Supremo's markers, declared, leave its headings and words as printed without them, and its check passes", async () => {
  // The repository's own library, with rtspr's definition declaring three of its markers and signed with the test passphrase.
  const library = await signedCopyOfRepositoryLibrary();
  const path = join(library, "bodies", "rtspr", "definition.json");
  const definition = JSON.parse(await readFile(path, "utf8"));
  definition.footnoteMarkers = [
    { page: 6, printed: "recomendar1", marker: "1" },
    { page: 74, printed: "curiae23*", marker: "23*" },
    { page: 79, printed: "Especial26", marker: "26" },
  ];
  await writeFile(path, `${JSON.stringify(definition, null, 2)}\n`);
  await signDefinitionWithTestPassphrase(library, "rtspr");

  const { library: built, checkReport } = await buildLibrary(library);
  assert.equal(checkReport.bodiesOfLaw.find((r) => r.shortName === "rtspr")?.check?.passed, true);
  const rtspr = built.bodiesOfLaw.find((b) => b.shortName === "rtspr");
  const regla = (number: string) => rtspr?.provisions.find((p) => p.address.number === number);
  assert.equal(regla("43")?.title, "Comparecencia como amicus curiae");
  assert.equal(regla("51")?.title, "Comisionado Especial");
  const words = (rtspr?.provisions ?? []).flatMap((p) => p.text.map((t) => t.words)).join(" ");
  assert.ok(words.includes("recomendar la expedición de un auto"));
  assert.ok(!words.includes("recomendar1"));
});
