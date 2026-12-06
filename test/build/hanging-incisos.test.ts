// Test place one: hanging incisos and Spanish letter labels (issue #56), on an
// invented body of law whose base text keeps a PDF's layout
// (fixtures/layout-library/bodies/mercados). Every paragraph expected is
// written out by hand from its text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { buildLibrary } from "../../src/library/build.ts";
import type { Paragraph } from "../../src/library/build.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { signChangedBaseText } from "../fixtures/passphrase.ts";
import { changeDefinition } from "../fixtures/trial.ts";

const MERCADOS = fileURLToPath(new URL("../fixtures/layout-library/bodies/mercados", import.meta.url));

/** The fixture library with mercados copied in, its text and definition perhaps changed, and signed with the test passphrase. */
async function libraryWithMercados(change: (text: string) => string = (text) => text, definition?: (definition: Record<string, unknown>) => void): Promise<string> {
  const library = await copyOfFixture();
  await cp(MERCADOS, join(library, "bodies", "mercados"), { recursive: true });
  if (definition) await changeDefinition(join(library, "bodies", "mercados", "definition.json"), definition);
  const baseText = join(library, "bodies", "mercados", "texto.txt");
  await writeFile(baseText, change(await readFile(baseText, "utf8")));
  await signChangedBaseText(library, "mercados", baseText);
  return library;
}

const built = await buildLibrary(await libraryWithMercados());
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

// A reference wrapped after an abbreviation, on the second page, whose lines stand a column further right.
const LAST_LINE = " (b) El Alcalde podrá extender el horario en días de fiesta.\n";
const WRAPPED = "\n Sección 1.4.- Remisión.\n (a) Véase el apartado Núm.\n     (b) del reglamento.\n";

async function remision(change: (text: string) => string, definition?: (definition: Record<string, unknown>) => void): Promise<Paragraph[] | undefined> {
  const { library: rebuilt, checkReport } = await buildLibrary(await libraryWithMercados(change, definition));
  assert.equal(checkReport.bodiesOfLaw.find((r) => r.shortName === "mercados")?.problem, undefined);
  return rebuilt.bodiesOfLaw.find((body) => body.shortName === "mercados")?.provisions.find((p) => p.address.number === "1.4")?.text;
}

test("a label where a hanging inciso's lines continue, after a line ending with a declared abbreviation, is a wrapped reference that continues it", async () => {
  const added = (text: string) => {
    assert.equal(text.split(LAST_LINE).length, 2);
    return text.replace(LAST_LINE, () => LAST_LINE + WRAPPED);
  };
  assert.deepEqual(await remision(added), [{ inciso: "(a)", depth: 0, words: "(a) Véase el apartado Núm. (b) del reglamento." }]);
});

test("after a wrapped reference, a real label at the inciso's own column opens the next inciso", async () => {
  const added = (text: string) => {
    assert.equal(text.split(LAST_LINE).length, 2);
    return text.replace(LAST_LINE, () => `${LAST_LINE}${WRAPPED} (b) Otro.\n`);
  };
  assert.deepEqual(await remision(added), [
    { inciso: "(a)", depth: 0, words: "(a) Véase el apartado Núm. (b) del reglamento." },
    { inciso: "(b)", depth: 0, words: "(b) Otro." },
  ]);
});

/** Sección 1.4 added to the end of the second page, as `lines` (each printed a column further right, as that page is). */
function withSeccion14(lines: string[]): (text: string) => string {
  return (text) => {
    assert.equal(text.split(LAST_LINE).length, 2);
    return text.replace(LAST_LINE, () => `${LAST_LINE}\n${lines.map((line) => ` ${line}`).join("\n")}\n`);
  };
}

test("labels at a hanging inciso's continuation column after a line that ends a sentence open nested incisos", async () => {
  assert.deepEqual(
    await remision(withSeccion14(["Sección 1.4.- Prueba.", "(a) Incluye:", "    (1) Primero;", "    (2) Segundo.", "(b) Otro."])),
    [
      { inciso: "(a)", depth: 0, words: "(a) Incluye:" },
      { inciso: "(a)(1)", depth: 0, words: "(1) Primero;" },
      { inciso: "(a)(2)", depth: 0, words: "(2) Segundo." },
      { inciso: "(b)", depth: 0, words: "(b) Otro." },
    ],
  );
});

test("\"(i)\" is read as a letter or a roman numeral by its place in the sequence", async () => {
  const lines = ["Sección 1.4.- Prueba.", "(a) Uno:", "    (i) primero;", "    (ii) segundo.", ...["b", "c", "d", "e", "f", "g", "h", "i", "j"].map((l) => `(${l}) Otro.`)];
  // mercados' definition is given roman numerals as a third sequence, so "(i)" belongs to two.
  const roman = (definition: Record<string, unknown>) => ((definition.incisos as { sequences: unknown[] }).sequences.push("i"));
  const incisos = (await remision(withSeccion14(lines), roman))?.map((p) => p.inciso);
  // Under (a) it begins a list: the roman numeral one. After (h) it is the letter i.
  assert.deepEqual(incisos, ["(a)", "(a)(i)", "(a)(ii)", "(b)", "(c)", "(d)", "(e)", "(f)", "(g)", "(h)", "(i)", "(j)"]);
});

test("a label that skips ahead in its sequence is read as the next one, and the check report lists it", async () => {
  const { library: rebuilt, checkReport } = await buildLibrary(await libraryWithMercados(withSeccion14(["Sección 1.4.- Prueba.", "(a) Uno.", "(c) Tres."])));
  const seccion = rebuilt.bodiesOfLaw.find((body) => body.shortName === "mercados")?.provisions.find((p) => p.address.number === "1.4");
  assert.deepEqual(seccion?.text.map((p) => p.inciso), ["(a)", "(c)"]);
  assert.deepEqual(checkReport.bodiesOfLaw.find((r) => r.shortName === "mercados")?.skippedLabels, [{ number: "1.4", label: "(c)", follows: "(a)" }]);
});

test("a heading's form after a line that ends with a declared abbreviation is read as text, and the check report lists it", async () => {
  const { library: rebuilt, checkReport } = await buildLibrary(
    await libraryWithMercados(withSeccion14(["Sección 1.4.- Remisión.", "(a) Véase el apartado Núm.", "Sección 1.2.- de esta Ordenanza."])),
  );
  const report = checkReport.bodiesOfLaw.find((r) => r.shortName === "mercados");
  assert.equal(report?.problem, undefined);
  assert.deepEqual(report?.readAsText.map((r) => r.words), ["Sección 1.2.- de esta Ordenanza."]);
  const remitida = rebuilt.bodiesOfLaw.find((body) => body.shortName === "mercados")?.provisions.find((p) => p.address.number === "1.4");
  assert.deepEqual(remitida?.text, [{ inciso: "(a)", depth: 0, words: "(a) Véase el apartado Núm. Sección 1.2.- de esta Ordenanza." }]);
});

const ROMAN = (definition: Record<string, unknown>) => ((definition.incisos as { sequences: unknown[] }).sequences.push("i"));

test("two labels opening one paragraph open two incisos, and the next numeral follows the first", async () => {
  const paragraphs = await remision(withSeccion14(["Sección 1.4.- Prueba.", "(a)(i) Entregar copia;", "(ii) enviar copia."]), ROMAN);
  assert.deepEqual(paragraphs?.map((p) => [p.inciso, p.words]), [
    ["(a)(i)", "(a)(i) Entregar copia;"],
    ["(a)(ii)", "(ii) enviar copia."],
  ]);
});

test("a roman \"(i)\" printed deeper than \"(h)\" begins a sequence under it; a letter \"(i)\" at its depth stays a letter", async () => {
  const letters = ["a", "b", "c", "d", "e", "f", "g", "h"].map((l) => `(${l}) Otro.`);
  const deeper = await remision(withSeccion14(["Sección 1.4.- Prueba.", ...letters, "    (i) primero;", "    (ii) segundo."]), ROMAN);
  assert.deepEqual(deeper?.slice(7).map((p) => p.inciso), ["(h)", "(h)(i)", "(h)(ii)"]);
  const same = await remision(withSeccion14(["Sección 1.4.- Prueba.", ...letters, "(i) Otro."]), ROMAN);
  assert.deepEqual(same?.slice(7).map((p) => p.inciso), ["(h)", "(i)"]);
});

test("a wrapped reference \"(j)(2)—o…\" that cannot begin a sequence stays text", async () => {
  const paragraphs = await remision(withSeccion14(["Sección 1.4.- Prueba.", "(a) Aplica a los incisos", "(j)(2)—o más."]), ROMAN);
  assert.deepEqual(paragraphs, [{ inciso: "(a)", depth: 0, words: "(a) Aplica a los incisos (j)(2)—o más." }]);
});

test("a wrapped reference \"(b)(1)—o…\" after a line that ends no sentence stays text, as one with a numeral that begins a sequence", async () => {
  const paragraphs = await remision(withSeccion14(["Sección 1.4.- Prueba.", "(a) Aplica a los incisos", "(b)(1)—o más."]), ROMAN);
  assert.deepEqual(paragraphs, [{ inciso: "(a)", depth: 0, words: "(a) Aplica a los incisos (b)(1)—o más." }]);
});
