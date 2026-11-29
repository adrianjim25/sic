// The main test fixture: an invented body of law, unlike the Reglas de
// Procedimiento Civil (see issue #1, Testing Decisions). Its provisions are
// headed "Artículo", it has two levels of structure above a provision, and it
// has no rule groups. Its publisher's notes are bracketed, "[Nota: … ]", and
// may open on a heading's line. Nothing outside this file may know any of that.

import type { BodyOfLawDefinition } from "../../../../../src/library/definition.ts";

const definition: BodyOfLawDefinition = {
  shortName: "huertos",
  title: "Ley de Huertos Comunitarios de Villa Inventada",
  citedAs: ["Ley de Huertos Comunitarios"],
  baseText: {
    language: "es",
    file: "texto.txt",
    source: "compilacion-2025",
    compilation: "Compilación de la Ley de Huertos Comunitarios, 2025",
    publisher: "Junta de Huertos Comunitarios de Villa Inventada",
    upToDate: "Actualizada hasta el 1 de enero de 2025",
    official: { says: "not official", words: "Esta compilación no es oficial." },
  },
  provision: {
    word: "Artículo",
    number: /\d+(?:-[A-Z])?/,
    separator: ".-",
  },
  structure: [
    { name: "Título", word: "TÍTULO", number: /[IVXLC]+/, separator: "." },
    { name: "Capítulo", word: "CAPÍTULO", number: /\d+/, separator: "." },
  ],
  ruleGroups: false,
  paragraphs: { startsAt: "blank line" },
  sentenceEnd: /[.:;]$/,
  // The cite each heading prints after its title, as "(99 L.P.R.A. § 105)", and the written styles a
  // cite is accepted in, as the LPAU's: the compilation's, the Rules' and the Judiciary's rules of citation.
  secondCite: {
    name: "L.P.R.A.",
    pattern: String.raw`\((?<title>\d+)\s+L\.P\.R\.A\.\s+§\s+(?<section>\d+[a-z]?)\)`,
    styles: ["{title} L.P.R.A. § {section}", "{title} L.P.R.A. sec. {section}", "{title} LPRA sec. {section}"],
  },
  incisos: false,
  exclusions: [],
  compilersNotes: [],
  // The publisher's bracketed notes, which may open after a heading's title and run on to the next line.
  markedCompilersNotes: [{ name: "The Junta's bracketed notes", opens: "[Nota:", closes: "]" }],
  // An Exposición de Motivos on a page of its own, before the first provision.
  frontMatter: [{ name: "Exposición de Motivos", pages: { first: 1, last: 1 }, from: /^EXPOSICIÓN DE MOTIVOS$/u }],
  spacingFixes: [],
  crossReferences: {
    range: /^al$/u,
    patterns: [
      {
        name: "An article by number",
        reads: "provisions",
        pattern: /\bArtículos?\s+(?<numbers>\d+(?:-[A-Z])?(?:(?:,\s|\s(?:y|al)\s)\d+(?:-[A-Z])?)*)(?:\s+de\s+esta\s+Ley)?/u,
        examples: [
          { phrase: "Artículo 6 de esta Ley", names: ["6"] },
          { phrase: "Artículos 4, 4-A y 5", names: ["4", "4-A", "5"] },
          { phrase: "Artículos 1 al 3", names: ["1 to 3"] },
        ],
      },
    ],
    notCrossReferences: ["esta Ley"],
  },
  // Artículo 3 defines "huerto" for the whole Ley. "Huertos" in the name of the Junta is not a form of it.
  definedTerms: [{ term: "huerto", forms: ["huerto", "huertos"], definedIn: "3", appliesIn: "body of law" }],
  // The words a measure's title names this law by, for the amendment watch.
  measureTitles: ["Huertos Comunitarios"],
};

export default definition;
