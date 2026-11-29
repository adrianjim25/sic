// Test place one: front matter, and compiler's notes marked inside a
// provision's text and heading, in the main fixture (issue #57). The words
// expected are written by hand in huertos-expected.ts and huertos-notes.ts.

import { test } from "node:test";
import assert from "node:assert/strict";

import { buildLibrary, serializeLibrary } from "../../src/library/build.ts";
import { HUERTOS_PROVISIONS } from "../fixtures/huertos-expected.ts";
import { FRONT_MATTER, NOTE_ON_A_HEADING, NOTE_ON_ITS_OWN, copyOfFixtureWithNotes } from "../fixtures/huertos-notes.ts";

const built = await buildLibrary(await copyOfFixtureWithNotes());
const huertos = built.library.bodiesOfLaw.find((body) => body.shortName === "huertos");
const report = built.checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos");

test("the base text with front matter and compiler's notes passes the mechanical check and is served", () => {
  assert.equal(report?.problem, undefined);
  assert.equal(report?.check?.passed, true);
  assert.ok(huertos, "huertos is in the Library");
});

test("every provision keeps its full title and words, with none of a note's words in either", () => {
  assert.deepEqual(
    huertos?.provisions.map(({ address, title, structure, text }) => ({ number: address.number, title, structure, text: text.map((p) => p.words) })),
    HUERTOS_PROVISIONS,
  );
});

test("a note that opens on a provision's heading line and closes on the next is kept with that provision", () => {
  const solicitud = huertos?.provisions.find((p) => p.address.number === "5");
  assert.equal(solicitud?.title, "Solicitud de permiso.");
  assert.deepEqual(solicitud?.compilersNotes, [NOTE_ON_A_HEADING]);
});

test("a note standing on its own line between two paragraphs is kept with the provision it is in", () => {
  const proposito = huertos?.provisions.find((p) => p.address.number === "2");
  assert.deepEqual(proposito?.compilersNotes, [NOTE_ON_ITS_OWN]);
});

test("a provision with no note has no compiler's notes, and no note is left with the body of law as a whole", () => {
  const withNotes = huertos?.provisions.filter((p) => p.compilersNotes !== undefined).map((p) => p.address.number);
  assert.deepEqual(withNotes, ["2", "5"]);
  assert.deepEqual(huertos?.compilersNotes, []);
});

test("no note's words are anywhere in a provision's record but its compiler's notes", () => {
  const record = serializeLibrary({ bodiesOfLaw: huertos ? [{ ...huertos, provisions: huertos.provisions.map(({ compilersNotes: _, ...rest }) => rest) }] : [] });
  for (const words of ["enmendado", "Ley 9-2024", "añadido", "Ley 7-2023", "[Nota:"]) assert.ok(!record.includes(words), `"${words}" is not in the record`);
});

test("the front matter is kept before the first provision, with no address", () => {
  assert.deepEqual(huertos?.frontMatter, FRONT_MATTER);
  assert.deepEqual(huertos?.provisions[0].pages, [2]);
});

test("the check report lists each compiler's note found by its marks, with its provision and page", () => {
  assert.deepEqual(report?.compilersNotesInText, [
    { markName: "The Junta's bracketed notes", address: "huertos 2", page: 2, words: NOTE_ON_ITS_OWN },
    { markName: "The Junta's bracketed notes", address: "huertos 5", page: 2, words: NOTE_ON_A_HEADING },
  ]);
});

test("a note outside any provision sets the base text aside, and says where it is", async () => {
  const library = await copyOfFixtureWithNotes((text) => text.replace("CAPÍTULO 2. Permisos\n", "CAPÍTULO 2. Permisos [Nota: Capítulo nuevo.]\n"), { marksWhenSigned: false });
  const { library: rebuilt, checkReport } = await buildLibrary(library);
  assert.deepEqual(rebuilt.bodiesOfLaw.map((body) => body.shortName), ["riego"]);
  const problem = checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem ?? "";
  assert.match(problem, /compiler's note outside any provision/);
  assert.match(problem, /page 2 line \d+/);
  assert.match(problem, /\[Nota: Capítulo nuevo\.\]/);
});

test("a note that never closes sets the base text aside, and says where it opens", async () => {
  const library = await copyOfFixtureWithNotes((text) => text.replace("seis meses.", "seis meses. [Nota: sin cierre"), { marksWhenSigned: false });
  const { library: rebuilt, checkReport } = await buildLibrary(library);
  assert.deepEqual(rebuilt.bodiesOfLaw.map((body) => body.shortName), ["riego"]);
  const problem = checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem ?? "";
  assert.match(problem, /never closes/);
  assert.match(problem, /\[Nota: sin cierre/);
});

test("a page that holds only the rest of a provision's note is one of the pages the provision came from", async () => {
  // Artículo 6, the last provision, ends with a note that runs on to a page of its own.
  const library = await copyOfFixtureWithNotes((text) => text.replace("seis meses.\n", "seis meses. [Nota: Este Artículo\n\fno ha sido enmendado.]\n"));
  const { library: rebuilt } = await buildLibrary(library);
  const revocacion = rebuilt.bodiesOfLaw.find((body) => body.shortName === "huertos")?.provisions.find((p) => p.address.number === "6");
  assert.deepEqual(revocacion?.compilersNotes, ["[Nota: Este Artículo no ha sido enmendado.]"]);
  assert.deepEqual(revocacion?.pages, [2, 3]);
});

test("a note inside a heading's title that runs on to the next line leaves the whole title, and the text after it as it was", async () => {
  const library = await copyOfFixtureWithNotes((text) => text.replace("Artículo 6.- Revocación.\n", "Artículo 6.- Revocación [Nota: comentario\ncontinuado] de permisos.\n"));
  const { library: rebuilt, checkReport } = await buildLibrary(library);
  assert.equal(checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem, undefined);
  const revocacion = rebuilt.bodiesOfLaw.find((body) => body.shortName === "huertos")?.provisions.find((p) => p.address.number === "6");
  assert.equal(revocacion?.title, "Revocación de permisos.");
  assert.deepEqual(revocacion?.text.map((p) => p.words), [
    "La Junta podrá revocar un permiso por voto unánime de sus miembros cuando el huerto quede abandonado por más de seis meses.",
  ]);
  assert.deepEqual(revocacion?.compilersNotes, ["[Nota: comentario continuado]"]);
});

test("cutting a note out puts no space where there was none, and keeps one where there was", async () => {
  const library = await copyOfFixtureWithNotes((text) =>
    text
      .replace("compuesta  por cinco\nmiembros nombrados por el Alcalde.", "compuesta  por [Nota: uno]  cinco\nmiembros nom[Nota: dos]brados por el Alcalde[Nota: tres].")
      .replace("Artículo 4.- Creación de la Junta.\n", "Artículo 4.- Creación de la Jun[Nota: cuatro\ncinco]ta.\n"),
  );
  const { library: rebuilt, checkReport } = await buildLibrary(library);
  assert.equal(checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem, undefined);
  const creacion = rebuilt.bodiesOfLaw.find((body) => body.shortName === "huertos")?.provisions.find((p) => p.address.number === "4");
  assert.equal(creacion?.title, "Creación de la Junta.");
  assert.deepEqual(creacion?.text.map((p) => p.words), [
    "Se crea la Junta de Huertos Comunitarios, compuesta por cinco miembros nombrados por el Alcalde.",
  ]);
  assert.deepEqual(creacion?.compilersNotes, ["[Nota: cuatro cinco]", "[Nota: uno]", "[Nota: dos]", "[Nota: tres]"]);
});

test("a new heading's note that runs on to the next page adds that page to the new provision, never the one before", async () => {
  const library = await copyOfFixtureWithNotes((text) =>
    text.replace("\nArtículo 2.- Propósito.\n", "\n\fArtículo 2.- Propósito [Nota: empieza\n\ftermina] entero.\n"),
  );
  const { library: rebuilt, checkReport } = await buildLibrary(library);
  assert.equal(checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem, undefined);
  const provisions = rebuilt.bodiesOfLaw.find((body) => body.shortName === "huertos")?.provisions;
  const titulo = provisions?.find((p) => p.address.number === "1");
  const proposito = provisions?.find((p) => p.address.number === "2");
  assert.deepEqual(titulo?.pages, [2]);
  assert.equal(proposito?.title, "Propósito entero.");
  assert.deepEqual(proposito?.pages, [3, 4]);
  assert.deepEqual(proposito?.compilersNotes, ["[Nota: empieza termina]", NOTE_ON_ITS_OWN]);
});
