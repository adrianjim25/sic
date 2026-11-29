// Test place one: a second cite printed in a provision's heading, held apart
// from its title (issue #59), in the main fixture. The cites expected are
// written by hand in huertos-cites.ts; the titles and words in
// huertos-expected.ts.

import { test } from "node:test";
import assert from "node:assert/strict";

import { buildLibrary } from "../../src/library/build.ts";
import { FIXTURE_LIBRARY } from "../fixtures/copy.ts";
import { SOBRE, copyOfFixtureWithMercados } from "../fixtures/mercados-copy.ts";
import { HUERTOS_PROVISIONS } from "../fixtures/huertos-expected.ts";
import { HUERTOS_CITES, NOTE_AFTER_A_CITE, copyOfFixtureWithCites } from "../fixtures/huertos-cites.ts";
import { NOTE_ON_A_HEADING } from "../fixtures/huertos-notes.ts";

const built = await buildLibrary(await copyOfFixtureWithCites());
const huertos = built.library.bodiesOfLaw.find((body) => body.shortName === "huertos");
const report = built.checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos");

test("the base text with second cites passes the mechanical check, which accounts for the cites' words", () => {
  assert.equal(report?.problem, undefined);
  assert.equal(report?.check?.passed, true);
});

test("each provision whose heading prints a cite holds it as printed, with its parts; a cite broken across two lines is held whole, with single spaces", () => {
  assert.deepEqual(
    Object.fromEntries(huertos?.provisions.map((p) => [p.address.number, p.secondCite]) ?? []),
    HUERTOS_CITES,
  );
  assert.equal(huertos?.secondCiteName, "L.P.R.A.");
});

test("no title holds any of a cite's words, and every title and provision's words are as before", () => {
  assert.deepEqual(
    huertos?.provisions.map(({ address, title, structure, text }) => ({ number: address.number, title, structure, text: text.map((p) => p.words) })),
    HUERTOS_PROVISIONS,
  );
});

test("a cite followed on its line by a compiler's note is held, and the note is set aside as a compiler's note", () => {
  const creacion = huertos?.provisions.find((p) => p.address.number === "4");
  assert.equal(creacion?.secondCite?.printed, "(99 L.P.R.A. § 104)");
  assert.deepEqual(creacion?.compilersNotes, [NOTE_AFTER_A_CITE]);
});

test("a heading that prints a compiler's note and no cite has no second cite, and the check report lists it", () => {
  const solicitud = huertos?.provisions.find((p) => p.address.number === "5");
  assert.equal(solicitud?.secondCite, undefined);
  assert.deepEqual(solicitud?.compilersNotes, [NOTE_ON_A_HEADING]);
  assert.deepEqual(report?.withoutSecondCite, ["huertos 5"]);
});

test("a cite is no part of an address or an identity", () => {
  assert.deepEqual(
    huertos?.provisions.map((p) => [p.address, p.identity.numberOnEntry]),
    ["1", "2", "3", "4", "4-A", "5", "6"].map((number) => [{ bodyOfLaw: "huertos", number }, number]),
  );
});

test("a body of law whose definition declares no second cite is unchanged: no cite, no name, no list", async () => {
  const { library, checkReport } = await buildLibrary(FIXTURE_LIBRARY);
  const riego = library.bodiesOfLaw.find((body) => body.shortName === "riego");
  assert.ok(riego);
  assert.equal("secondCiteName" in riego, false);
  assert.ok(riego.provisions.every((p) => !("secondCite" in p)));
  assert.equal("withoutSecondCite" in (checkReport.bodiesOfLaw.find((r) => r.shortName === "riego") ?? {}), false);
});

test("a text line that ends with a whole cite is never taken into the heading before it", async () => {
  const { library } = await buildLibrary(
    await copyOfFixtureWithCites((text) =>
      text.replace("Artículo 6.- Revocación. (99 L.P.R.A. § 106)\nLa Junta podrá", "Artículo 6.- Revocación.\nLa Junta (99 L.P.R.A. § 104)\npodrá"),
    ),
  );
  const revocacion = library.bodiesOfLaw.find((body) => body.shortName === "huertos")?.provisions.find((p) => p.address.number === "6");
  assert.equal(revocacion?.title, "Revocación.");
  assert.equal(revocacion?.secondCite, undefined);
  assert.equal(revocacion?.text[0]?.words.startsWith("La Junta (99 L.P.R.A. § 104) podrá revocar"), true);
});

test("a cite wrapped whole on to the line after its heading is held, and the provision's words are as before", async () => {
  const { library } = await buildLibrary(
    await copyOfFixtureWithCites((text) => text.replace("Artículo 6.- Revocación. (99 L.P.R.A. § 106)\n", "Artículo 6.- Revocación.\n(99 L.P.R.A. § 106)\n")),
  );
  const revocacion = library.bodiesOfLaw.find((body) => body.shortName === "huertos")?.provisions.find((p) => p.address.number === "6");
  assert.equal(revocacion?.title, "Revocación.");
  assert.deepEqual(revocacion?.secondCite, HUERTOS_CITES["6"]);
  assert.deepEqual(revocacion?.text.map((p) => p.words), HUERTOS_PROVISIONS.find((p) => p.number === "6")?.text);
});

test("a cite broken across a page break, in a text that splits paragraphs on blank lines, is held whole", async () => {
  const { library } = await buildLibrary(
    await copyOfFixtureWithCites((text) => text.replace("Artículo 2.- Propósito. (99 L.P.R.A. §\n102)\n", "Artículo 2.- Propósito. (99 L.P.R.A. §\n\f102)\n")),
  );
  const proposito = library.bodiesOfLaw.find((body) => body.shortName === "huertos")?.provisions.find((p) => p.address.number === "2");
  assert.equal(proposito?.title, "Propósito.");
  assert.deepEqual(proposito?.secondCite, HUERTOS_CITES["2"]);
  assert.deepEqual(proposito?.text.map((p) => p.words), HUERTOS_PROVISIONS.find((p) => p.number === "2")?.text);
  assert.deepEqual(proposito?.pages, [2, 3]);
});

/** Sección 1.4 of mercados, as built with `lines` added to its text. */
async function mercadosSeccion14(lines: string[]) {
  const { library, checkReport } = await buildLibrary(await copyOfFixtureWithMercados(lines));
  assert.equal(checkReport.bodiesOfLaw.find((r) => r.shortName === "mercados")?.problem, undefined);
  return library.bodiesOfLaw.find((body) => body.shortName === "mercados")?.provisions.find((p) => p.address.number === "1.4");
}

test("in a layout-kept text, a cite that a running-on title introduces is held whole, though its last line stands at a paragraph's indent", async () => {
  const seccion = await mercadosSeccion14([
    "Sección 1.4.- Un título que sigue",
    "                         en la otra línea (99 L.P.R.A. §",
    "    104)",
    "    Texto de la sección.",
  ]);
  assert.equal(seccion?.title, "Un título que sigue en la otra línea");
  assert.deepEqual(seccion?.secondCite, { printed: "(99 L.P.R.A. § 104)", title: "99", section: "104" });
  assert.deepEqual(seccion?.text, [{ depth: 0, words: "Texto de la sección." }]);
});

test("a cite-looking string inside a title that runs on stays in the title, and the real cite after it is held whole", async () => {
  const seccion = await mercadosSeccion14(SOBRE);
  assert.equal(seccion?.title, "Sobre (99 L.P.R.A. § 101) y su alcance");
  assert.deepEqual(seccion?.secondCite, { printed: "(99 L.P.R.A. § 104)", title: "99", section: "104" });
  assert.deepEqual(seccion?.text, [{ depth: 0, words: "Texto." }]);
});
