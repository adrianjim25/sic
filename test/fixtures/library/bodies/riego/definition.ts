// The second test fixture: an invented body of law shaped like the Reglas de
// Procedimiento Civil (see issue #1, Testing Decisions). Its provisions are
// headed "Norma", numbered like the Rules (2, 2.1, 2.12), with rule groups and
// lettered incisos under one level of structure. It keeps the tests that need
// the Rules' shape: ranges such as "2.1 a 2.12", incisos, and rule groups.

import type { BodyOfLawDefinition } from "../../../../../src/library/definition.ts";

// A norma's number, perhaps followed by inciso labels: "3", "2.12", "3(b)".
const ITEM = String.raw`\d+(?:\.\d+)?(?:\([a-z0-9]+\))*`;
const LABEL = String.raw`\([a-z0-9]+\)`;
// Labels in a list or a range: "(a)", "(a) y (b)", "(a) al (c)".
const LABELS = String.raw`${LABEL}(?:(?:,\s|\s(?:y|o|a|al)\s)${LABEL})*`;

const definition: BodyOfLawDefinition = {
  shortName: "riego",
  title: "Reglamento de Riego de los Huertos de Villa Inventada",
  citedAs: ["Reglamento de Riego"],
  baseText: {
    language: "es",
    file: "texto.txt",
    source: "reglamento-2025",
    compilation: "Reglamento de Riego de los Huertos de Villa Inventada, 2025",
    publisher: "Junta de Huertos Comunitarios de Villa Inventada",
    upToDate: "Vigente al 1 de marzo de 2025",
    official: { says: "official", words: "Texto oficial publicado por la Junta." },
  },
  provision: {
    word: "Norma",
    number: /\d+(?:\.\d+)?/,
    separator: ".",
  },
  structure: [{ name: "Capítulo", word: "CAPÍTULO", number: /[IVXL]+/, separator: "." }],
  ruleGroups: { member: /(?<group>\d+)\.\d+/ },
  paragraphs: { startsAt: "blank line" },
  sentenceEnd: /[.:;]$/,
  incisos: { open: "(", close: ")", sequences: ["a", "1"] },
  exclusions: [],
  compilersNotes: [],
  frontMatter: [],
  spacingFixes: [],
  crossReferences: {
    range: /^(?:a|al)$/u,
    patterns: [
      {
        name: "A norma by number",
        reads: "provisions",
        pattern: new RegExp(String.raw`\bNormas?\s+(?<numbers>${ITEM}(?:(?:,\s|\s(?:y|o|a)\s)(?:${ITEM}|${LABEL}))*)`, "u"),
        examples: [
          { phrase: "Norma 9", names: ["9"] },
          { phrase: "Norma 3(b)", names: ["3(b)"] },
          { phrase: "Normas 2.1 a 2.12", names: ["2.1 to 2.12"] },
          { phrase: "Normas 1, 2.3 y 4(a)", names: ["1", "2.3", "4(a)"] },
          { phrase: "Norma 3(a) o (c)", names: ["3(a)", "3(c)"] },
        ],
      },
      {
        name: "Incisos of a norma",
        reads: "provisions",
        pattern: new RegExp(String.raw`\bincisos?\s+(?<incisos>${LABELS})\s+de\s+la\s+Norma\s+(?<numbers>${ITEM})`, "u"),
        examples: [
          { phrase: "incisos (a) al (c) de la Norma 3", names: ["3(a) to 3(c)"] },
          { phrase: "inciso (b) de la Norma 4", names: ["4(b)"] },
        ],
      },
      {
        name: "An inciso of this norma",
        reads: "incisos here",
        within: "provision",
        pattern: new RegExp(String.raw`\bincisos?\s+(?<incisos>${LABELS})\s+de\s+esta\s+norma`, "u"),
        examples: [{ phrase: "inciso (a) de esta norma", names: ["(a)"] }],
      },
      {
        name: "An inciso of this inciso",
        reads: "incisos here",
        within: "inciso",
        pattern: new RegExp(String.raw`\b(?:sub)?incisos?\s+(?<incisos>${LABELS})\s+de\s+este\s+inciso`, "u"),
        examples: [{ phrase: "subinciso (2) de este inciso", names: ["(2)"] }],
      },
      {
        name: "An inciso named by label",
        reads: "incisos here",
        pattern: new RegExp(String.raw`\bincisos?\s+(?<incisos>${LABELS})`, "u"),
        examples: [{ phrase: "incisos (a) y (b)", names: ["(a)", "(b)"] }],
      },
      {
        name: "The inciso before",
        reads: "inciso before",
        level: 1,
        pattern: /\binciso\s+anterior\b/u,
        examples: [{ phrase: "inciso anterior", names: [] }],
      },
      {
        name: "A norma named before",
        reads: "points back",
        pattern: /\bdicha\s+norma\b/u,
        examples: [{ phrase: "dicha norma", names: [] }],
      },
      // An Artículo of huertos named by the L.P.R.A. cite its heading prints (issue #61). No line of
      // this text names one; tests add one to a copy. It reads each written style huertos declares,
      // with the spacing huertos permits: any, between any two characters of the words, none inside a number. A number that runs on, as 103A, 103.1 or 103-1, is another
      // number: the cite ends where its number does, before a sentence's punctuation.
      {
        name: "An article of the Ley de Huertos by its L.P.R.A. cite",
        reads: "second cite",
        pattern: /\b(?<cite>\d+\s*(?:L\s*\.\s*P\s*\.\s*R\s*\.\s*A\s*\.\s*(?:§|s\s*e\s*c\s*\.)|L\s*P\s*R\s*A\s*s\s*e\s*c\s*\.)\s*\d+[a-z]?)(?![\p{L}\p{N}]|[.-][\p{L}\p{N}])/u,
        examples: [
          { phrase: "99 L.P.R.A. § 103", names: ["99 L.P.R.A. § 103"] },
          { phrase: "99 L.P.R.A. sec. 103", names: ["99 L.P.R.A. sec. 103"] },
          { phrase: "99 LPRA sec. 103", names: ["99 LPRA sec. 103"] },
        ],
      },
      {
        name: "The Reglas de Evidencia",
        reads: "body of law",
        pattern: /\b(?<body>Reglas\s+de\s+Evidencia)\b/u,
        examples: [{ phrase: "Reglas de Evidencia", names: [], body: "Reglas de Evidencia" }],
      },
    ],
    notCrossReferences: ["estas normas", "esta norma"],
  },
  // A term with its meaning in one norma only, as "fondos sobrantes" has in Regla 20.6 of the Rules.
  definedTerms: [{ term: "parcela", forms: ["parcela", "parcelas"], definedIn: "3", appliesIn: "defining provision" }],
};

export default definition;
