// Questions asked of the Library that is held in memory: which provision or
// rule group has a number, and where given words appear. There is no
// database; the Library is small enough to read through on every question
// (issue #1, "No database").
//
// An answer is exact or it is nothing. A number the Library does not hold, or
// words it does not contain, are reported as not found, never matched to the
// nearest ones (issue #1, "Verbatim, or nothing").

import type { BuiltBodyOfLaw, Library, NumberedText } from "./build.ts";
import { findByCite, type CiteAnswer } from "./second-cite.ts";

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

/** Where a typed jump lands (issue #58), or why it lands nowhere. */
export type Jump =
  | { kind: "found"; found: Found }
  | { kind: "nothing typed" }
  | { kind: "no such body"; shortName: string }
  | { kind: "not held"; number: string; body: BuiltBodyOfLaw }
  /** Words with a space in them that are no number, address or name of a body of law, nor a cite in a declared written style, such as "3 LPRA § 9655". */
  | { kind: "not reached"; typed: string; body: BuiltBodyOfLaw }
  /** A second cite in a declared written style that no provision carries (issue #61). */
  | Extract<CiteAnswer, { kind: "cite not held" }>;

/**
 * Where a jump typed while reading a body of law lands: a number in the body
 * being read, with its provision word or without; an address with a short
 * name from any body, such as "lpau 3.14"; or a number after another body's
 * provision word, when exactly one body uses that word; or a provision's
 * second cite, in a written style its body of law declares (issue #61).
 * Never a near guess: a short name the Library does not hold, a number the
 * body named does not have, or a cite no provision carries, is said so.
 */
export function jumpTarget(library: Library, typed: string, reading: BuiltBodyOfLaw): Jump {
  const trimmed = typed.trim().replace(/\s+/g, " ");
  if (trimmed === "") return { kind: "nothing typed" };
  const here = withoutProvisionWord(trimmed, reading.provisionWord);
  const inReading = numberedIn(reading, here);
  if (inReading) return { kind: "found", found: { body: reading, numbered: inReading } };
  const cited = findByCite(library.bodiesOfLaw, trimmed);
  if (cited) return cited;
  const named = /^(\p{L}[\p{L}\p{N}_-]*) (.+)$/u.exec(trimmed);
  // No provision number holds a space: words that do, and name no body of law, are no number at all.
  if (!named) return /\s/u.test(here) ? { kind: "not reached", typed: here, body: reading } : { kind: "not held", number: here, body: reading };
  const [, first, rest] = named;
  const byShortName = library.bodiesOfLaw.find((body) => body.shortName === first);
  if (byShortName) {
    const found = findByAddress(library, trimmed);
    return found ? { kind: "found", found } : { kind: "not held", number: rest, body: byShortName };
  }
  if (first.toLocaleLowerCase("es") === reading.provisionWord.toLocaleLowerCase("es")) return { kind: "not held", number: here, body: reading };
  const byWord = library.bodiesOfLaw.filter((body) => body.provisionWord.toLocaleLowerCase("es") === first.toLocaleLowerCase("es"));
  if (byWord.length === 1) {
    const numbered = numberedIn(byWord[0], rest);
    return numbered ? { kind: "found", found: { body: byWord[0], numbered } } : { kind: "not held", number: rest, body: byWord[0] };
  }
  return { kind: "no such body", shortName: first };
}

/** The provision or rule group a body of law numbers exactly so today. */
function numberedIn(body: BuiltBodyOfLaw, number: string): NumberedText | undefined {
  return [...body.ruleGroups, ...body.provisions].find((numbered) => numbered.address.number === number);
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
 * given words appear together, starting at the start of a word, in the body
 * of law with the short name `only` when it is given, or in every one. Accents and
 * capital letters are ignored, and so is how much space there is between
 * words; nothing else is. Front matter and compiler's notes are not searched,
 * since they are not the text of any provision.
 *
 * The words are looked for in each whole paragraph, so where sentences are
 * cut never decides whether words are found: "Ley Núm. 235" is found even if
 * a sentence were wrongly cut after "Núm.". The sentence is cut out only to
 * show the words in.
 */
export function searchWords(library: Library, typed: string, only?: string): SearchAnswer {
  const words = typed.trim().replace(/\s+/g, " ");
  const wanted = fold(words).text;
  if (wanted === "") return { words: "", hits: [] };

  const hits: Hit[] = [];
  for (const body of library.bodiesOfLaw) {
    if (only !== undefined && body.shortName !== only) continue;
    for (const numbered of inTextOrder(body)) {
      for (const paragraph of [numbered.title, ...numbered.text.map((p) => p.words)]) {
        for (const excerpt of excerptsOf(paragraph, placesIn(paragraph, wanted))) {
          hits.push({ body, numbered, ...excerpt });
        }
      }
    }
  }
  return { words, hits };
}

/** A body of law's rule groups and provisions, each rule group just before its first member. */
export function inTextOrder(body: BuiltBodyOfLaw): NumberedText[] {
  const groupStartingAt = new Map(body.ruleGroups.map((group) => [group.members[0], group]));
  return body.provisions.flatMap((provision) => {
    const group = groupStartingAt.get(provision.address.number);
    return group ? [group, provision] : [provision];
  });
}

/**
 * The sentences of a paragraph that hold the given places, each with the
 * places in it. A place that runs over the end of a sentence takes in the
 * next one too, so the words found are always shown whole.
 */
function excerptsOf(paragraph: string, places: Span[]): { sentence: string; matches: Span[] }[] {
  const sentences = sentenceSpansOf(paragraph);
  const excerpts: { span: Span; matches: Span[] }[] = [];
  for (const place of places) {
    const first = sentences.find((s) => place.start < s.end) ?? place;
    const last = sentences.find((s) => place.end <= s.end) ?? place;
    const previous = excerpts.at(-1);
    if (previous && first.start < previous.span.end) {
      previous.span.end = Math.max(previous.span.end, last.end);
      previous.matches.push(place);
    } else {
      excerpts.push({ span: { start: first.start, end: last.end }, matches: [place] });
    }
  }
  return excerpts.map(({ span, matches }) => ({
    sentence: paragraph.slice(span.start, span.end),
    matches: matches.map((m) => ({ start: m.start - span.start, end: m.end - span.start })),
  }));
}

/**
 * Where each sentence of a paragraph lies. A sentence ends at a full stop,
 * question mark or exclamation mark, perhaps followed by a closing quote or
 * bracket, when the next word begins with a capital letter or an opening
 * mark. A semicolon or colon does not end one, so a list of incisos joined by
 * them stays whole; nor does the period of a citation such as "Núm. 235",
 * "Art. 45" or "L.P.R.A. sec. 2208", since a number or a small letter follows
 * it, or the word before it has periods inside.
 */
function sentenceSpansOf(paragraph: string): Span[] {
  const spans: Span[] = [];
  let start = paragraph.length - paragraph.trimStart().length;
  for (const end of paragraph.matchAll(/[.?!][”"’)\]]*(?=\s+(\S))/gu)) {
    const after = end.index + end[0].length;
    const next = end[1] ?? "";
    const wordBefore = /\S*$/u.exec(paragraph.slice(start, end.index))?.[0] ?? "";
    if (!/^[\p{Lu}“"‘(¿¡]/u.test(next) || wordBefore.includes(".")) continue;
    spans.push({ start, end: after });
    start = paragraph.indexOf(next, after);
  }
  spans.push({ start, end: paragraph.trimEnd().length });
  return spans;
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

/** A provision or rule group found by an address, with the inciso the address names, if it names one. */
export interface FoundByAddress extends Found {
  inciso?: string;
}

/**
 * The provision or rule group an address names, as a lawyer writes it:
 * "rpc 52.2", or "rpc 52.2(e)" for an inciso. The number must be the one
 * currently printed, and an inciso must be one the provision's words mark.
 * Spaces around the address do not matter; nothing else is forgiven.
 */
export function findByAddress(library: Library, typed: string): FoundByAddress | undefined {
  const match = /^(\S+)\s+([^\s(]+)((?:\([^\s()]+\))*)$/u.exec(typed.trim());
  if (!match) return undefined;
  const [, shortName, number, inciso] = match;
  const body = library.bodiesOfLaw.find((b) => b.shortName === shortName);
  const numbered = body && [...body.ruleGroups, ...body.provisions].find((n) => n.address.number === number);
  if (!body || !numbered) return undefined;
  if (inciso === "") return { body, numbered };
  return numbered.text.some((p) => p.inciso === inciso) ? { body, numbered, inciso } : undefined;
}
