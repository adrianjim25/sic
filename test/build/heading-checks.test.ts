// Test place one: a trial build that passes means no heading went missing
// (issue #195, slice B). A line that opens like a heading and is not read as
// one fails the build, naming its page and line, unless it names a provision
// found elsewhere or the definition declares it; a structure unit with no
// provision under it fails unless declared; every such failure is reported
// together. Skipped numbers and labels printed inside a line are listed only.
//
// The body of law is plazas, invented, its base text a text file each test
// writes, with no signature file yet, as an agent finds a PDF it was handed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { formatTrialReport } from "../../src/library/trial.ts";
import { trialOfPlazasText as plazas } from "../fixtures/trial.ts";

const TITULO = { name: "Título", word: "TÍTULO", number: "[IVX]+", separator: "." };

test("a heading printed with no space after its separator fails, naming its page, line and number", async () => {
  const trial = await plazas(["Artículo 1. Alcance.", "", "Este Reglamento rige las plazas.", "", "Artículo 2.Horario.", "", "Las plazas abren a las seis."]);

  assert.equal(trial.passed, false);
  assert.equal(trial.failures.length, 1);
  assert.deepEqual(trial.failures[0].at, { page: 1, line: 5 });
  assert.match(trial.failures[0].problem, /heading of Artículo 2, which is not among the provisions found: "Artículo 2\.Horario\."/);
  assert.match(trial.failures[0].problem, /notHeadings/);
});

test("a heading demoted because the line before it ends no sentence, whose number is found nowhere, fails", async () => {
  const trial = await plazas(["Artículo 1. Alcance.", "", "Las plazas se rigen por lo que dispone el", "Artículo 7. Este Reglamento rige."]);

  assert.equal(trial.passed, false);
  assert.deepEqual(trial.failures.map((f) => f.at), [{ page: 1, line: 4 }]);
  assert.match(trial.failures[0].problem, /Artículo 7, which is not among the provisions found/);
});

test("a reference wrapped to a line's start, naming a provision found elsewhere, is listed and the build passes", async () => {
  const trial = await plazas([
    "Artículo 1. Alcance.",
    "",
    "Este Reglamento rige las plazas, según el",
    "Artículo 2. Las plazas abren a las seis, como dispone el",
    "artículo 2 de este Reglamento.",
    "",
    "Artículo 2. Horario.",
    "",
    "Las plazas abren a las seis.",
  ]);

  assert.deepEqual(trial.failures, []);
  assert.equal(trial.passed, true);
  assert.deepEqual(trial.report?.readAsText, [{ page: 1, line: 4, words: "Artículo 2. Las plazas abren a las seis, como dispone el" }]);
  assert.deepEqual(trial.report?.wrappedReferences, [{ page: 1, line: 5, words: "artículo 2 de este Reglamento." }]);
  assert.match(formatTrialReport(trial), /## To check against the PDF[\s\S]*page 1, line 5: artículo 2 de este Reglamento\./);
});

test("an unaccented structure word fails; declared under notHeadings, the build passes and lists it", async () => {
  const text = ["TÍTULO I. Primero.", "", "Artículo 1. Alcance.", "", "Texto uno.", "", "TITULO II. Segundo.", "", "Artículo 2. Horario.", "", "Texto dos."];
  const failed = await plazas(text, (definition) => (definition.structure = [TITULO]));

  assert.equal(failed.passed, false);
  assert.deepEqual(failed.failures.map((f) => f.at), [{ page: 1, line: 7 }]);
  assert.match(failed.failures[0].problem, /opens like a Título heading and was not read as one: "TITULO II\. Segundo\."/);

  const declared = await plazas(text, (definition) => {
    definition.structure = [TITULO];
    definition.notHeadings = [{ page: 1, printed: "TITULO II" }];
  });
  assert.deepEqual(declared.failures, []);
  assert.deepEqual(declared.report?.notHeadings, [{ page: 1, line: 7, words: "TITULO II. Segundo." }]);
  assert.deepEqual(declared.body?.provisions.map((p) => p.structure.map((u) => u.number)), [["I"], ["I"]]);
});

test("a line declared under notHeadings is never read as a heading, and a declaration found nowhere fails", async () => {
  const text = ["Artículo 1. Alcance.", "", "Texto uno.", "", "Artículo 702. Ajeno.", "", "Artículo 2. Horario.", "", "Texto dos."];
  const declared = await plazas(text, (definition) => (definition.notHeadings = [{ page: 1, printed: "Artículo 702." }]));
  assert.deepEqual(declared.failures, []);
  assert.deepEqual(declared.body?.provisions.map((p) => p.address.number), ["1", "2"]);
  assert.equal(declared.body?.provisions[0].text.at(-1)?.words, "Artículo 702. Ajeno.");

  const nowhere = await plazas(text, (definition) => (definition.notHeadings = [{ page: 2, printed: "Artículo 702." }]));
  assert.equal(nowhere.passed, false);
  assert.match(nowhere.failures[0].problem, /notHeadings "Artículo 702\." is found on no line of page 2/);
});

test("a structure unit with no provision fails; declared under emptyUnits, the build passes", async () => {
  const text = ["TÍTULO I. Derogado.", "", "TÍTULO II. Vigente.", "", "Artículo 1. Alcance.", "", "Texto."];
  const failed = await plazas(text, (definition) => (definition.structure = [TITULO]));
  assert.equal(failed.passed, false);
  assert.deepEqual(failed.failures.map((f) => f.at), [{ page: 1, line: 1 }]);
  assert.match(failed.failures[0].problem, /^Título I has no provision under it\..*emptyUnits/);

  const declared = await plazas(text, (definition) => {
    definition.structure = [TITULO];
    definition.emptyUnits = [{ level: "Título", number: "I" }];
  });
  assert.deepEqual(declared.failures, []);
  // Its heading is kept where the text prints it, so the mechanical check finds every word.
  assert.deepEqual(declared.body?.provisions[0].emptyUnitsBefore, [[{ level: "Título", number: "I", name: "Derogado." }]]);
});

test("failures of different kinds are reported together, each at its page and line", async () => {
  // "TÍTULO II—" is not the form's separator, and so is read as text; the heading after it then continues no sentence.
  const trial = await plazas(
    ["TÍTULO I. Vacío.", "", "TÍTULO II. Primero.", "", "Artículo 1. Alcance.", "", "Texto uno.", "\f", "TÍTULO III—Segundo", "Artículo 2. Horario.", "", "Texto dos."],
    (definition) => (definition.structure = [TITULO]),
  );

  assert.equal(trial.passed, false);
  assert.deepEqual(trial.failures.map((f) => f.at), [
    { page: 1, line: 1 },
    { page: 2, line: 2 },
    { page: 2, line: 3 },
  ]);
  assert.match(trial.failures[0].problem, /Título I has no provision/);
  assert.match(trial.failures[1].problem, /opens like a Título heading/);
  assert.match(trial.failures[2].problem, /Artículo 2, which is not among the provisions found/);
  assert.match(trial.report?.problem ?? "", /^3 heading checks fail, all listed here\. Page 1, line 1: /);
});

test("numbers that skip or go down, and a label printed inside a line after a sentence's end, are listed and the build passes", async () => {
  const trial = await plazas(
    ["Artículo 1. Alcance.", "", "(a) Uno.", "", "(b) Dos. (c) Tres.", "", "Artículo 3. Horario.", "", "Texto.", "", "Artículo 2. Fiestas.", "", "Texto."],
    (definition) => (definition.incisos = { open: "(", close: ")", sequences: ["a"] }),
  );

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(trial.report?.numberSkips, [
    { after: "1", number: "3", goesDown: false },
    { after: "3", number: "2", goesDown: true },
  ]);
  assert.deepEqual(trial.report?.labelsInsideLines, [{ number: "1", label: "(c)" }]);
});

test("a heading in an ordinal form, read as text because the line before it ends no sentence, fails when its number is found nowhere", async () => {
  const trial = await plazas(["Artículo 1ro. Alcance.", "", "Las plazas se rigen por lo que dispone el", "Artículo 2do. Horario.", "", "Texto dos."], (definition) => {
    definition.provision = { word: "Artículo", number: "\\d+", separator: ["ro.", "do."] };
  });

  assert.equal(trial.passed, false);
  assert.deepEqual(trial.failures.map((f) => f.at), [{ page: 1, line: 4 }]);
  assert.match(trial.failures[0].problem, /heading of Artículo 2, which is not among the provisions found/);

  // One the form does not describe, with no space before its name, is caught by how it opens.
  const glued = await plazas(["Artículo 1ro. Alcance.", "", "Texto uno.", "", "Artículo 2do.Horario.", "", "Texto dos."], (definition) => {
    definition.provision = { word: "Artículo", number: "\\d+", separator: ["ro.", "do."] };
  });
  assert.deepEqual(glued.failures.map((f) => f.at), [{ page: 1, line: 5 }]);
});

test("a heading whose number goes on past the number form, as \"1.1\" or \"1-A\" where the form reads \"1\", fails though provision 1 is found", async () => {
  for (const missing of ["Artículo 1.1. Horario.", "Artículo 1-A. Horario.", "Artículo 1A. Horario."]) {
    const trial = await plazas(["Artículo 1. Alcance.", "", "Texto uno.", "", missing, "", "Texto uno uno.", "", "Artículo 2. Fiestas.", "", "Texto dos."]);

    assert.equal(trial.passed, false, missing);
    assert.deepEqual(trial.failures.map((f) => f.at), [{ page: 1, line: 5 }], missing);
    assert.match(trial.failures[0].problem, /which is not among the provisions found/, missing);
  }
});
