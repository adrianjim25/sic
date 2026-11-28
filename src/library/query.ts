// Questions asked of the Library that is held in memory: which provision or
// rule group has a number, and where given words appear. There is no
// database; the Library is small enough to read through on every question
// (issue #1, "No database").
//
// An answer is exact or it is nothing. A number the Library does not hold, or
// words it does not contain, are reported as not found, never matched to the
// nearest ones (issue #1, "Verbatim, or nothing").

import type { BuiltBodyOfLaw, Library, NumberedText } from "./build.ts";

/** A provision or rule group, with the body of law that holds it. */
export interface Found {
  body: BuiltBodyOfLaw;
  numbered: NumberedText;
}

/**
 * Every provision or rule group whose number, as currently printed, is exactly
 * the one typed. The lawyer may type the provision word before it, as the
 * body of law prints it. Spaces around it and the case of the
 * provision word do not matter; nothing else is forgiven.
 */
export function findByNumber(library: Library, typed: string): Found[] {
  const found: Found[] = [];
  for (const body of library.bodiesOfLaw) {
    const number = withoutProvisionWord(typed.trim(), body.provisionWord);
    for (const numbered of [...body.ruleGroups, ...body.provisions]) {
      if (numbered.address.number === number) found.push({ body, numbered });
    }
  }
  return found;
}

function withoutProvisionWord(typed: string, word: string): string {
  const start = typed.slice(0, word.length);
  const rest = typed.slice(word.length);
  if (start.toLocaleLowerCase("es") === word.toLocaleLowerCase("es") && /^\s/.test(rest)) return rest.trim();
  return typed;
}

/** Where some words sit in a sentence: [start, end) positions into it. */
export interface Span {
  start: number;
  end: number;
}

/** One sentence where the searched words appear, with each place they appear in it. */
export interface Hit extends Found {
  /** The sentence as the Library holds it, or the title when the words are in the title. */
  sentence: string;
  /** Where the words appear in the sentence, in order. */
  matches: Span[];
}

export interface SearchAnswer {
  /** The words searched for, with spaces at either end and runs of spaces dropped. Empty when none were given. */
  words: string;
  /** Every sentence they appear in, in the order of the text. */
  hits: Hit[];
}

/**
 * Every sentence of a provision's or rule group's title or words where the
 * given words appear together, starting at the start of a word. Accents and
 * capital letters are ignored, and so is how much space there is between
 * words; nothing else is. Front matter and compiler's notes are not searched,
 * since they are not the text of any provision.
 */
export function searchWords(library: Library, typed: string): SearchAnswer {
  const words = typed.trim().replace(/\s+/g, " ");
  const wanted = fold(words).text;
  if (wanted === "") return { words: "", hits: [] };

  const hits: Hit[] = [];
  for (const body of library.bodiesOfLaw) {
    for (const numbered of inTextOrder(body)) {
      for (const sentence of [numbered.title, ...numbered.text.map((p) => p.words)].flatMap(sentencesOf)) {
        const matches = placesIn(sentence, wanted);
        if (matches.length > 0) hits.push({ body, numbered, sentence, matches });
      }
    }
  }
  return { words, hits };
}

/** A body of law's rule groups and provisions, each rule group just before its first member. */
function inTextOrder(body: BuiltBodyOfLaw): NumberedText[] {
  const groupStartingAt = new Map(body.ruleGroups.map((group) => [group.members[0], group]));
  return body.provisions.flatMap((provision) => {
    const group = groupStartingAt.get(provision.address.number);
    return group ? [group, provision] : [provision];
  });
}

/**
 * A paragraph cut after each full stop, question mark or exclamation mark,
 * perhaps followed by a closing quote or bracket. A semicolon or colon does
 * not end a sentence, so a list of incisos joined by them stays whole.
 */
function sentencesOf(paragraph: string): string[] {
  return paragraph
    .trim()
    .split(/(?<=[.?!][”"’)\]]*)\s+/u)
    .filter((sentence) => sentence !== "");
}

/** Where the folded words appear in a sentence, starting at the start of a word. */
function placesIn(sentence: string, wanted: string): Span[] {
  const folded = fold(sentence);
  const places: Span[] = [];
  let from = 0;
  for (;;) {
    const at = folded.text.indexOf(wanted, from);
    if (at === -1) return places;
    const last = at + wanted.length - 1;
    if (at === 0 || !/[\p{L}\p{N}]/u.test(folded.text[at - 1])) {
      places.push({ start: folded.starts[at], end: folded.ends[last] });
      from = last + 1;
    } else {
      from = at + 1;
    }
  }
}

/**
 * Text with accents taken off, in small letters, and every run of spaces made
 * one. Each character of the result remembers where in the original it came
 * from, so a match can be shown in the original's own letters.
 */
function fold(original: string): { text: string; starts: number[]; ends: number[] } {
  let text = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  for (const character of original) {
    const end = at + character.length;
    const folded = /\s/.test(character)
      ? text.endsWith(" ") ? "" : " "
      : character.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es");
    for (const unit of folded) {
      text += unit;
      for (let i = 0; i < unit.length; i++) {
        starts.push(at);
        ends.push(end);
      }
    }
    at = end;
  }
  return { text, starts, ends };
}
