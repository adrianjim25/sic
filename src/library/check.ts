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
// are left out of both. "The same words" means the same runs of characters
// between spaces, in the same order: line breaks and the double spaces of
// justified text do not count, but a space inside a word or a word joined to
// the next does.

import type { BuiltBodyOfLaw, NumberedText, StructureUnit } from "./build.ts";
import { unitsEntered } from "./build.ts";
import { formatAddress } from "./address.ts";
import type { BodyOfLawDefinition, HeadingForm, SetAsideRule } from "./definition.ts";
import type { MarkedCompilersNote, SetAsideKind } from "./lines.ts";
import { CompilersNoteCutter, linesOf, setAsideRules, takes } from "./lines.ts";

export type CheckOutcome = { passed: true } | { passed: false; difference: string };

/** One word, and where it is: a page of the second reading, or a place in the Library. */
interface Word {
  word: string;
  where: string;
}

const PARTS = ["provisions", "front matter", "compiler's notes", "compiler's notes inside provisions"] as const;
type Part = (typeof PARTS)[number];

/** Compares one body of law's Library words with the second reading of its base text. */
export function checkWords(definition: BodyOfLawDefinition, body: BuiltBodyOfLaw, secondReading: string): CheckOutcome {
  const read = wordsOfReading(definition, secondReading);
  const held = wordsOfLibrary(definition, body);
  for (const part of PARTS) {
    const difference = firstDifference(held[part], read[part]);
    if (difference !== undefined) return { passed: false, difference: `In the ${part}, ${difference}` };
  }
  return { passed: true };
}

/** The second reading's words, each in the part a declared rule puts it in. Excluded lines are left out. */
function wordsOfReading(definition: BodyOfLawDefinition, text: string): Record<Part, Word[]> {
  const words: Record<Part, Word[]> = { provisions: [], "front matter": [], "compiler's notes": [], "compiler's notes inside provisions": [] };
  // An excluded line is in no part; it is left out of both readings.
  const into: Record<SetAsideKind, Part | undefined> = {
    exclusion: undefined,
    "compiler's note": "compiler's notes",
    "front matter": "front matter",
  };
  const rules = setAsideRules(definition);
  const takingFrom = new Map<SetAsideRule, number>();
  // A note found by its marks is cut out of the lines no rule takes, as the split cuts it.
  const cutter = new CompilersNoteCutter(definition.markedCompilersNotes ?? []);
  const compilersNotes: MarkedCompilersNote[] = [];
  for (const read of linesOf(text)) {
    const taker = rules.find(({ rule }) => takes(rule, read, takingFrom));
    const part = taker ? into[taker.kind] : "provisions";
    if (part === undefined) continue;
    const { line, opened } = part === "provisions" ? cutter.cut(read) : { line: read, opened: [] };
    compilersNotes.push(...opened);
    if (line === undefined) continue;
    for (const word of wordsIn(line.words)) words[part].push({ word, where: `page ${line.page}` });
  }
  // Notes never overlap, so their words in the order they open are their words in the order of the text.
  for (const note of compilersNotes) {
    for (const word of wordsIn(note.words)) words["compiler's notes inside provisions"].push({ word, where: `page ${note.page}` });
  }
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
    add(printedHeading(definition.provision, numbered.address.number, numbered.title), `the heading of ${where}`);
    for (const paragraph of numbered.text) add(paragraph.words, where);
    for (const note of numbered.compilersNotes ?? []) add(note, `the compiler's notes kept with ${where}`, compilersNotesInside);
  };

  // A rule group's heading and words come just before its first member.
  const groupStartingAt = new Map(body.ruleGroups.map((group) => [group.members[0], group]));
  let previous: StructureUnit[] = [];
  for (const provision of body.provisions) {
    for (const { unit } of unitsEntered(previous, provision.structure)) {
      const level = definition.structure.find((l) => l.name === unit.level);
      // A level the definition does not declare has no printed form, so none of its words can match.
      const heading = level ? printedHeading(level, unit.number, unit.name) : `${unit.level} ${unit.number} ${unit.name}`;
      add(heading, `the heading of ${unit.level} ${unit.number}`);
    }
    previous = provision.structure;
    const group = groupStartingAt.get(provision.address.number);
    if (group) addNumbered(group);
    addNumbered(provision);
  }

  const aside = (paragraphs: string[], part: Part) =>
    paragraphs.flatMap((paragraph) => wordsIn(paragraph).map((word) => ({ word, where: `the ${part}` })));
  return {
    provisions,
    "front matter": aside(body.frontMatter, "front matter"),
    "compiler's notes": aside(body.compilersNotes, "compiler's notes"),
    "compiler's notes inside provisions": compilersNotesInside,
  };
}

/** A heading as the base text prints it: word, number and separator, then the name. */
function printedHeading(form: HeadingForm, number: string, name: string): string {
  return `${form.word} ${number}${form.separator} ${name}`;
}

function wordsIn(text: string): string[] {
  return text.split(/\s+/u).filter((word) => word !== "");
}

/** Where the Library's words first part from the second reading's, for the lawyer to find in the PDF. */
function firstDifference(held: Word[], read: Word[]): string | undefined {
  let i = 0;
  while (i < held.length && i < read.length && held[i].word === read[i].word) i++;
  if (i === held.length && i === read.length) return undefined;

  const around = (words: Word[]) => {
    const shown = words.slice(Math.max(0, i - CONTEXT), i + CONTEXT).map((w) => w.word).join(" ");
    return `"${i > CONTEXT ? "… " : ""}${shown}${i + CONTEXT < words.length ? " …" : ""}"`;
  };
  if (i === held.length) {
    return `the Library ends where the second reading goes on, at ${read[i].where}: ${around(read)}`;
  }
  if (i === read.length) {
    return `the Library goes on, in ${held[i].where}, after the second reading ends: ${around(held)}`;
  }
  return `${held[i].where} has ${around(held)} where the second reading has, at ${read[i].where}, ${around(read)}`;
}

// How many words on each side of a difference are shown.
const CONTEXT = 6;
