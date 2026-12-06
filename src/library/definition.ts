// A body of law's definition: everything the Library build needs to know about
// one body of law, declared in one place (issue #1, "A body of law's
// definition"). Adding a body of law adds a definition and no logic elsewhere,
// so nothing outside a definition may know a heading word, a number form, or a
// level of structure. test/build/definition-only.test.ts holds the code to this.
//
// A definition is data, never a program (ADR 0007): it lives at
// <library>/bodies/<shortName>/definition.json, and the one reader,
// definition-file.ts, checks it against a fixed schema that produces the
// BodyOfLawDefinition below. There every pattern is a string the build
// compiles with flags of its own, and any object may carry a note. No
// definition is ever run: a definition.ts in a body of law's folder is never
// loaded (issue #86).

import type { Language } from "./register.ts";

/**
 * How a heading line is printed: a word, a number, a separator, then a name.
 * In definition.json, `word` and `separator` are each one text or a list of
 * them (issue #195).
 */
export interface HeadingForm {
  /** The words that may open the heading, exactly as printed: "SEC." and "SECTION". The first is the one the Reader shows. At least one. */
  words: readonly string[];
  /** The form of the number that follows the word: 52.2, 3.2-A, IV. No anchors or groups. */
  number: RegExp;
  /** What may be printed between the number and the name: ".", ".-". Tried longest first. At least one. */
  separators: readonly string[];
  /**
   * Whether the name may follow the separator with no space, as in
   * "TITLE I—ESTABLISHMENT". "required", the default, is what keeps
   * "Regla 4.5" from reading as Regla 4 named "5"; with "optional", a number
   * still never stops before a digit or before a "." or "-" joined to one.
   */
  spaceBeforeName: "required" | "optional";
}

/** A level of structure above a provision, such as a chapter. */
export interface StructureLevel extends HeadingForm {
  /** The level's name as the Reader shows it. */
  name: string;
  /** Whole lines that are headings of this level with no number, exactly as printed, as a preliminary title that has no number. The Reader shows them as printed. Left out, there are none. */
  unnumbered?: readonly string[];
  /** Whether a heading of this level may come with no unit of the levels above it open, as a preliminary title before the first book. Left out, it may not. */
  mayStandAlone?: boolean;
  /**
   * After a heading of this level, up to this many further lines before the
   * next heading are its name, wherever they stand and across blank lines,
   * as a name centred over two lines. More fails the build, naming the
   * heading. Left out, a name runs on as the paragraph rule says.
   */
  nameRunsOn?: { lines: number };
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
  | {
      startsAt: "blank line";
      /**
       * Whether a heading's name may run on: each line right after a
       * heading's line, with no blank line between, continues its name, as a
       * name printed over two lines with a blank line before the text. Left
       * out, a heading's name is its line alone, and the text may begin on
       * the next line.
       */
      headingNamesRunOn?: boolean;
    }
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
      /**
       * Whether an inciso may hang: its label stands further left than the
       * lines that continue it, as "(a) Agencia — Significa…" stands at the
       * left edge with its next lines indented. `hang` is how many columns
       * further right those lines stand than the label. Such a line continues
       * the inciso, across a page break too. A line that opens with a label
       * opens an inciso wherever a sentence may begin, wherever it stands,
       * even at the left edge or where the inciso's lines continue: after a
       * heading, or after a line that ends a sentence (`sentenceEnd`, less
       * `abbreviations`). Anywhere else a label is a reference wrapped to the
       * start of a line, and the line goes on with the paragraph. Left out,
       * no inciso hangs.
       *
       * A line without a label that stands where an inciso's lines continue
       * is read as more of that inciso. So where a paragraph's first line is
       * indented as far as a hanging inciso's lines, a paragraph without a
       * label just after the inciso is read as part of it. Choose the
       * columns from the base text with that in mind.
       */
      hangingIncisos?: { hang: number };
    }
  | {
      /**
       * The text is a PDF's, and where each line stands is read from the
       * PDF's real positions, in points, not from the columns of its layout
       * reading, which shift from line to line (issue #195). Every number is
       * in points from `leftEdge`, and means what it means for "indent".
       */
      startsAt: "position";
      /** Where a line that is not indented begins, in points from the page's left side. A kept line further left than this by more than the tolerance fails the build. */
      leftEdge: number;
      /** How many points two positions may differ by and still be the same. */
      tolerance: number;
      headingNameIndent: number;
      paragraphIndent: number;
      indentStep: number;
      hangingIncisos?: { hang: number };
      /**
       * Where a paragraph's later lines stand: back at the left edge, or
       * (the cut-in layout of federal statutes) a fixed distance left of its
       * first line, at every depth. In the cut-in layout a line opens a
       * paragraph by its label where a sentence may begin or where it does
       * not stand where the open paragraph's later lines stand; continues it
       * where it stands there, or, after a first line that ends no sentence,
       * at that first line's own position (flush text); and otherwise starts
       * one. Its depth is where its later lines stand, in indent steps.
       */
      laterLines: "at the left edge" | { leftOfFirstLineBy: number };
    };

/**
 * A sequence of inciso labels: one of the usual ones, named by its first
 * label, or the labels in their order, exactly as printed between the marks.
 */
export type IncisoSequence =
  | "a" // a, b, c … z
  | "1" // 1, 2, 3 …
  | "i" // i, ii, iii, iv …
  | { labels: readonly string[] }; // as the Spanish alphabet: a, b, c, ch, d …

/** How an inciso's label is printed at the start of a paragraph: "(a)", "(1)". A word may follow it with no space between, as "(e)Puesto". */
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
  /**
   * The first line on a page that this matches, without its indentation, and
   * every line after it on that page, as for a footnote. With `until`, the
   * first line it matches and every line after it, across page breaks.
   */
  from?: RegExp;
  /**
   * The last line of a range: the rule takes from its `from` line, or from
   * the first line of its pages when it has no `from`, through the first later
   * line this matches, and nothing after it. A range that never meets this
   * line fails the build. Given with `from` or `pages`, never with `line`.
   */
  until?: RegExp;
}

/** How a provision's heading prints a second cite. */
export interface SecondCiteForm {
  /** The cite's name as the Reader shows it: "L.P.R.A.". */
  name: string;
  /**
   * The cite as printed, everything the title does not hold included, as a
   * pattern written as a string: the build compiles it with flags of its own,
   * and a definition gives none (ADR 0007). Its parts are named: the group
   * `title` holds the title's number and `section` the section's. A cite may
   * break across the heading's line and the next, or wrap whole on to the
   * next, so long as that line holds nothing else.
   */
  pattern: string;
  /**
   * Each written style a cite is accepted in, by a typed jump, an agent's
   * fetch or quote check, and a cross-reference pattern that reads a second
   * cite (issue #61): the cite as written, with `{title}` and `{section}`
   * where its numbers go, each once and with words between them, as
   * "{title} L.P.R.A. § {section}". A cite reaches a provision when it writes
   * one of these styles with that provision's numbers exactly; spacing may
   * differ anywhere but inside a number, and nothing else is forgiven. At
   * least one.
   */
  styles: readonly string[];
}

/** The words that open and close a compiler's note, exactly as printed: "[Nota:" and "]". */
export interface CompilersNoteMarks {
  /** What the marks find, as the check report names it. */
  name: string;
  opens: string;
  closes: string;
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
    /** The language of this text: the one the body of law is officially enacted in (ADR 0006). */
    language: Language;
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
  /**
   * A second cite the base text prints at the end of a provision's heading,
   * after its title, such as the L.P.R.A. cite "(3 L.P.R.A. § 9655)" that
   * ends the LPAU's headings. The build holds it on the provision as printed,
   * apart from the title; it is never the provision's address (ADR 0003).
   * Left out, there is none.
   */
  secondCite?: SecondCiteForm;
  /**
   * Words that end with a period without ending a sentence, exactly as
   * printed: "Núm.", "Art.". A line that ends with one, standing as a word of
   * its own, does not end a sentence, whatever `sentenceEnd` says. Left out,
   * there are none.
   */
  abbreviations?: readonly string[];
  /** How incisos are labelled, or false when the body of law has none. */
  incisos: false | IncisoForm;
  /** Lines that are no part of the body of law's text, such as running headers and page numbers. */
  exclusions: readonly SetAsideRule[];
  /** Lines that are compiler's notes: the compilation's publisher's own words, kept and shown apart, never a provision's words. */
  compilersNotes: readonly SetAsideRule[];
  /**
   * Compiler's notes found by the words that open and close them, such as
   * OGP's "[Nota: … ]". Unlike a whole line that `compilersNotes` takes, such
   * a note may open anywhere in a line, after a heading's title for one, and
   * run on across line breaks; it ends at the first closing words after it
   * opens. A note inside a provision, its heading included, is kept with that
   * provision; a note outside any provision, or one that never closes, sets
   * the base text aside. Lines a set-aside rule takes are not searched for
   * notes. Left out, there are none.
   */
  markedCompilersNotes?: readonly CompilersNoteMarks[];
  /** Lines that are front matter: kept and shown apart, with no address. */
  frontMatter: readonly SetAsideRule[];
  /**
   * Places where the base text prints a word with a gap inside it, which the
   * reading with the layout kept splits into two words. Each is read whole.
   * The mechanical check's second reading must confirm every fix, or the check
   * fails; the check report lists them.
   */
  spacingFixes: readonly SpacingFix[];
  /**
   * Words broken across two lines with a hyphen, joined into one word
   * (ADR 0011). Where a line of a paragraph, or of a heading's name, ends with
   * a letter and a hyphen and the same paragraph goes on with a letter, the
   * pair is joined: with its hyphen when listed under `keep`, without it when
   * listed under `drop`; otherwise by the one of the two forms the base text
   * prints whole elsewhere. A pair neither declared nor settled so fails the
   * build, every one listed at once, and so does a declared pair the text
   * never breaks. Left out, every line break is a space, as printed.
   */
  lineEndHyphens?: LineEndHyphens;
  /**
   * Footnote markers the base text prints glued to the word before them, in a
   * heading or the text: "recomendar1", "amicus curiae23*". Each is dropped
   * from its line, and the words around it are kept as printed. The mechanical
   * check's second reading must show the same marker in the same place, or
   * the check fails; the check report lists them (issue #138). Left out, there
   * are none, and any marker stays in the words.
   */
  footnoteMarkers?: readonly FootnoteMarker[];
  /**
   * Lines that open like a heading and are text, such as a reference wrapped
   * to the start of a line. A line opens like a heading when it starts with a
   * structure level's word, or with the provision's word and a number; the
   * build fails on every such line it does not read as a heading, unless it is
   * declared here or names a provision found elsewhere (issue #195). A
   * declared line is never read as a heading. The check report lists each.
   * Left out, there are none.
   */
  notHeadings?: readonly NotAHeading[];
  /**
   * Structure units that have no provision under them in the law, as a
   * reserved or repealed chapter. Any other unit with none fails the build:
   * a contents line read as a heading, or provisions under it not recognised
   * (issue #195). Left out, there are none.
   */
  emptyUnits?: readonly EmptyUnit[];
  /** How the body of law's text names other provisions (issue #14, ADR 0002). */
  crossReferences: CrossReferenceRules;
  /**
   * The words a measure's title on the legislature's site names the body of
   * law by, where titles name it more loosely than its title and `citedAs`
   * do (the definition says how). The amendment watch searches titles for
   * each and keeps the measures whose title holds one whole (issue #27). Left
   * out, it searches for the title and the names in `citedAs`.
   */
  measureTitles?: readonly string[];
}

/**
 * The fixed patterns that find cross-references in a body of law's text. The
 * build runs every pattern over every paragraph; where two matches overlap,
 * the one that starts first wins, and of two that start together the longer.
 *
 * The build reads what a match names from the pattern's named groups:
 *
 * - `numbers`: one or more provision numbers in the provision heading's number
 *   form, each perhaps followed by inciso labels, as "43.1, 47 y 52.2(e)". A
 *   label standing alone continues the number before it, replacing its last
 *   label: in "4.3(b)(2) y (5)", "(5)" is 4.3(b)(5).
 * - `incisos`: one or more inciso labels, as "(a) al (e)". With `numbers`,
 *   they are incisos of the one provision named there.
 * - `body`: the name of a body of law. When it is not a name the Library holds
 *   (a definition's title or `citedAs`), what the words name is an outside
 *   reference.
 * - `cite`: a provision's second cite, read by a pattern that reads
 *   "second cite".
 *
 * Wherever two items stand apart by words that `range` matches whole, they are
 * the two ends of a range, expanded against the Library's own order and never
 * by arithmetic. Any other words between items only separate them.
 */
export interface CrossReferenceRules {
  /** The words between the two ends of a range, matched whole after trimming: /^(?:a|al)$/. */
  range: RegExp;
  patterns: readonly CrossReferencePattern[];
  /**
   * Phrases that are not cross-references, such as "estas reglas", meaning the
   * body of law as a whole. No pattern may find anything in them; the build
   * checks that each time it runs.
   */
  notCrossReferences: readonly string[];
}

/**
 * One fixed pattern, with the example phrases that are its tests: the build
 * runs each example through the pattern every time, and a definition whose
 * example does not read as it says is refused, its body of law alone.
 */
export type CrossReferencePattern =
  | (PatternBase & {
      /** Provisions, perhaps with incisos, named by number; or a body of law's provisions, by `body`. */
      reads: "provisions";
    })
  | (PatternBase & {
      /** Incisos of the provision the words are in, named by label, as "inciso (a)" with no number. */
      reads: "incisos here";
      /**
       * Where the words say the incisos are, as words meaning "of this
       * provision" or "of this inciso" do. `provision`: counted from the
       * provision's top level.
       * `inciso`: inside an inciso that holds the words, innermost first. A
       * label not found there is flagged, never looked for elsewhere. Left
       * out, each label is looked for nearest the words, then anywhere in the
       * provision.
       */
      within?: "provision" | "inciso";
    })
  | (PatternBase & {
      /**
       * The inciso before the one the words are in, at the given level: "el
       * inciso anterior". With `incisos`, labels inside that inciso.
       */
      reads: "inciso before";
      /** The level of inciso named: 1 for the outermost, 2 for an inciso inside it. */
      level: number;
    })
  | (PatternBase & {
      /** A body of law as a whole, named by `body`, with no provision. */
      reads: "body of law";
    })
  | (PatternBase & {
      /** Words that point back to an earlier reference, such as "the said provision". They are listed, never linked. */
      reads: "points back";
    })
  | (PatternBase & {
      /**
       * A provision of a body of law the Library holds, named by its second
       * cite in the group `cite`, as "3 L.P.R.A. sec. 9655" (issue #61). The
       * cite must be one a held provision carries, in a written style its
       * body of law's definition declares. Each example's `names` gives the
       * cite as written.
       */
      reads: "second cite";
    });

interface PatternBase {
  /** The pattern's name, as the check report shows it. */
  name: string;
  /** The naming words. Its flags are ignored: it is always run with "dgu". */
  pattern: RegExp;
  /** At least one; each must be matched whole by the pattern and read as it says. */
  examples: readonly CrossReferenceExample[];
}

/** An example phrase and what the pattern reads in it, written by hand from the text. */
export interface CrossReferenceExample {
  /** The words exactly as the text prints them. */
  phrase: string;
  /**
   * What the phrase names, each item as written: "52.2", "4.3(b)(2)", "(a)" for
   * an inciso with no number, and "2.1 to 2.12" for a range. Empty for words
   * that name no number or label, such as "el inciso anterior".
   */
  names: readonly string[];
  /** The name of a body of law the phrase gives, exactly as printed. */
  body?: string;
}

/** One word, or a few, that the base text prints with a gap inside: "o l a Secretaria", read as "o la Secretaria". */
/**
 * The pairs a definition declares, each as the two pieces joined by the
 * hyphen the line ends with, as "pro-ceedings" for "pro-" and "ceedings".
 * Capitals do not count: "SOCIAL-SECURITY" and "social-security" are one pair.
 */
export interface LineEndHyphens {
  /** Pairs joined with their hyphen, as "third-party". */
  keep: readonly string[];
  /** Pairs joined without their hyphen, as "pro-ceedings", served "proceedings". */
  drop: readonly string[];
}

export interface SpacingFix {
  /** The page it is on, counted from 1. */
  page: number;
  /** The words as the reading with the layout kept has them, within one line. They must appear once on the page. */
  printed: string;
  /** The same words with the gaps closed. It may differ from `printed` only by spaces taken out. */
  reads: string;
}

/** A line that opens like a heading and is text. */
export interface NotAHeading {
  /** The page it is on, counted from 1. */
  page: number;
  /** Words of the line, as the reading with the layout kept has them. They must appear once on the page. */
  printed: string;
}

/** A structure unit with no provision under it, by its level's name and its number as printed; an unnumbered unit's number is its line as printed. */
export interface EmptyUnit {
  level: string;
  number: string;
}

/** A footnote marker glued to the word before it: "recomendar1", whose marker is "1". */
export interface FootnoteMarker {
  /** The page it is on, counted from 1. */
  page: number;
  /** The word with the marker at its end, as the reading with the layout kept has it, perhaps with words before it. It must appear once on the page, ending a word. */
  printed: string;
  /** The marker: digits and the signs * † ‡ only, glued to a character that is neither a digit nor a space, and not inside a number such as "52.2". */
  marker: string;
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
