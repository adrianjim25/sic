// Test place one: a set-aside rule that ends before the page does (issue #195,
// slice F). With "until", a rule takes from its "from" line, or from the first
// line of its pages, through the first later line "until" matches, across page
// breaks, and nothing after it. A range that never meets its "until" line fails
// the build. The split and the mechanical check read the range the same way.
//
// The body of law is plazas, invented: its base text a text file each test
// writes, or a PDF drawn from the pages a test gives.

import { test } from "node:test";
import assert from "node:assert/strict";
import { formatTrialReport, trialBuild } from "../../src/library/trial.ts";
import { copyWithUnregisteredPlazas, trialOfPlazasText as plazas } from "../fixtures/trial.ts";

const TITULO = { name: "Título", word: "TÍTULO", number: "[IVX]+", separator: "." };

test("a range inside one page takes from its first line through its last, and the lines after it are the law's", async () => {
  const trial = await plazas(
    ["Artículo 1. Alcance.", "", "Texto uno.", "", "[Inicio de la nota]", "Palabras del editor.", "[Fin de la nota]", "", "Texto dos.", "", "Artículo 2. Horario.", "", "Texto tres."],
    (definition) => (definition.compilersNotes = [{ name: "Nota del editor", from: "^\\[Inicio de la nota\\]$", until: "^\\[Fin de la nota\\]$" }]),
  );

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(trial.report?.setAside[0].taken, [
    { page: 1, line: 5, words: "[Inicio de la nota]" },
    { page: 1, line: 6, words: "Palabras del editor." },
    { page: 1, line: 7, words: "[Fin de la nota]" },
  ]);
  assert.deepEqual(trial.body?.provisions.map((p) => [p.address.number, p.text.map((t) => t.words)]), [
    ["1", ["Texto uno.", "Texto dos."]],
    ["2", ["Texto tres."]],
  ]);
  assert.match(formatTrialReport(trial), /\| Nota del editor \| compiler's note \| every page \| from `\/\^\\\[Inicio de la nota\\\]\$\/` through `\/\^\\\[Fin de la nota\\\]\$\/` \| 3 \|/);
});

test("a range crosses a page break, and one given by its pages and no \"from\" starts at the first line of its first page", async () => {
  const text = ["Exposición de motivos.", "Primer motivo.", "\f", "Segundo motivo.", "Fin de la exposición.", "", "Artículo 1. Alcance.", "", "Texto uno."];
  const withFrom = await plazas(text, (definition) => (definition.frontMatter = [{ name: "Exposición de motivos", from: "^Exposición de motivos\\.$", until: "^Fin de la exposición\\.$" }]));
  const byPages = await plazas(text, (definition) => (definition.frontMatter = [{ name: "Exposición de motivos", pages: { first: 1, last: 2 }, until: "^Fin de la exposición\\.$" }]));

  for (const trial of [withFrom, byPages]) {
    assert.deepEqual(trial.failures, []);
    assert.deepEqual(trial.report?.setAside[0].taken, [
      { page: 1, line: 1, words: "Exposición de motivos." },
      { page: 1, line: 2, words: "Primer motivo." },
      { page: 2, line: 2, words: "Segundo motivo." },
      { page: 2, line: 3, words: "Fin de la exposición." },
    ]);
    assert.deepEqual(trial.body?.provisions.map((p) => [p.address.number, p.text.map((t) => t.words)]), [["1", ["Texto uno."]]]);
  }
});

test("a range that never meets its \"until\" line fails the build, naming the rule and the line it opens on", async () => {
  const text = ["Artículo 1. Alcance.", "", "Texto uno.", "", "[Inicio de la nota]", "Palabras del editor.", "", "Artículo 2. Horario.", "", "Texto dos."];
  const opened = await plazas(text, (definition) => (definition.compilersNotes = [{ name: "Nota del editor", from: "^\\[Inicio de la nota\\]$", until: "^\\[Fin de la nota\\]$" }]));
  assert.equal(opened.passed, false);
  assert.deepEqual(opened.failures.map((f) => f.at), [{ page: 1, line: 5 }]);
  assert.match(opened.failures[0].problem, /the compiler's note rule "Nota del editor" opens a range here that never meets its "until" line, \/\^\\\[Fin de la nota\\\]\$\//);

  // A range bounded by its pages must close on them.
  const bounded = await plazas(["Motivos.", "\f", "Artículo 1. Alcance.", "", "Texto uno.", "Fin."], (definition) => (definition.frontMatter = [{ name: "Motivos", pages: { first: 1, last: 1 }, until: "^Fin\\.$" }]));
  assert.equal(bounded.passed, false);
  assert.deepEqual(bounded.failures.map((f) => f.at), [{ page: 1, line: 1 }]);
  assert.match(bounded.failures[0].problem, /"Motivos" opens a range here that never meets its "until" line/);
});

test("front matter taken by a range holds lines in a heading's form, which are not headings, and its words pass the mechanical check as front matter", async () => {
  const pages = [
    ["Contenido", "TÍTULO I. Disposiciones generales.", "Artículo 1. Alcance.", "Artículo 2. Horario.", "Fin del contenido"],
    ["TÍTULO I. Disposiciones generales.", "", "Artículo 1. Alcance.", "", "Este Reglamento rige las plazas.", "", "Artículo 2. Horario.", "", "Las plazas abren a las seis."],
  ];
  const definition = (d: Record<string, unknown>) => {
    d.structure = [TITULO];
    d.frontMatter = [{ name: "Contenido", from: "^Contenido$", until: "^Fin del contenido$" }];
  };
  const trial = await trialBuild(await copyWithUnregisteredPlazas(pages, { definition }), "plazas");

  assert.deepEqual(trial.failures, []);
  assert.equal(trial.passed, true, "the mechanical check finds the contents' words in the front matter");
  assert.deepEqual(trial.body?.frontMatter, ["Contenido TÍTULO I. Disposiciones generales. Artículo 1. Alcance. Artículo 2. Horario. Fin del contenido"]);
  assert.deepEqual(trial.body?.provisions.map((p) => [p.structure.map((u) => u.number), p.address.number, p.pages]), [
    [["I"], "1", [2]],
    [["I"], "2", [2]],
  ]);
});

test("a range's \"until\" line in a heading's form is the range's, not a heading; the heading after it is read", async () => {
  const trial = await plazas(
    ["Artículo 1. Alcance.", "", "Texto uno.", "", "[Derogados]", "Artículo 2. Derogado.", "", "Artículo 3. Horario.", "", "Texto tres."],
    (definition) => (definition.compilersNotes = [{ name: "Derogados", from: "^\\[Derogados\\]$", until: "^Artículo 2\\." }]),
  );

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(trial.report?.setAside[0].taken.map((t) => t.words), ["[Derogados]", "Artículo 2. Derogado."]);
  assert.deepEqual(trial.body?.provisions.map((p) => p.address.number), ["1", "3"]);
  assert.deepEqual(trial.body?.compilersNotes, ["[Derogados] Artículo 2. Derogado."]);
});
