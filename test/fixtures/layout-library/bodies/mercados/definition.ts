// An invented body of law whose base text keeps a PDF's layout, shaped like
// OGP's compilation of the LPAU (issue #56). Its provisions are headed
// "Sección". A plain paragraph's first line is indented and the rest stand at
// the left edge. An inciso may hang: its label stands further left than the
// lines that continue it. Its letter labels run in the Spanish alphabet, with
// "ch" after "c", and a label may touch the word after it, as "(e)Puesto".
// Each page has a running header and a page number, and the second page's
// left edge stands a column further right than the first's. Nothing outside
// this file may know any of that.
//
// It is not in the fixture library, whose bodies of law the other tests
// count. A test copies it into a copy of that library and signs it there.

import type { BodyOfLawDefinition } from "../../../../../src/library/definition.ts";

const definition: BodyOfLawDefinition = {
  shortName: "mercados",
  title: "Ordenanza de Mercados de Villa Inventada",
  citedAs: ["Ordenanza de Mercados"],
  baseText: {
    language: "es",
    file: "texto.txt",
    source: "compilacion-2025",
    compilation: "Compilación de la Ordenanza de Mercados, 2025",
    publisher: "Secretaría Municipal de Villa Inventada",
    upToDate: "Actualizada hasta el 1 de junio de 2025",
    official: { says: "nothing" },
  },
  provision: { word: "Sección", number: /\d+\.\d+/, separator: ".-" },
  structure: [{ name: "Capítulo", word: "CAPÍTULO", number: /[IVXL]+/, separator: "." }],
  ruleGroups: false,
  paragraphs: {
    startsAt: "indent",
    headingNameIndent: 20,
    paragraphIndent: 4,
    indentStep: 4,
    indentTolerance: 1,
    // "(a) Alcalde — Significa…" at the left edge, its next lines four columns in.
    hangingIncisos: { hang: 4 },
  },
  sentenceEnd: /[.:;]$/,
  // "Véase el apartado Núm." ends a line without ending its sentence.
  abbreviations: ["Núm."],
  // A cite a heading may print after its title, as "(99 L.P.R.A. § 104)". No heading of the text prints one; tests add them.
  secondCite: {
    name: "L.P.R.A.",
    pattern: String.raw`\((?<title>\d+)\s+L\.P\.R\.A\.\s+§\s+(?<section>\d+[a-z]?)\)`,
    styles: ["{title} L.P.R.A. § {section}", "{title} L.P.R.A. sec. {section}", "{title} LPRA sec. {section}"],
  },
  incisos: {
    open: "(",
    close: ")",
    sequences: [
      { labels: ["a", "b", "c", "ch", "d", "e", "f", "g", "h", "i", "j", "k", "l", "ll", "m", "n", "ñ", "o", "p", "q", "r", "s", "t", "u", "v", "w", "x", "y", "z"] },
      "1",
    ],
  },
  exclusions: [
    { name: "Running header", line: /^Ordenanza de Mercados$/u },
    { name: "Page number", line: /^Página \d+$/u },
  ],
  compilersNotes: [],
  frontMatter: [],
  spacingFixes: [],
  crossReferences: {
    range: /^a$/u,
    patterns: [
      {
        name: "A sección by number",
        reads: "provisions",
        pattern: /\bSecci[oó]n(?:es)?\s+(?<numbers>\d+\.\d+)/u,
        examples: [{ phrase: "Sección 1.2", names: ["1.2"] }],
      },
    ],
    notCrossReferences: ["esta Ordenanza"],
  },
  definedTerms: [],
};

export default definition;
