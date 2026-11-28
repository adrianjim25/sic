// A body of law's definition: everything the Library build needs to know about
// one body of law, declared in one place (issue #1, "A body of law's
// definition"). Adding a body of law adds a definition and no logic elsewhere,
// so nothing outside a definition may know a heading word such as "Regla" or
// "Artículo", a number form, or a level of structure.
//
// A definition lives at <library>/bodies/<shortName>/definition.ts and
// default-exports a BodyOfLawDefinition.

/** How a heading line is printed: a word, a number, a separator, then a name. */
export interface HeadingForm {
  /** The word that opens the heading, as printed: "Regla", "Artículo", "CAPÍTULO". */
  word: string;
  /** The form of the number that follows the word: 52.2, 3.2-A, IV. No anchors or groups. */
  number: RegExp;
  /** What is printed between the number and the name: ".", ".-". */
  separator: string;
}

/** A level of structure above a provision, such as a chapter. */
export interface StructureLevel extends HeadingForm {
  /** The level's name as the Reader shows it: "Capítulo", "Título". */
  name: string;
}

export interface BodyOfLawDefinition {
  /** The short name used in every address: "rpc", "lpau". */
  shortName: string;
  /** The body of law's full name. */
  title: string;
  /** Names the body of law is cited by, for matching cross-references from other bodies of law. */
  citedAs: readonly string[];
  /** The base text the build splits. */
  baseText: {
    /** The language of this text. The Spanish is the governing text (ADR 0006). */
    language: "es";
    /** The text's file, relative to the definition's folder. */
    file: string;
    /** The source that brings the provisions in, named in each provision identity. */
    source: string;
  };
  /** How a provision's heading is printed. */
  provision: HeadingForm;
  /** The levels of structure above a provision, outermost first. */
  structure: readonly StructureLevel[];
  /** Whether the body of law has rule groups. Only the Rules do. */
  ruleGroups: boolean;
}
