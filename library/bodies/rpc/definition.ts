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

// A rule's number, perhaps followed by inciso labels: "47", "52.2(e)",
// "4.3(b)(2)", and "63.1 (a)" where the PDF prints a space before the label.
const ITEM = String.raw`\d+(?:\.\d+)?(?:\s?\([a-z0-9]+\))*`;
const LABEL = String.raw`\([a-z0-9]+\)`;
// What stands between two items of a list or the ends of a range: ", ", " y ", " o ", " ó ", " a ", " al ".
const BETWEEN = String.raw`(?:,\s|\s(?:y|o|ó|a|al)\s)`;
const LABELS = String.raw`${LABEL}(?:${BETWEEN}${LABEL})*`;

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
  // Each example is copied from the Rules' text; the provision it is in follows it.
  crossReferences: {
    range: /^(?:a|al)$/u,
    patterns: [
      {
        name: "A rule by number",
        reads: "provisions",
        pattern: new RegExp(
          String.raw`\b[Rr]eglas?\s+(?<numbers>${ITEM}(?:${BETWEEN}(?:${ITEM}|${LABEL}))*)(?:\s+de\s+(?<body>Procedimiento\s+Civil\s+de\s+1979))?`,
          "u",
        ),
        examples: [
          { phrase: "Regla 47", names: ["47"] }, // 42.3
          { phrase: "Reglas 43.1, 44.1, 47, 48.2, 48.4, 49.2 y 52.2", names: ["43.1", "44.1", "47", "48.2", "48.4", "49.2", "52.2"] }, // 68.2
          { phrase: "Regla 15.2(b)", names: ["15.2(b)"] }, // 4.4
          { phrase: "Regla 4.3(b)(2) y (5)", names: ["4.3(b)(2)", "4.3(b)(5)"] }, // 4.7
          { phrase: "Regla 20.2(a) o (b)", names: ["20.2(a)", "20.2(b)"] }, // 20.3
          { phrase: "Reglas 27.6 ó 28", names: ["27.6", "28"] }, // 34.3
          { phrase: "Regla 63.1 (a) a (i)", names: ["63.1(a) to 63.1(i)"] }, // 63.2
          { phrase: "Regla 72 de Procedimiento Civil de 1979", names: ["72"], body: "Procedimiento Civil de 1979" }, // 73
        ],
      },
      {
        name: "Incisos of a rule",
        reads: "provisions",
        pattern: new RegExp(String.raw`\b(?:sub)?incisos?\s+(?<incisos>${LABELS})\s+de\s+la\s+Regla\s+(?<numbers>${ITEM})`, "u"),
        examples: [
          { phrase: "inciso (b) de la Regla 34.3", names: ["34.3(b)"] }, // 34.5
          { phrase: "incisos (1) al (6) de la Regla 10.2", names: ["10.2(1) to 10.2(6)"] }, // 10.6
        ],
      },
      {
        name: "An inciso of this rule",
        reads: "incisos here",
        within: "provision",
        pattern: new RegExp(String.raw`\b(?:sub)?incisos?\s+(?<incisos>${LABELS})\s+de\s+esta\s+regla`, "u"),
        examples: [
          { phrase: "inciso (a) de esta regla", names: ["(a)"] }, // 4.3
          { phrase: "incisos (a) y (b) de esta regla", names: ["(a)", "(b)"] }, // 59.2
        ],
      },
      {
        name: "An inciso of this inciso",
        reads: "incisos here",
        within: "inciso",
        pattern: new RegExp(String.raw`\b(?:sub)?incisos?\s+(?<incisos>${LABELS})\s+de\s+este\s+inciso`, "u"),
        examples: [
          { phrase: "subincisos (1), (2) y (3) de este inciso", names: ["(1)", "(2)", "(3)"] }, // 34.3
        ],
      },
      {
        name: "An inciso named by label",
        reads: "incisos here",
        pattern: new RegExp(String.raw`\b(?:sub)?incisos?\s+(?<incisos>${LABELS})(?:\s+(?:anteriores|anterior|que\s+anteceden|que\s+antecede))?`, "u"),
        examples: [
          { phrase: "incisos (a) al (e) que anteceden", names: ["(a) to (e)"] }, // 4.5
          { phrase: "subinciso (5) anterior", names: ["(5)"] }, // 4.5
          { phrase: "inciso (a) que antecede", names: ["(a)"] }, // 27.7
          { phrase: "inciso (j)", names: ["(j)"] }, // 63.2
        ],
      },
      {
        name: "The inciso before",
        reads: "inciso before",
        level: 1,
        pattern: new RegExp(String.raw`\b(?:(?:sub)?incisos?\s+(?<incisos>${LABELS})\s+del\s+)?inciso\s+anterior\b`, "u"),
        examples: [
          { phrase: "inciso anterior", names: [] },
          { phrase: "subincisos (1), (2) y (3) del inciso anterior", names: ["(1)", "(2)", "(3)"] }, // 36.3
        ],
      },
      {
        name: "A rule or inciso named before",
        reads: "points back",
        pattern: /\bdich[ao]s?\s+(?:regla|inciso)s?\b/u,
        examples: [
          { phrase: "dicha regla", names: [] }, // 10.2
          { phrase: "dicho inciso", names: [] }, // 6.2
        ],
      },
      {
        name: "A body of law the Library does not hold",
        reads: "body of law",
        pattern:
          /\b(?<body>Reglas\s+de\s+Evidencia|Reglas\s+de\s+Procedimiento\s+Civil\s+de\s+1979|Código\s+de\s+Enjuiciamiento\s+Civil|Ley\s+Núm\.\s+\d+\s+de\s+\d+\s+de\s+\p{L}+\s+de\s+\d{4})/u,
        examples: [
          { phrase: "Reglas de Evidencia", names: [], body: "Reglas de Evidencia" }, // 29.1
          { phrase: "Reglas de Procedimiento Civil de 1979", names: [], body: "Reglas de Procedimiento Civil de 1979" }, // 73
          { phrase: "Código de Enjuiciamiento Civil", names: [], body: "Código de Enjuiciamiento Civil" }, // 73
          { phrase: "Ley Núm. 39 de 20 de abril de 1942", names: [], body: "Ley Núm. 39 de 20 de abril de 1942" }, // 73
        ],
      },
    ],
    // "Estas reglas" means the Rules as a whole; "esta regla" and "este inciso" the words' own provision and inciso.
    notCrossReferences: ["estas reglas", "Estas reglas", "esta regla", "este inciso"],
  },
  // Regla 42.1 defines "sentencia" and "resolución" for the whole Rules: "Según se usa en estas reglas, el término
  // “sentencia” incluye…". Regla 20.6(a) defines "fondos sobrantes" "para propósitos de esta Regla" only. The capital
  // forms are for a term that opens a sentence.
  definedTerms: [
    { term: "sentencia", forms: ["sentencia", "sentencias", "Sentencia", "Sentencias"], definedIn: "42.1", appliesIn: "body of law" },
    { term: "resolución", forms: ["resolución", "resoluciones", "Resolución", "Resoluciones"], definedIn: "42.1", appliesIn: "body of law" },
    { term: "fondos sobrantes", forms: ["fondos sobrantes", "Fondos sobrantes"], definedIn: "20.6", appliesIn: "defining provision" },
  ],
  // The words a measure's title on SUTRA names the Rules by: titles say "Reglas de Procedimiento Civil" and
  // also "la Regla 23.1 de las de Procedimiento Civil de 2009", which no name in `citedAs` holds.
  measureTitles: ["Procedimiento Civil"],
};

export default definition;
