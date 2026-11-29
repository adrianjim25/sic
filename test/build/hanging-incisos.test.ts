// Test place one: hanging incisos and Spanish letter labels (issue #56), on an
// invented body of law whose base text keeps a PDF's layout
// (fixtures/layout-library/bodies/mercados). Every paragraph expected is
// written out by hand from its text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cp } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildLibrary } from "../../src/library/build.ts";
import type { Paragraph } from "../../src/library/build.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { signChangedBaseText } from "../fixtures/passphrase.ts";

const MERCADOS = fileURLToPath(new URL("../fixtures/layout-library/bodies/mercados", import.meta.url));

const library = await copyOfFixture();
await cp(MERCADOS, join(library, "bodies", "mercados"), { recursive: true });
await signChangedBaseText(library, "mercados", join(library, "bodies", "mercados", "texto.txt"));
const built = await buildLibrary(library);
const mercados = built.library.bodiesOfLaw.find((body) => body.shortName === "mercados");
const report = built.checkReport.bodiesOfLaw.find((r) => r.shortName === "mercados");

function paragraphsOf(number: string): Paragraph[] | undefined {
  return mercados?.provisions.find((p) => p.address.number === number)?.text;
}

test("the layout-kept text is split and passes the mechanical check, which accounts for every word", () => {
  assert.equal(report?.problem, undefined);
  assert.equal(report?.check?.passed, true);
  assert.deepEqual(
    mercados?.provisions.map((p) => [p.address.number, p.title, p.pages]),
    [
      ["1.1", "Título.", [1]],
      ["1.2", "Definiciones.", [1, 2]],
      ["1.3", "Horario.", [2]],
    ],
  );
  assert.deepEqual(report?.setAside.map(({ rule, lines }) => [rule.name, lines]), [
    ["Running header", 2],
    ["Page number", 2],
  ]);
});

test("a plain paragraph has its first line indented and the rest at the left edge; a label at the left edge that goes on a sentence opens nothing", () => {
  assert.deepEqual(paragraphsOf("1.1"), [
    {
      depth: 0,
      words: "Esta Ordenanza se conocerá como la Ordenanza de Mercados de Villa Inventada. Sus términos se definen en el inciso (a) y siguientes de la Sección 1.2.",
    },
  ]);
});

test("a hanging inciso's lines continue it, a nested one hangs deeper, and one runs on across a page break with excluded lines between", () => {
  assert.deepEqual(paragraphsOf("1.2"), [
    { depth: 0, words: "Para fines de esta Ordenanza, los siguientes términos tendrán el significado que se indica:" },
    { inciso: "(a)", depth: 0, words: "(a) Alcalde — Significa el primer ejecutivo del municipio." },
    { inciso: "(b)", depth: 0, words: "(b) Comerciante — Significa toda persona que vende en un mercado, incluidos:" },
    { inciso: "(b)(1)", depth: 1, words: "(1) los vendedores de frutas y verduras que ocupan un puesto fijo;" },
    { inciso: "(b)(2)", depth: 1, words: "(2) los vendedores ambulantes que tienen permiso del Alcalde; y" },
    { inciso: "(b)(3)", depth: 1, words: "(3) los artesanos." },
    { inciso: "(c)", depth: 0, words: "(c) Mercado — Significa un lugar público de venta." },
    { inciso: "(ch)", depth: 0, words: "(ch) Chinchorro — Significa un puesto de comida al aire libre." },
    { inciso: "(d)", depth: 0, words: "(d) Departamento — Significa el Departamento de Desarrollo Económico." },
    { inciso: "(e)", depth: 0, words: "(e)Puesto — Significa el espacio asignado a un comerciante." },
  ]);
});

test("(a), (b), (c), (ch), (d) read as one sequence with nothing skipped", () => {
  assert.deepEqual(report?.skippedLabels, []);
});

test("a hanging inciso just after a heading opens the provision's text and is no part of the heading's title", () => {
  assert.deepEqual(paragraphsOf("1.3"), [
    { inciso: "(a)", depth: 0, words: "(a) Los mercados abrirán a las seis de la mañana y cerrarán a las seis de la tarde." },
    { inciso: "(b)", depth: 0, words: "(b) El Alcalde podrá extender el horario en días de fiesta." },
  ]);
});

test("the fixture bodies of law, whose text does not hang, split as before", () => {
  assert.deepEqual(built.library.bodiesOfLaw.map((body) => body.shortName), ["huertos", "mercados", "riego"]);
  assert.deepEqual(
    built.checkReport.bodiesOfLaw.filter((r) => r.shortName !== "mercados").map((r) => [r.shortName, r.problem, r.check?.passed]),
    [
      ["huertos", undefined, true],
      ["riego", undefined, true],
    ],
  );
});
