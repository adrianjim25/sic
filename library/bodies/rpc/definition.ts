// The Reglas de Procedimiento Civil de Puerto Rico, split from the Judiciary's
// March 2023 compilation (library/sources/rpc/README.md). Everything the build
// needs to know about their shape is here and nowhere else (issue #1, "A body
// of law's definition").
//
// What the PDF looks like, read through pdftotext with its layout kept:
// - page 1 is the title, with a footnote by the Secretariado on what the
//   compilation contains; pages 2 to 14 are the table of contents; the Rules
//   begin on page 15, under their title in capitals;
// - every later page of the Rules is headed "Reglas de Procedimiento Civil de
//   Puerto Rico", and every page ends with its printed number on a line of its
//   own;
// - a chapter heading is centred: "CAPÍTULO I. ALCANCE DE ESTAS REGLAS";
// - a rule heading starts at the left edge, "Regla 52.2.", then its name, which
//   may run on to the next line either indented under the name or at the left
//   edge;
// - a paragraph's first line is indented, and an inciso's label opens the
//   paragraph: "(a)", "(1)", and in Regla 58.3 "(i)" to "(iv)";
// - in four places a word is printed with a small gap inside it (spacingFixes).

import type { BodyOfLawDefinition } from "../../../src/library/definition.ts";

const definition: BodyOfLawDefinition = {
  shortName: "rpc",
  title: "Reglas de Procedimiento Civil de Puerto Rico",
  citedAs: ["Reglas de Procedimiento Civil", "Reglas de Procedimiento Civil de 2009"],
  baseText: {
    language: "es",
    file: "../../sources/rpc/reglas-de-procedimiento-civil-marzo-2023.es.pdf",
    source: "compilacion-2023",
    // From the title page and the Secretariado's footnote on it (page 1).
    compilation: "Reglas de Procedimiento Civil de Puerto Rico (según enmendadas)",
    publisher: "Secretariado de la Conferencia Judicial y Notarial del Tribunal Supremo de Puerto Rico",
    upToDate: "contiene las enmiendas aprobadas por vía estatutaria hasta marzo de 2023",
    // The PDF does not call itself official, nor say that it is not.
    official: { says: "nothing" },
  },
  provision: {
    word: "Regla",
    number: /\d+(?:\.\d+)?/,
    separator: ".",
  },
  structure: [{ name: "Capítulo", word: "CAPÍTULO", number: /[IVXL]+/, separator: "." }],
  ruleGroups: { member: /(?<group>\d+)\.\d+/ },
  paragraphs: { startsAt: "indent", headingNameIndent: 10, paragraphIndent: 4, indentStep: 4, indentTolerance: 2 },
  // A sentence ends with ".", ":" or ";", perhaps followed by a closing quote or bracket.
  sentenceEnd: /[.:;][”"’)]*$/u,
  incisos: { open: "(", close: ")", sequences: ["a", "1", "i"] },
  exclusions: [
    { name: "Table of contents", pages: { first: 2, last: 14 } },
    { name: "Running header", line: /^Reglas de Procedimiento Civil de Puerto Rico$/ },
    { name: "Page number", line: /^\d+$/ },
  ],
  compilersNotes: [
    // Footnote 1 on the title page: what the compilation contains and who keeps it.
    { name: "The Secretariado's note on the title page", pages: { first: 1, last: 1 }, from: /^1 Aprobadas por el Tribunal Supremo/ },
  ],
  frontMatter: [
    { name: "Title page", pages: { first: 1, last: 1 } },
    { name: "Title above the first chapter", pages: { first: 15, last: 15 }, line: /^REGLAS DE PROCEDIMIENTO CIVIL DE PUERTO RICO$/ },
  ],
  // The PDF prints these with a small gap inside a word, which the reading with
  // the layout kept takes for a space. Poppler's second reading, in the order
  // the content is drawn, reads each whole, and so does the eye.
  spacingFixes: [
    { page: 21, printed: "(10 ) Término", reads: "(10) Término" }, // 4.6
    { page: 31, printed: "d e la Regla 10.2", reads: "de la Regla 10.2" }, // 10.6
    { page: 77, printed: "o l a Secretaria", reads: "o la Secretaria" }, // 40.2
    { page: 86, printed: "o l a Secretaria", reads: "o la Secretaria" }, // 45.2(a)
  ],
};

export default definition;
