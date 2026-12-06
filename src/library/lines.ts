// A base text's lines, which declared rule sets each one aside, and the
// compiler's notes marked inside them. The split and the mechanical check both
// read a text this way: the split from the reading that keeps the PDF's
// layout, the check from its second reading.

import type { BodyOfLawDefinition, CompilersNoteMarks, FootnoteMarker, SetAsideRule } from "./definition.ts";

/** One line of a base text, with the page it is on. */
export interface Line {
  page: number;
  /** The line within its page, counted from 1. */
  lineOnPage: number;
  /** Columns of indentation before its first word. */
  indent: number;
  /** The line without its indentation or trailing spaces. */
  words: string;
  /**
   * Where its leftmost word is printed, in whole points from the page's left
   * side, when the PDF's real positions were read and the line was found
   * among them (`withPositions`).
   */
  x?: number;
}

/**
 * The lines, each given where it is printed, from pdftotext's -bbox-layout
 * reading of the same PDF. That reading only measures: no word is taken from
 * it. Its words are grouped into printed rows by vertical overlap, and each
 * line, page by page and in order, is matched to the next row holding the
 * same characters with whitespace removed (small capitals come out there as
 * "I N GENERAL"). It takes the x of that row's leftmost word, rounded. A line
 * matched to no row has no position.
 */
export function withPositions(lines: Line[], boxes: string): Line[] {
  const rowsByPage = boxes.split(/<page\b/).slice(1).map(rowsOf);
  const next = rowsByPage.map(() => 0);
  return lines.map((line) => {
    const rows = rowsByPage[line.page - 1];
    if (line.words === "" || rows === undefined) return line;
    const characters = line.words.replace(/\s+/gu, "");
    for (let r = next[line.page - 1]; r < rows.length; r++) {
      if (rows[r].characters !== characters) continue;
      next[line.page - 1] = r + 1;
      return { ...line, x: rows[r].x };
    }
    return line;
  });
}

/** One page's printed rows, top to bottom: each its characters left to right with no whitespace, and the x of its leftmost word, rounded. */
function rowsOf(page: string): { characters: string; x: number }[] {
  const words = [...page.matchAll(/<word xMin="([-\d.]+)" yMin="([-\d.]+)" xMax="[-\d.]+" yMax="([-\d.]+)">([^<]*)<\/word>/g)].map(([, x, top, bottom, text]) => ({
    x: Number(x),
    top: Number(top),
    bottom: Number(bottom),
    text: unescaped(text),
  }));
  words.sort((a, b) => a.top - b.top);
  const rows: { bottom: number; words: typeof words }[] = [];
  for (const word of words) {
    const row = rows.at(-1);
    // By the word's middle, so a tall bullet that overlaps the row above it by a little joins the row it is printed on.
    if (row && (word.top + word.bottom) / 2 < row.bottom) {
      row.words.push(word);
      row.bottom = Math.max(row.bottom, word.bottom);
    } else rows.push({ bottom: word.bottom, words: [word] });
  }
  return rows.map((row) => {
    row.words.sort((a, b) => a.x - b.x);
    return { characters: row.words.map((w) => w.text).join("").normalize("NFC").replace(/\s+/gu, ""), x: Math.round(row.words[0].x) };
  });
}

/** A word as pdftotext's XHTML escapes it, unescaped. */
function unescaped(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);/g, (_, name: string) => {
    const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
    if (name in named) return named[name];
    const code = name[1] === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    // A reference to no character matches no line, and leaves that line unmeasured.
    return code <= 0x10ffff ? String.fromCodePoint(code) : `&${name};`;
  });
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

/**
 * The lines with each declared footnote marker dropped, or why a marker could
 * not be: each must be found once on its page, ending a word. `reading` names
 * the reading in the reason, when it is not the split's.
 */
export function withFootnoteMarkersDropped(lines: Line[], markers: readonly FootnoteMarker[], reading = ""): { lines: Line[] } | { problem: string } {
  const dropped = [...lines];
  for (const { page, printed, marker } of markers) {
    // Where the marker's word is found on its page, ending a word: "quórum.1" is not in "quórum.12".
    const found: { i: number; at: number }[] = [];
    for (const [i, line] of dropped.entries()) {
      if (line.page !== page) continue;
      for (let at = line.words.indexOf(printed); at !== -1; at = line.words.indexOf(printed, at + 1)) {
        if (!/\S/u.test(line.words.charAt(at + printed.length))) found.push({ i, at });
      }
    }
    if (found.length !== 1) {
      return { problem: `the declared footnote marker "${printed}" is found ${found.length === 0 ? "on no line" : `${found.length} times`} of page ${page}${reading}; it must be found once, ending a word.` };
    }
    const { i, at } = found[0];
    const words = dropped[i].words;
    const end = at + printed.length;
    dropped[i] = { ...dropped[i], words: words.slice(0, end - marker.length) + words.slice(end) };
  }
  return { lines: dropped };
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
 * Where each rule that takes a run of lines stands in one reading of a text:
 * for a rule with `from` and no `until`, the page on which it has begun to
 * take lines; for a rule with `until`, whether its range is open or closed.
 * Give each reading of a text a map of its own.
 */
export type RulesTaking = Map<SetAsideRule, number | "open" | "closed">;

/** Whether a declared rule takes a line. */
export function takes(rule: SetAsideRule, line: Line, taking: RulesTaking): boolean {
  if (rule.pages && (line.page < rule.pages.first || line.page > rule.pages.last)) return false;
  if (rule.line) return matches(rule.line, line);
  if (rule.until) {
    // One range: from the `from` line, or the first line of its pages, through the first later `until` line.
    const state = taking.get(rule);
    if (state === "closed") return false;
    if (state === "open") {
      if (matches(rule.until, line)) taking.set(rule, "closed");
      return true;
    }
    if (rule.from && !matches(rule.from, line)) return false;
    taking.set(rule, "open");
    return true;
  }
  if (rule.from) {
    if (taking.get(rule) === line.page) return true;
    if (!matches(rule.from, line)) return false;
    taking.set(rule, line.page);
  }
  return true;
}

/** The first rule whose range opened in a reading and never met its `until` line. */
export function rangeNeverClosed(rules: readonly SetAsideRule[], taking: RulesTaking): SetAsideRule | undefined {
  return rules.find((rule) => rule.until && taking.get(rule) === "open");
}

function matches(pattern: RegExp, line: Line): boolean {
  return line.words !== "" && new RegExp(pattern.source, pattern.flags).test(line.words);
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
 * first closing words after it opens. The text is read as if the note were not
 * there: what stands after its closing words goes on from what stood before
 * its opening words, on the line where it opened, so a heading's title that
 * goes on after a note stays one title. No space is put where none was
 * printed, and where there was space on either side of a note one space is
 * kept. Give each reading of a text a cutter of its own.
 */
export class CompilersNoteCutter {
  private readonly marks: readonly CompilersNoteMarks[];
  /** The note that has opened and not closed. */
  private open: { note: MarkedCompilersNote; closes: string } | undefined;
  /** The line being put together while a note runs on: its words outside notes so far, and the notes in it. */
  private held: Held | undefined;

  constructor(marks: readonly CompilersNoteMarks[]) {
    this.marks = marks;
  }

  /**
   * What the split reads for this line: the line with every note cut out, the
   * words after a note that ran on from an earlier line joined to that line;
   * or no line, while a note runs on or when no words are left outside notes.
   * With it come the notes in what it gives, and the last page of the lines
   * it was put together from, which the provision it goes with came from too.
   * A line untouched by any note is given back as it is, with no page. A
   * blank line inside a note is the note's.
   */
  cut(line: Line): { line: Line | undefined; opened: MarkedCompilersNote[]; lastPage?: number } {
    if (this.marks.length === 0) return { line, opened: [] };
    if (line.words === "") return { line: this.open ? undefined : line, opened: [] };
    const words = line.words;
    let at = 0;
    const held: Held = this.held ?? { words: "", opened: [], lastPage: line.page };
    held.lastPage = line.page;
    this.held = held;
    if (this.open) {
      const close = words.indexOf(this.open.closes);
      const end = close === -1 ? words.length : close + this.open.closes.length;
      this.open.note.words = joinWords([this.open.note.words, words.slice(0, end)]);
      if (close === -1) return { line: undefined, opened: [] };
      this.open = undefined;
      at = end;
    } else if (this.nextOpening(words, 0) === undefined) {
      this.held = undefined;
      return { line, opened: [] };
    }
    for (;;) {
      const next = this.nextOpening(words, at);
      keepOutside(held, line, at, words.slice(at, next?.index ?? words.length));
      if (!next) break;
      const note: MarkedCompilersNote = { markName: next.marks.name, words: "", page: line.page, lineOnPage: line.lineOnPage };
      held.opened.push(note);
      const close = words.indexOf(next.marks.closes, next.index + next.marks.opens.length);
      const end = close === -1 ? words.length : close + next.marks.closes.length;
      note.words = words.slice(next.index, end);
      if (close === -1) {
        this.open = { note, closes: next.marks.closes };
        return { line: undefined, opened: [] };
      }
      at = end;
    }
    this.held = undefined;
    const kept = held.words.trimEnd();
    if (held.from === undefined || kept === "") return { line: undefined, opened: held.opened, lastPage: held.lastPage };
    return { line: { ...held.from, words: kept }, opened: held.opened, lastPage: held.lastPage };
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

/** A line being put together around notes. */
interface Held {
  /** Where its first words outside a note are printed: their line, page and column. */
  from?: Line;
  /** Its words outside notes so far. */
  words: string;
  opened: MarkedCompilersNote[];
  /** The page of the last line it takes words from. */
  lastPage: number;
}

/**
 * Adds words printed outside a note, starting at column `at` of a line's
 * words, to the line being put together. They touch the words before them
 * where nothing was printed between, and stand one space apart where space
 * was printed on either side.
 */
function keepOutside(held: Held, line: Line, at: number, piece: string): void {
  if (piece.trim() === "") {
    if (piece !== "" && held.words !== "" && !/\s$/u.test(held.words)) held.words += " ";
    return;
  }
  if (held.from === undefined) {
    // The line's first words outside a note keep the column they are printed at.
    held.from = { ...line, indent: line.indent + at + (piece.length - piece.trimStart().length) };
    held.words = piece.trimStart();
    return;
  }
  const spaced = /\s$/u.test(held.words) || /^\s/u.test(piece);
  held.words = `${held.words.trimEnd()}${spaced ? " " : ""}${piece.trimStart()}`;
}

/** Pieces of text joined by single spaces, with no space at either end. */
function joinWords(pieces: string[]): string {
  return pieces.join(" ").replace(/\s+/g, " ").trim();
}
