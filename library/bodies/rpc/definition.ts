// The Reglas de Procedimiento Civil de Puerto Rico, split from the Judiciary's
// March 2023 compilation (library/sources/rpc/README.md). Everything the build
// needs to know about their shape is here and nowhere else (issue #1, "A body
// of law's definition").
//
// What the PDF looks like, read through pdftotext with its layout kept:
// - page 1 is the title, with a note by the Secretariado on what the
//   compilation contains; pages 2 to 14 are the table of contents; the Rules
//   begin on page 15;
// - every page of the Rules is headed "Reglas de Procedimiento Civil de Puerto
//   Rico" and ends with its printed page number on a line of its own;
// - a chapter heading is centred: "CAPÍTULO I. ALCANCE DE ESTAS REGLAS";
// - a rule heading starts at the left edge, "Regla 52.2.", then its name, which
//   may run on to the next line either indented under the name or at the left
//   edge;
// - a paragraph's first line is indented, and an inciso's label opens the
//   paragraph: "(a)", "(1)", and in Regla 58.3 "(i)" to "(iv)".

import type { BodyOfLawDefinition } from "../../../src/library/definition.ts";

const definition: BodyOfLawDefinition = {
  shortName: "rpc",
  title: "Reglas de Procedimiento Civil de Puerto Rico",
  citedAs: ["Reglas de Procedimiento Civil", "Reglas de Procedimiento Civil de 2009"],
  baseText: {
    language: "es",
    file: "../../sources/rpc/reglas-de-procedimiento-civil-marzo-2023.es.pdf",
    source: "compilacion-2023",
  },
  provision: {
    word: "Regla",
    number: /\d+(?:\.\d+)?/,
    separator: ".",
  },
  structure: [{ name: "Capítulo", word: "CAPÍTULO", number: /[IVXL]+/, separator: "." }],
  ruleGroups: { member: /(?<group>\d+)\.\d+/ },
  paragraphs: { startsAt: "indent", headingNameIndent: 10, paragraphIndent: 4, indentStep: 4, indentTolerance: 2 },
  incisos: { open: "(", close: ")", sequences: ["a", "1", "i"] },
  exclusions: [
    { name: "Table of contents", pages: { first: 2, last: 14 } },
    { name: "Running header", line: /^Reglas de Procedimiento Civil de Puerto Rico$/i },
    { name: "Page number", line: /^\d+$/ },
  ],
  frontMatter: [{ name: "Title page and the Secretariado's note", pages: { first: 1, last: 1 } }],
};

export default definition;
