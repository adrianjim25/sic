// A body of law's definition: everything the Library build needs to know about
// one body of law, declared in one place (issue #1, "A body of law's
// definition"). Adding a body of law adds a definition and no logic elsewhere,
// so nothing outside a definition may know a heading word, a number form, or a
// level of structure. test/build/definition-only.test.ts holds the code to this.
//
// A definition lives at <library>/bodies/<shortName>/definition.ts and
// default-exports a BodyOfLawDefinition.

/** How a heading line is printed: a word, a number, a separator, then a name. */
export interface HeadingForm {
  /** The word that opens the heading, exactly as printed. */
  word: string;
  /** The form of the number that follows the word: 52.2, 3.2-A, IV. No anchors or groups. */
  number: RegExp;
  /** What is printed between the number and the name: ".", ".-". */
  separator: string;
}

/** A level of structure above a provision, such as a chapter. */
export interface StructureLevel extends HeadingForm {
  /** The level's name as the Reader shows it. */
  name: string;
}

/**
 * How the base text marks where a paragraph begins.
 *
 * - "blank line": paragraphs are separated by blank lines.
 * - "indent": the text is a PDF's text with its layout kept, where a
 *   paragraph's first line is indented and the lines after it are not. Blank
 *   lines and page breaks do not end a paragraph there.
 */
export type ParagraphRule =
  | { startsAt: "blank line" }
  | {
      startsAt: "indent";
      /**
       * A heading's name that runs on to the next line continues there either
       * unindented or indented by at least this many columns. A paragraph's
       * first line is indented by less.
       */
      headingNameIndent: number;
      /** The columns a paragraph's first line is indented by. */
      paragraphIndent: number;
      /** The columns each further step of indentation adds, as for an inciso inside an inciso. */
      indentStep: number;
      /**
       * How many columns two indents may differ by and still be the same
       * indent. The text's left edge moves by a column or so from page to page.
       */
      indentTolerance: number;
    };

/** The first label of a sequence of inciso labels, which names the sequence. */
export type IncisoSequence =
  | "a" // a, b, c … z
  | "1" // 1, 2, 3 …
  | "i"; // i, ii, iii, iv …

/** How an inciso's label is printed at the start of a paragraph: "(a)", "(1)". */
export interface IncisoForm {
  open: string;
  close: string;
  /** The sequences of labels the body of law uses. */
  sequences: readonly IncisoSequence[];
}

/**
 * A declared rule that sets lines of the base text aside: they are never part
 * of a provision. The rules are tried in order, exclusions first, then
 * compiler's notes, then front matter, and the first that takes a line has it.
 * The check report lists each rule and how many lines it took.
 */
export interface SetAsideRule {
  /** What the rule sets aside, as the check report names it. */
  name: string;
  /** The base text's pages it applies to, counted from 1; every page when omitted. */
  pages?: { first: number; last: number };
  /**
   * The lines it takes, matched against each line without its indentation.
   * Give at most one of `line` and `from`; with neither, it takes every line
   * on its pages.
   */
  line?: RegExp;
  /** The first line on a page that this matches, without its indentation, and every line after it on that page, as for a footnote. */
  from?: RegExp;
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
    /**
     * The text's file, relative to the definition's folder. A ".pdf" file is
     * read through poppler's pdftotext with its layout kept; any other file is
     * read as UTF-8 text. Pages are separated by form feeds either way.
     */
    file: string;
    /** The source that brings the provisions in, named in each provision identity. */
    source: string;
  } & BaseTextSource;
  /** How a provision's heading is printed. */
  provision: HeadingForm;
  /** The levels of structure above a provision, outermost first. */
  structure: readonly StructureLevel[];
  /**
   * Whether the body of law has rule groups, and if so the form of a member's
   * number, with a group named "group" that gives its rule heading's number.
   * Only the Rules have rule groups.
   */
  ruleGroups: false | { member: RegExp };
  /** How the base text marks where a paragraph begins. */
  paragraphs: ParagraphRule;
  /**
   * How a line that ends a sentence ends. A heading never continues a
   * sentence: a line printed in a heading's form right after a line of text
   * that does not end this way is read as that sentence's next line, and the
   * check report lists it.
   */
  sentenceEnd: RegExp;
  /** How incisos are labelled, or false when the body of law has none. */
  incisos: false | IncisoForm;
  /** Lines that are no part of the body of law's text, such as running headers and page numbers. */
  exclusions: readonly SetAsideRule[];
  /** Lines that are compiler's notes: the compilation's publisher's own words, kept and shown apart, never a provision's words. */
  compilersNotes: readonly SetAsideRule[];
  /** Lines that are front matter: kept and shown apart, with no address. */
  frontMatter: readonly SetAsideRule[];
  /**
   * Places where the base text prints a word with a gap inside it, which the
   * reading with the layout kept splits into two words. Each is read whole.
   * The mechanical check's second reading must confirm every fix, or the check
   * fails; the check report lists them.
   */
  spacingFixes: readonly SpacingFix[];
}

/** One word, or a few, that the base text prints with a gap inside: "o l a Secretaria", read as "o la Secretaria". */
export interface SpacingFix {
  /** The page it is on, counted from 1. */
  page: number;
  /** The words as the reading with the layout kept has them, within one line. They must appear once on the page. */
  printed: string;
  /** The same words with the gaps closed. It may differ from `printed` only by spaces taken out. */
  reads: string;
}

/**
 * What a base text's publisher says about it, in the publisher's own words
 * where it has them. Every card's text status shows it (issue #1, "Text
 * status"; ADR 0005).
 */
export interface BaseTextSource {
  /** The compilation's name as the Reader shows it. */
  compilation: string;
  /** Who published it. */
  publisher: string;
  /** The publisher's own statement of how up to date the text is, in its words: "hasta marzo de 2023". */
  upToDate: string;
  /** Whether the publisher calls the text official, with its own words when it says either. */
  official: { says: "official" | "not official"; words: string } | { says: "nothing" };
}
