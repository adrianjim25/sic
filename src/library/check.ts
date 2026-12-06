// The mechanical check (issue #8): the Library's words for one base text,
// compared with a second reading of that text made apart from the split. For a
// PDF, the split reads poppler's text with the layout kept, and the check reads
// the same PDF in the order its content is drawn, which poppler assembles into
// words by a different path.
//
// Every word of the second reading must be in exactly one place, in order: a
// provision or rule group, with its heading and the structure headings above
// it; the front matter; a compiler's note a whole-line rule sets aside; or a
// compiler's note found by its marks inside a provision, kept with that
// provision. Lines a declared exclusion takes
// are left out of both, and so are the footnote markers the definition
// declares, which must be where it says in both. "The same words" means the same runs of characters
// between spaces, in the same order: line breaks and the double spaces of
// justified text do not count, but a space inside a word or a word joined to
// the next does. The one allowance: where the second reading runs words
// together, it is matched by those words with the spaces taken out, as it
// cannot say where they were (see joinedPieces). And where the definition
// declares lineEndHyphens, a word of the second reading that ends its line
// with a hyphen, with the word that starts the next line, matches one word
// of the Library: the two run together, with the hyphen or without it
// (ADR 0011).

import type { BuiltBodyOfLaw, NumberedText, PlaceInText, PrintedAs, StructureUnit } from "./build.ts";
import { pathsBefore, unitsEntered } from "./build.ts";
import { formatAddress } from "./address.ts";
import type { BodyOfLawDefinition, CompilersNoteMarks, HeadingForm } from "./definition.ts";
import type { Line, SetAsideKind } from "./lines.ts";
import { linesOf, type RulesTaking, setAsideRules, takes, withFootnoteMarkersDropped } from "./lines.ts";

/** The check's verdict; a failure says where the two first part, and, when the second reading has words there, their page and line in it. */
export type CheckOutcome = { passed: true } | { passed: false; difference: string; at?: PlaceInText };

/** One word, and where it is: a page of the second reading, or a place in the Library. */
interface Word {
  word: string;
  where: string;
  /** Its page and line in the second reading, for a word of the second reading. */
  at?: PlaceInText;
  /** For a word of the second reading, whether it is the last on its line. */
  endsLine?: boolean;
}

const PARTS = ["provisions", "front matter", "compiler's notes", "compiler's notes inside provisions"] as const;
type Part = (typeof PARTS)[number];

/** Compares one body of law's Library words with the second reading of its base text. */
export function checkWords(definition: BodyOfLawDefinition, body: BuiltBodyOfLaw, secondReading: string): CheckOutcome {
  // The second reading must show each declared footnote marker where the split found it, or the check fails.
  const lines = withFootnoteMarkersDropped(linesOf(secondReading), definition.footnoteMarkers ?? [], " of the second reading");
  if ("problem" in lines) return { passed: false, difference: lines.problem };
  const read = wordsOfReading(definition, lines.lines);
  const held = wordsOfLibrary(definition, body);
  for (const part of PARTS) {
    const difference = firstDifference(held[part], read[part], definition.lineEndHyphens !== undefined);
    if (difference !== undefined) {
      const at = difference.at;
      return { passed: false, difference: `In the ${part}, ${difference.text}`, ...(at ? { at } : {}) };
    }
  }
  return { passed: true };
}

/** The second reading's words, each in the part a declared rule puts it in. Excluded lines are left out. */
function wordsOfReading(definition: BodyOfLawDefinition, lines: Line[]): Record<Part, Word[]> {
  const words: Record<Part, Word[]> = { provisions: [], "front matter": [], "compiler's notes": [], "compiler's notes inside provisions": [] };
  // An excluded line is in no part; it is left out of both readings.
  const into: Record<SetAsideKind, Part | undefined> = {
    exclusion: undefined,
    "compiler's note": "compiler's notes",
    "front matter": "front matter",
  };
  const rules = setAsideRules(definition);
  const takingFrom: RulesTaking = new Map();
  // The lines no rule takes, which hold the provisions and the notes marked inside them.
  const provisionLines: Pick<Line, "page" | "lineOnPage" | "words">[] = [];
  for (const line of lines) {
    const taker = rules.find(({ rule }) => takes(rule, line, takingFrom));
    const part = taker ? into[taker.kind] : "provisions";
    if (part === "provisions") provisionLines.push(line);
    else if (part !== undefined) for (const word of wordsIn(line.words)) words[part].push({ word, where: `page ${line.page}`, at: { page: line.page, line: line.lineOnPage, inSecondReading: true } });
  }
  const read = readAroundNotes(provisionLines, definition.markedCompilersNotes ?? []);
  words.provisions = read.outside;
  words["compiler's notes inside provisions"] = read.notes;
  return words;
}

/** The Library's words for one body of law, in the order of the text. */
function wordsOfLibrary(definition: BodyOfLawDefinition, body: BuiltBodyOfLaw): Record<Part, Word[]> {
  const provisions: Word[] = [];
  const compilersNotesInside: Word[] = [];
  const add = (text: string, where: string, into = provisions) => {
    for (const word of wordsIn(text)) into.push({ word, where });
  };
  const addNumbered = (numbered: NumberedText) => {
    const where = formatAddress(numbered.address);
    // A second cite is printed in the heading, after the title.
    const heading = printedHeading(definition.provision, numbered.address.number, numbered.title, numbered.printedAs);
    add(numbered.secondCite ? `${heading} ${numbered.secondCite.printed}` : heading, `the heading of ${where}`);
    for (const paragraph of numbered.text) add(paragraph.words, where);
    for (const note of numbered.compilersNotes ?? []) add(note, `the compiler's notes kept with ${where}`, compilersNotesInside);
  };

  // A rule group's heading and words come just before its first member.
  const groupStartingAt = new Map(body.ruleGroups.map((group) => [group.members[0], group]));
  let previous: StructureUnit[] = [];
  const enter = (path: StructureUnit[]) => {
    for (const { unit } of unitsEntered(previous, path)) {
      const level = definition.structure.find((l) => l.name === unit.level);
      // A level the definition does not declare has no printed form, so none of its words can match.
      // A heading with no number is its line as printed.
      const heading = unit.number === "" ? unit.name : level ? printedHeading(level, unit.number, unit.name, unit.printedAs) : `${unit.level} ${unit.number} ${unit.name}`;
      add(heading, `the heading of ${unit.level} ${unit.number}`);
    }
    previous = path;
  };
  for (const provision of body.provisions) {
    for (const path of pathsBefore(body, provision)) enter(path);
    const group = groupStartingAt.get(provision.address.number);
    if (group) addNumbered(group);
    addNumbered(provision);
  }
  for (const path of pathsBefore(body)) enter(path);

  const aside = (paragraphs: string[], part: Part) =>
    paragraphs.flatMap((paragraph) => wordsIn(paragraph).map((word) => ({ word, where: `the ${part}` })));
  return {
    provisions,
    "front matter": aside(body.frontMatter, "front matter"),
    "compiler's notes": aside(body.compilersNotes, "compiler's notes"),
    "compiler's notes inside provisions": compilersNotesInside,
  };
}

/**
 * The words of lines read as one run of text, each line break a space, with
 * the compiler's notes found by their marks taken out: the words outside every
 * note, and the notes' words. This reads apart from the split's cutter, so the
 * check catches a split that cuts a note out wrongly, as by putting a space
 * where none was printed. A note ends at the first closing words after it
 * opens; one that never closes runs to the end.
 */
function readAroundNotes(lines: Pick<Line, "page" | "lineOnPage" | "words">[], marks: readonly CompilersNoteMarks[]): { outside: Word[]; notes: Word[] } {
  // The run of text, and the offset in it at which each line starts.
  const starts: number[] = [];
  let run = "";
  for (const line of lines) {
    starts.push(run.length);
    run += `${line.words}\n`;
  }
  const placeAt = (offset: number): PlaceInText => {
    const line = lines[lastAtOrBefore(starts, offset)];
    return { page: line?.page ?? 0, line: line?.lineOnPage ?? 0, inSecondReading: true };
  };
  const wordAt = (word: string, offset: number): Word => {
    const at = placeAt(offset);
    return { word, where: `page ${at.page}`, at };
  };
  // The stretches of the run outside notes, kept touching each other, and the notes.
  const outside: { text: string; from: number }[] = [];
  const notes: Word[] = [];
  let at = 0;
  while (at < run.length) {
    const opening = marks
      .map((m) => ({ index: run.indexOf(m.opens, at), marks: m }))
      .filter(({ index }) => index !== -1)
      .sort((a, b) => a.index - b.index)[0];
    if (!opening) {
      outside.push({ text: run.slice(at), from: at });
      break;
    }
    outside.push({ text: run.slice(at, opening.index), from: at });
    const close = run.indexOf(opening.marks.closes, opening.index + opening.marks.opens.length);
    const end = close === -1 ? run.length : close + opening.marks.closes.length;
    // Each word of a note is found at its own place: a note may run on to another line or page.
    for (const match of run.slice(opening.index, end).matchAll(/\S+/gu)) notes.push(wordAt(match[0], opening.index + match.index));
    at = end;
  }
  // Words are found in the stretches joined as they stand, so two pieces of a word either side of a note are one word.
  const joined = outside.map(({ text }) => text).join("");
  // Where each stretch starts in the joined text, to find a word's place in the run.
  const joinedStarts: number[] = [];
  let length = 0;
  for (const { text } of outside) {
    joinedStarts.push(length);
    length += text.length;
  }
  const words: Word[] = [];
  for (const match of joined.matchAll(/\S+/gu)) {
    const stretch = lastAtOrBefore(joinedStarts, match.index);
    const offset = (outside[stretch]?.from ?? 0) + match.index - (joinedStarts[stretch] ?? 0);
    words.push({ ...wordAt(match[0], offset), endsLine: joined[match.index + match[0].length] === "\n" });
  }
  return { outside: words, notes };
}

/** The index of the last of ascending numbers that is at most `value`, or 0. */
function lastAtOrBefore(ascending: number[], value: number): number {
  let low = 0;
  let high = ascending.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (ascending[middle] <= value) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** A heading as the base text prints it: word, number and separator, then the name, each as its own line printed them. */
function printedHeading(form: HeadingForm, number: string, name: string, printedAs: PrintedAs | undefined): string {
  const { word, separator, nameJoined } = printedAs ?? { word: form.words[0], separator: form.separators[0] };
  return `${word} ${number}${separator}${nameJoined ? "" : " "}${name}`;
}

function wordsIn(text: string): string[] {
  return text.split(/\s+/u).filter((word) => word !== "");
}

/**
 * Where the Library's words first part from the second reading's, for the
 * lawyer to find in the PDF, with the second reading's page and line there:
 * its last word's, when the Library goes on after it ends.
 */
function firstDifference(held: Word[], read: Word[], lineEndHyphens: boolean): { text: string; at: PlaceInText | undefined } | undefined {
  let i = 0;
  let r = 0;
  for (;;) {
    while (i < held.length && r < read.length && held[i].word === read[r].word) {
      i++;
      r++;
    }
    if (i === held.length || r === read.length) break;
    if (lineEndHyphens && brokenAtLineEnd(held[i].word, read, r)) {
      i++;
      r += 2;
      continue;
    }
    const pieces = joinedPieces(held, i, read[r].word);
    if (pieces === 0) break;
    i += pieces;
    r++;
  }
  if (i === held.length && r === read.length) return undefined;

  const around = (words: Word[], at: number) => {
    const shown = words.slice(Math.max(0, at - CONTEXT), at + CONTEXT).map((w) => w.word).join(" ");
    return `"${at > CONTEXT ? "… " : ""}${shown}${at + CONTEXT < words.length ? " …" : ""}"`;
  };
  if (i === held.length) {
    return { text: `the Library ends where the second reading goes on, at ${read[r].where}: ${around(read, r)}`, at: read[r].at };
  }
  if (r === read.length) {
    return { text: `the Library goes on, in ${held[i].where}, after the second reading ends: ${around(held, i)}`, at: read.at(-1)?.at };
  }
  return { text: `${held[i].where} has ${around(held, i)} where the second reading has, at ${read[r].where}, ${around(read, r)}`, at: read[r].at };
}

/**
 * How many of the Library's words, from the i-th on, make up exactly one word
 * of the second reading when run together: two or more, or 0 when none do. A
 * Word PDF's justified lines can be drawn with spaces so narrow that the second
 * reading runs their words together, though the reading with the layout kept
 * has them apart (#137). Every letter must still match; only where the second
 * reading has no space does it not vouch for the Library's spaces.
 */
function joinedPieces(held: Word[], i: number, runTogether: string): number {
  let joined = "";
  let j = i;
  while (j < held.length && runTogether.startsWith(joined + held[j].word)) {
    joined += held[j].word;
    j++;
    if (joined.length === runTogether.length) return j - i >= 2 ? j - i : 0;
  }
  return 0;
}

/** Whether a Library word is the second reading's word r, ending its line with a hyphen, run together with the next line's first word, with or without the hyphen. */
function brokenAtLineEnd(word: string, read: Word[], r: number): boolean {
  const end = read[r];
  const next = read[r + 1];
  if (!end.endsLine || !end.word.endsWith("-") || next === undefined) return false;
  return word === end.word + next.word || word === end.word.slice(0, -1) + next.word;
}

// How many words on each side of a difference are shown.
const CONTEXT = 6;
