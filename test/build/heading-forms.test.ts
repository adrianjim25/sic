// Test place one: a definition can describe headings as statutes print them
// (issue #195, slice C), and a definition without the new fields reads as
// before. Each test builds an invented Spanish code with Libro, Título,
// Capítulo and Sección, and asserts the headings found and that the
// mechanical check, which compares every heading word as printed, passes.

import { test } from "node:test";
import assert from "node:assert/strict";
import type { TrialBuild } from "../../src/library/trial.ts";
import { formatTrialReport } from "../../src/library/trial.ts";
import { join } from "node:path";

import { readBodyOfLawForRegister } from "../../src/library/build.ts";
import { signWithTestPassphrase } from "../fixtures/passphrase.ts";
import { copyWithPlazasText, trialOfPlazasText } from "../fixtures/trial.ts";

const ARTICULO = { word: "Artículo", number: "\\d+", separator: ". —" };
const LIBRO = { name: "Libro", word: "LIBRO", number: "PRIMERO|SEGUNDO", separator: "." };
const TITULO = { name: "Título", word: "TÍTULO", number: "[IVX]+", separator: ". —" };
const CAPITULO = { name: "Capítulo", word: "CAPÍTULO", number: "[IVX]+", separator: ". —" };
const SECCION = { name: "Sección", word: "SECCIÓN", number: "PRIMERA|SEGUNDA", separator: " —" };

/** The trial build of the code, its provisions headed by ARTICULO unless `definition` says otherwise, with the levels given. */
function code(lines: string[], structure: Record<string, unknown>[], definition?: (definition: Record<string, unknown>) => void): Promise<TrialBuild> {
  return trialOfPlazasText(lines, (parsed) => {
    parsed.provision = ARTICULO;
    parsed.structure = structure;
    definition?.(parsed);
  });
}

/** Every heading found, as "level number: title". */
function headingsOf(trial: TrialBuild): string[] {
  return (trial.report?.headings ?? []).map(({ level, number, title }) => `${level} ${number}: ${title}`);
}

test("a level with several words reads each, and the check compares each heading's word as printed", async () => {
  const trial = await code(
    ["SECCIÓN PRIMERA — Una.", "", "Artículo 1. — Alcance.", "", "Texto uno.", "", "SECCION SEGUNDA — Dos.", "", "Artículo 2. — Horario.", "", "Texto dos."],
    [{ ...SECCION, word: ["SECCIÓN", "SECCION"] }],
  );

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(headingsOf(trial), ["Sección PRIMERA: Una.", "Artículo 1: Alcance.", "Sección SEGUNDA: Dos.", "Artículo 2: Horario."]);
  assert.deepEqual(trial.body?.provisions[1].structure, [{ level: "Sección", number: "SEGUNDA", name: "Dos.", printedAs: { word: "SECCION", separator: " —" } }]);
  assert.equal(trial.body?.provisions[0].structure[0].printedAs, undefined, "a heading printed with the first word records nothing more");
});

test("a list of separators is tried longest first", async () => {
  const trial = await code(
    // Tried in the order given, "." would leave "— Uno." as the name.
    ["TÍTULO I. — Uno.", "", "Artículo 1. — Alcance.", "", "Texto uno.", "", "TÍTULO II. Dos.", "", "Artículo 2. — Horario.", "", "Texto dos."],
    [{ ...TITULO, separator: [".", ". —"] }],
  );

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(headingsOf(trial), ["Título I: Uno.", "Artículo 1: Alcance.", "Título II: Dos.", "Artículo 2: Horario."]);
});

test("a name may follow its separator with no space where the form says so; otherwise the heading fails by name", async () => {
  const lines = ["Artículo 1. — Alcance.", "", "Texto uno.", "", "Artículo 2. —Términos.", "", "Texto dos."];

  const optional = await code(lines, [], (definition) => (definition.provision = { ...ARTICULO, spaceBeforeName: "optional" }));
  assert.deepEqual(optional.failures, []);
  assert.deepEqual(headingsOf(optional), ["Artículo 1: Alcance.", "Artículo 2: Términos."]);
  assert.deepEqual(optional.body?.provisions[1].printedAs, { word: "Artículo", separator: ". —", nameJoined: true });

  const required = await code(lines, []);
  assert.equal(required.passed, false);
  assert.deepEqual(required.failures.map((f) => f.at), [{ page: 1, line: 5 }]);
  assert.match(required.failures[0].problem, /heading of Artículo 2, which is not among the provisions found/);
});

test("an unnumbered Título that may stand alone comes before the first Libro, and its articles carry [Título, Capítulo]", async () => {
  const lines = [
    "TÍTULO PRELIMINAR",
    "",
    "CAPÍTULO I. — Normas.",
    "",
    "Artículo 1. — Alcance.",
    "",
    "Texto uno.",
    "",
    "LIBRO PRIMERO. Las personas.",
    "",
    "TÍTULO I. — Uno.",
    "",
    "CAPÍTULO I. — Capacidad.",
    "",
    "Artículo 2. — Horario.",
    "",
    "Texto dos.",
  ];
  const titulo = { ...TITULO, unnumbered: ["TÍTULO PRELIMINAR"], mayStandAlone: true };
  const trial = await code(lines, [LIBRO, titulo, CAPITULO]);

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(trial.body?.provisions.map((p) => p.structure.map((u) => `${u.level} ${u.number}`.trim())), [
    ["Título", "Capítulo I"],
    ["Libro PRIMERO", "Título I", "Capítulo I"],
  ]);
  assert.deepEqual(trial.body?.provisions[0].structure[0], { level: "Título", number: "", name: "TÍTULO PRELIMINAR" });
  // The list of headings shows it as printed.
  assert.match(formatTrialReport(trial), /\nTÍTULO PRELIMINAR\n {2}Capítulo I\. Normas\.\n/);

  const notAlone = await code(lines, [LIBRO, { ...titulo, mayStandAlone: undefined }]);
  assert.equal(notAlone.passed, false);
  assert.match(notAlone.failures[0].problem, /a Título heading comes before any Libro/);
});

test("a name over three lines with a blank line between is read whole with nameRunsOn 3, and fails with 1, naming the heading", async () => {
  const lines = ["LIBRO PRIMERO.", "DE LAS", "", "PERSONAS Y", "SUS DERECHOS", "", "Artículo 1. — Alcance.", "", "Texto uno."];

  const three = await code(lines, [{ ...LIBRO, nameRunsOn: { lines: 3 } }]);
  assert.deepEqual(three.failures, []);
  assert.deepEqual(headingsOf(three), ["Libro PRIMERO: DE LAS PERSONAS Y SUS DERECHOS", "Artículo 1: Alcance."]);

  const one = await code(lines, [{ ...LIBRO, nameRunsOn: { lines: 1 } }]);
  assert.equal(one.passed, false);
  assert.deepEqual(one.failures[0].at, { page: 1, line: 4 });
  assert.match(one.failures[0].problem, /the name of Libro PRIMERO runs on past the 1 line its level's nameRunsOn allows, to "PERSONAS Y"/);
});

test('"Regla 4.5" never reads as Regla 4, even with a short separator and the name allowed to follow with no space', async () => {
  const trial = await code(
    ["Regla 4. Alcance.", "", "Texto uno.", "", "Regla 4.5 dispone otra cosa.", "", "Regla 5. Horario.", "", "Texto dos."],
    [],
    (definition) => {
      definition.provision = { word: "Regla", number: "\\d+", separator: [". —", "."], spaceBeforeName: "optional" };
      // Undeclared, it fails as a heading of a Regla 4.5 that is not found, never as one of Regla 4.
      definition.notHeadings = [{ page: 1, printed: "Regla 4.5" }];
    },
  );

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(trial.body?.provisions.map((p) => [p.address.number, p.title]), [
    ["4", "Alcance."],
    ["5", "Horario."],
  ]);
  assert.deepEqual(trial.report?.notHeadings, [{ page: 1, line: 5, words: "Regla 4.5 dispone otra cosa." }]);

  const undeclared = await code(["Regla 4. Alcance.", "", "Texto uno.", "", "Regla 4.5 dispone otra cosa.", "", "Regla 5. Horario.", "", "Texto dos."], [], (definition) => {
    definition.provision = { word: "Regla", number: "\\d+", separator: [". —", "."], spaceBeforeName: "optional" };
  });
  assert.match(undeclared.failures[0]?.problem ?? "", /heading of Regla 4\.5, which is not among the provisions found/);
});

test("a separator that begins with a letter, as an ordinal's ending, still follows the number", async () => {
  const trial = await code(["Artículo 1ro. Alcance.", "", "Texto uno.", "", "Artículo 2do. Horario.", "", "Texto dos."], [], (definition) => {
    definition.provision = { word: "Artículo", number: "\\d+", separator: ["ro.", "do."] };
  });

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(headingsOf(trial), ["Artículo 1: Alcance.", "Artículo 2: Horario."]);
});

test("an unnumbered unit with no provision is declared by its own line, whatever name runs on after it; a declaration that matches no empty unit fails", async () => {
  const lines = ["Artículo 1. — Alcance.", "", "Texto uno.", "", "DISPOSICIONES FINALES", "(Reservado)"];
  const level = { ...LIBRO, unnumbered: ["DISPOSICIONES FINALES"], nameRunsOn: { lines: 1 } };

  const declared = await code(lines, [level], (definition) => (definition.emptyUnits = [{ level: "Libro", number: "DISPOSICIONES FINALES" }]));
  assert.deepEqual(declared.failures, []);
  assert.deepEqual(declared.body?.emptyUnitsAtEnd, [[{ level: "Libro", number: "", name: "DISPOSICIONES FINALES (Reservado)" }]]);

  const stale = await code(lines.slice(0, 3), [level], (definition) => (definition.emptyUnits = [{ level: "Libro", number: "DISPOSICIONES FINALES" }]));
  assert.equal(stale.passed, false);
  assert.match(stale.failures[0].problem, /emptyUnits declares Libro DISPOSICIONES FINALES, but no unit of that level and number is found without a provision/);
});

test("the register command refuses a split the heading checks fail: a provision may be missing from it", async () => {
  const library = await copyWithPlazasText(["Artículo 1. — Alcance.", "", "Texto uno.", "", "Artículo 2. —Términos.", "", "Texto dos."], (definition) => {
    definition.provision = ARTICULO;
    definition.structure = [];
  });
  await signWithTestPassphrase(library, join(library, "bodies", "plazas", "texto.txt"));

  const read = await readBodyOfLawForRegister(library, "plazas");
  assert.equal(read.kind, "problem");
  assert.match(read.kind === "problem" ? read.problem : "", /heading of Artículo 2, which is not among the provisions found/);
});

test("a number never stops before a \"-\" joined to a letter: \"3-A\" is never Artículo 3 named \"A.\", even with a \"-\" separator and no space before the name", async () => {
  const trial = await code(["Artículo 2. Inicio.", "", "Texto dos.", "", "Artículo 3-A. Nuevo.", "", "Texto tres.", "", "Artículo 4. Fin.", "", "Texto cuatro."], [], (definition) => {
    definition.provision = { word: "Artículo", number: "\\d+", separator: ["-", "."], spaceBeforeName: "optional" };
  });

  assert.equal(trial.passed, false);
  assert.deepEqual(trial.failures.map((f) => f.at), [{ page: 1, line: 5 }]);
  assert.match(trial.failures[0].problem, /heading of Artículo 3-A, which is not among the provisions found/);
});
