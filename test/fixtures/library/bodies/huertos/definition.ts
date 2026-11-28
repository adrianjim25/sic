// The main test fixture: an invented body of law, unlike the Reglas de
// Procedimiento Civil (see issue #1, Testing Decisions). Its provisions are
// headed "Artículo", it has two levels of structure above a provision, and it
// has no rule groups. Nothing outside this file may know any of that.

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
  incisos: false,
  exclusions: [],
  compilersNotes: [],
  frontMatter: [],
  spacingFixes: [],
};

export default definition;
