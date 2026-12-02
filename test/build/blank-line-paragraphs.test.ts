// Test place one: a PDF whose paragraphs are separated by blank lines, as the
// Reglamento del Tribunal Supremo's are (issue #143). A heading's name may run
// on to the next line when the definition says so, an inciso stands as deep as
// it is nested, and the blank lines around a page's foot do not cut a
// paragraph that goes on at the top of the next page.

import { test } from "node:test";
import assert from "node:assert/strict";

import { trialBuild } from "../../src/library/trial.ts";
import { copyWithUnregisteredPlazas } from "../fixtures/trial.ts";

/** Plazas as split from `pages`, its definition changed by `definition`; the trial must pass. */
async function plazas(pages: string[][], definition: (definition: Record<string, unknown>) => void = () => {}) {
  const library = await copyWithUnregisteredPlazas(pages, {
    definition: (d) => {
      d.exclusions = [{ name: "Page number", line: "^\\d+$" }];
      d.incisos = { open: "(", close: ")", sequences: ["a", "1"] };
      definition(d);
    },
  });
  const trial = await trialBuild(library, "plazas");
  assert.deepEqual(trial.failures, []);
  return trial.body?.provisions ?? [];
}

const HEADINGS = [
  "Artículo 1. Un nombre que no cabe en una sola línea y sigue",
  "en la próxima",
  "",
  "Este Reglamento rige las plazas.",
  "",
  "Artículo 2. Horario.",
  "Las plazas abren a las seis.",
];

test("with headingNamesRunOn, a line right after a heading's line continues its name, and a blank line ends it", async () => {
  const [alcance, horario] = await plazas([HEADINGS], (d) => (d.paragraphs = { startsAt: "blank line", headingNamesRunOn: true }));
  assert.equal(alcance.title, "Un nombre que no cabe en una sola línea y sigue en la próxima");
  assert.deepEqual(alcance.text.map((p) => p.words), ["Este Reglamento rige las plazas."]);
  // Without a blank line after the heading's line, the text would be read as the name: so it is only where the definition says.
  assert.equal(horario.title, "Horario. Las plazas abren a las seis.");
});

test("without headingNamesRunOn, a heading's name is its line alone, and the next line begins the text", async () => {
  const [alcance, horario] = await plazas([HEADINGS]);
  assert.equal(alcance.title, "Un nombre que no cabe en una sola línea y sigue");
  assert.equal(horario.title, "Horario.");
  assert.deepEqual(horario.text.map((p) => p.words), ["Las plazas abren a las seis."]);
});

test("an inciso inside an inciso stands deeper, and a paragraph indented under it as deep as it", async () => {
  const [articulo] = await plazas([
    [
      "Artículo 1. Alcance.",
      "",
      "(a) Las plazas:",
      "",
      "       (1) abren a las seis;",
      "",
      "       Salvo en días de fiesta.",
      "",
      "(b) Cierran a la medianoche.",
      "",
      "Este Reglamento rige las plazas.",
    ],
  ]);
  assert.deepEqual(articulo.text, [
    { inciso: "(a)", depth: 0, words: "(a) Las plazas:" },
    { inciso: "(a)(1)", depth: 1, words: "(1) abren a las seis;" },
    { depth: 1, words: "Salvo en días de fiesta." },
    { inciso: "(b)", depth: 0, words: "(b) Cierran a la medianoche." },
    { depth: 0, words: "Este Reglamento rige las plazas." },
  ]);
});

test("a paragraph whose last line on a page ends no sentence goes on over the page's foot; one that ends a sentence, or a page that opens with an inciso, begins anew", async () => {
  const [articulo] = await plazas([
    ["Artículo 1. Alcance.", "", "Las plazas abren a las seis y cierran", "", "", "1"],
    ["a la medianoche.", "", "", "2"],
    ["Cada plaza tiene un administrador. Este", "", "3"],
    ["(a) atiende las quejas, o", "", "4"],
    ["(b) las refiere a la Junta.", "", "5"],
  ]);
  assert.deepEqual(articulo.text.map((p) => p.words), [
    "Las plazas abren a las seis y cierran a la medianoche.",
    "Cada plaza tiene un administrador. Este",
    "(a) atiende las quejas, o",
    "(b) las refiere a la Junta.",
  ]);
  assert.deepEqual(articulo.pages, [1, 2, 3, 4, 5]);
});

test("a heading at the top of a page begins its provision, though the last line before it ends no sentence", async () => {
  const [alcance, horario] = await plazas([
    ["Artículo 1. Alcance.", "", "Las plazas abren a las seis, salvo", "", "1"],
    ["Artículo 2. Horario.", "", "Las plazas cierran a la medianoche.", "", "2"],
  ]);
  assert.deepEqual(alcance.text.map((p) => p.words), ["Las plazas abren a las seis, salvo"]);
  assert.equal(horario.title, "Horario.");
  assert.deepEqual(horario.text.map((p) => p.words), ["Las plazas cierran a la medianoche."]);
});
