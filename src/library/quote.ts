// Quote checking (issue #20): whether quoted words are in a provision's words.
//
// Matching ignores differences in whitespace and in the style of quotation
// marks, and nothing else: capitals, accents and punctuation all count. A run
// of whitespace matches any other run, and the end of one paragraph and the
// start of the next are a run of whitespace between them; whitespace is never
// matched by none, so "Junta de" is not in "Juntade". Straight, curly and
// angled double marks match one another, as do straight, curly and angled
// single marks. An accented letter typed as a letter and a combining accent is
// the same letter, so the quotation is read in its composed form first.

import type { NumberedText } from "./build.ts";

/** Where quoted words are in one paragraph of a provision: `start` and `end` are positions in its words. */
export interface QuotedPlace {
  paragraph: number;
  start: number;
  end: number;
}

/** What a quote check found: the quoted words as given, trimmed, and every place they are. No places means the words are not there. */
export interface QuoteCheck {
  words: string;
  places: QuotedPlace[];
}

export function checkQuote(numbered: NumberedText, quoted: string): QuoteCheck {
  const words = quoted.normalize("NFC").trim();
  const wanted = loosen(words).text;
  if (wanted === "") return { words, places: [] };

  // The provision's words as one text, a paragraph break being whitespace.
  const paragraphStarts: number[] = [];
  let joined = "";
  for (const paragraph of numbered.text) {
    if (joined !== "") joined += "\n";
    paragraphStarts.push(joined.length);
    joined += paragraph.words;
  }
  const { text, starts, ends } = loosen(joined);

  const places: QuotedPlace[] = [];
  for (let at = text.indexOf(wanted); at !== -1; at = text.indexOf(wanted, at + wanted.length)) {
    places.push(...inParagraphs(starts[at], ends[at + wanted.length - 1], paragraphStarts, numbered));
  }
  return { words, places };
}

/** Whether two runs of words are the same, differences in whitespace and in the style of quotation marks aside. */
export function sameQuoted(a: string, b: string): boolean {
  const loose = (words: string) => loosen(words.normalize("NFC").trim()).text;
  return loose(a) === loose(b);
}

/** A range of the joined text, cut at paragraph breaks into a place in each paragraph it covers. */
function inParagraphs(start: number, end: number, paragraphStarts: number[], numbered: NumberedText): QuotedPlace[] {
  const places: QuotedPlace[] = [];
  for (const [paragraph, offset] of paragraphStarts.entries()) {
    const length = numbered.text[paragraph]?.words.length ?? 0;
    const from = Math.max(start, offset) - offset;
    const to = Math.min(end, offset + length) - offset;
    if (from < to) places.push({ paragraph, start: from, end: to });
  }
  return places;
}

const DOUBLE_MARKS = /["“”„‟«»]/u;
const SINGLE_MARKS = /['‘’‚‛‹›]/u;

/**
 * The text with each run of whitespace made one space and each quotation mark
 * made the straight one, with where each character of it came from in the
 * original: `starts[i]` to `ends[i]`.
 */
function loosen(original: string): { text: string; starts: number[]; ends: number[] } {
  let text = "";
  const starts: number[] = [];
  const ends: number[] = [];
  for (let i = 0; i < original.length; ) {
    const character = original[i];
    if (/\s/u.test(character)) {
      let end = i;
      while (end < original.length && /\s/u.test(original[end])) end++;
      text += " ";
      starts.push(i);
      ends.push(end);
      i = end;
      continue;
    }
    text += DOUBLE_MARKS.test(character) ? '"' : SINGLE_MARKS.test(character) ? "'" : character;
    starts.push(i);
    ends.push(i + 1);
    i++;
  }
  return { text, starts, ends };
}
