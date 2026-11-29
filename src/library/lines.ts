// A base text's lines, which declared rule sets each one aside, and the
// compiler's notes marked inside them. The split and the mechanical check both
// read a text this way: the split from the reading that keeps the PDF's
// layout, the check from its second reading.

import type { BodyOfLawDefinition, CompilersNoteMarks, SetAsideRule } from "./definition.ts";

/** One line of a base text, with the page it is on. */
export interface Line {
  page: number;
  /** The line within its page, counted from 1. */
  lineOnPage: number;
  /** Columns of indentation before its first word. */
  indent: number;
  /** The line without its indentation or trailing spaces. */
  words: string;
}

/** A text's lines, page by page. Pages are separated by form feeds. */
export function linesOf(rawText: string): Line[] {
  // The same words in different Unicode forms, or with Windows line ends, are the same text.
  const pages = rawText.normalize("NFC").replace(/\r\n?/g, "\n").split("\f");
  // pdftotext ends every page, the last one included, with a form feed.
  if (pages.length > 1 && pages.at(-1)?.trim() === "") pages.pop();
  return pages.flatMap((page, p) =>
    page.split("\n").map((text, i) => {
      const words = text.trim();
      return { page: p + 1, lineOnPage: i + 1, indent: words === "" ? 0 : text.length - text.trimStart().length, words };
    }),
  );
}

export type SetAsideKind = "exclusion" | "compiler's note" | "front matter";

/**
 * A definition's set-aside rules in the order they are tried: exclusions,
 * then compiler's notes, then front matter. The first that takes a line has
 * it. The split and the check must try them in this one order.
 */
export function setAsideRules(definition: BodyOfLawDefinition): { kind: SetAsideKind; rule: SetAsideRule }[] {
  return [
    ...definition.exclusions.map((rule) => ({ kind: "exclusion" as const, rule })),
    ...definition.compilersNotes.map((rule) => ({ kind: "compiler's note" as const, rule })),
    ...definition.frontMatter.map((rule) => ({ kind: "front matter" as const, rule })),
  ];
}

/**
 * Whether a declared rule takes a line. `takingFrom` remembers the page on
 * which each rule with a "from" line has begun to take lines; give each
 * reading of a text a map of its own.
 */
export function takes(rule: SetAsideRule, line: Line, takingFrom: Map<SetAsideRule, number>): boolean {
  if (rule.pages && (line.page < rule.pages.first || line.page > rule.pages.last)) return false;
  if (rule.line) return line.words !== "" && new RegExp(rule.line.source, rule.line.flags).test(line.words);
  if (rule.from) {
    if (takingFrom.get(rule) === line.page) return true;
    if (line.words === "" || !new RegExp(rule.from.source, rule.from.flags).test(line.words)) return false;
    takingFrom.set(rule, line.page);
  }
  return true;
}

/** A compiler's note found by its marks: its words, marks included, and the line it opens on. */
export interface MarkedCompilersNote {
  /** The name the definition gives the marks that found it. */
  markName: string;
  words: string;
  page: number;
  lineOnPage: number;
}

/**
 * Cuts the compiler's notes a definition marks by opening and closing words
 * out of a text's lines, given one after another in the order of the text. A
 * note may open anywhere in a line and run on across lines; it ends at the
 * first closing words after it opens. Give each reading of a text a cutter of
 * its own.
 */
export class CompilersNoteCutter {
  private open: { note: MarkedCompilersNote; closes: string } | undefined;
  private readonly marks: readonly CompilersNoteMarks[];

  constructor(marks: readonly CompilersNoteMarks[]) {
    this.marks = marks;
  }

  /**
   * The line with every note's words cut out, or undefined when no words of
   * it are left outside a note; and each note that opens on it. A note that
   * runs on from an earlier line takes this line's words up to where it
   * closes. A blank line inside a note is the note's, and is left out too.
   */
  cut(line: Line): { line: Line | undefined; opened: MarkedCompilersNote[] } {
    if (this.marks.length === 0) return { line, opened: [] };
    if (line.words === "") return { line: this.open ? undefined : line, opened: [] };
    const words = line.words;
    const opened: MarkedCompilersNote[] = [];
    // The stretches of the line outside any note, each with where it starts.
    const outside: { at: number; text: string }[] = [];
    let at = 0;
    // Where the open note's closing words are looked for: never inside its opening words.
    let closingFrom = 0;
    while (at < words.length) {
      if (this.open) {
        const close = words.indexOf(this.open.closes, closingFrom);
        const end = close === -1 ? words.length : close + this.open.closes.length;
        this.open.note.words = joinWords([this.open.note.words, words.slice(at, end)]);
        if (close !== -1) this.open = undefined;
        at = end;
        continue;
      }
      const next = this.nextOpening(words, at);
      if (!next) {
        outside.push({ at, text: words.slice(at) });
        break;
      }
      if (next.index > at) outside.push({ at, text: words.slice(at, next.index) });
      const note: MarkedCompilersNote = { markName: next.marks.name, words: "", page: line.page, lineOnPage: line.lineOnPage };
      opened.push(note);
      this.open = { note, closes: next.marks.closes };
      at = next.index;
      closingFrom = next.index + next.marks.opens.length;
    }
    if (outside.length === 1 && outside[0].at === 0 && outside[0].text === words) return { line, opened };
    const kept = outside.filter(({ text }) => text.trim() !== "");
    const first = kept[0];
    if (first === undefined) return { line: undefined, opened };
    // The words left keep the column they are printed at.
    const indent = line.indent + first.at + (first.text.length - first.text.trimStart().length);
    return { line: { ...line, indent, words: joinWords(kept.map(({ text }) => text)) }, opened };
  }

  /** The note still open at the end of the text, if one never closed. */
  get unclosed(): MarkedCompilersNote | undefined {
    return this.open?.note;
  }

  /** The first opening words at or after `from`; of two that open together, the one declared first. */
  private nextOpening(words: string, from: number): { index: number; marks: CompilersNoteMarks } | undefined {
    let next: { index: number; marks: CompilersNoteMarks } | undefined;
    for (const marks of this.marks) {
      const index = words.indexOf(marks.opens, from);
      if (index !== -1 && (next === undefined || index < next.index)) next = { index, marks };
    }
    return next;
  }
}

/** Pieces of text joined by single spaces, with no space at either end. */
function joinWords(pieces: string[]): string {
  return pieces.join(" ").replace(/\s+/g, " ").trim();
}
