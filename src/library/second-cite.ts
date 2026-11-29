// Reaching a provision by its second cite (issue #61): the cite its heading
// prints, such as the L.P.R.A. cite "(3 L.P.R.A. § 9655)", which the build
// holds apart from its title (issue #59). A body of law's definition declares
// each written style a cite is accepted in: "{title} L.P.R.A. § {section}",
// "{title} L.P.R.A. sec. {section}", "{title} LPRA sec. {section}". A typed
// cite reaches a provision when it is one of those styles written with that
// provision's title and section numbers, exactly. Spacing may differ anywhere
// but inside a number; nothing else is forgiven, and there is no nearest
// guess.
//
// A cite is never an address or an identity (ADR 0003): whatever reaches a
// provision by its cite names it by its address.
//
// The build tests a definition's cross-reference patterns that read a second
// cite against the written styles that definition declares (issue #116), with
// the cites written here: each style, each spacing the cite matcher forgives.
// A pattern in a definition that declares no second cite, which names another
// body's cites, is tested against that body's styles (issue #122).

import { formatAddress } from "./address.ts";
import type { BuiltBodyOfLaw, NumberedText, SecondCite } from "./build.ts";
import { BuildError } from "./build.ts";
import type { Found } from "./query.ts";

/** The two parts of a cite a written style names. */
const PARTS = ["title", "section"] as const;
type Part = (typeof PARTS)[number];

/** More characters than any cite in any written style is typed with, spacing included. */
const LONGEST_CITE = 200;

/** A written style in pieces: its words, with every space taken out, and the places of its parts. */
type Piece = { part: Part } | { words: string };

/** A cite's two numbers. */
export type CiteNumbers = Pick<SecondCite, Part>;

/** Any number: letters and digits, perhaps with a hyphen or a period inside, never a bracket or a mark. */
const ANY_NUMBER = "[\\p{L}\\p{N}](?:[\\p{L}\\p{N}.-]*[\\p{L}\\p{N}])?";

/** A run of spaces of other kinds, a line break among them, which the cite matcher forgives as it forgives one space. */
const WIDEST_SPACING = " \t\u00a0\n";
/** The spaces of other kinds in the widest run, each tried alone where the run would make a cite too long to read. */
const OTHER_SPACES = ["\t", "\u00a0", "\n"];

/**
 * Spacing the cite matcher forgives, each put between every two characters of
 * a style's words and around its parts, to write a cite with: none, one space,
 * and the widest run.
 */
const SPACINGS = ["", " ", WIDEST_SPACING];

/** What some typed words reach as a second cite. */
export type CiteAnswer =
  | { kind: "found"; found: Found }
  /** The words are a cite in a declared style, and no provision carries it. `cite` is the words with runs of spaces made one; `name` the cite's, "L.P.R.A.". */
  | { kind: "cite not held"; cite: string; name: string };

/** What the Reader and agents are told of a cite no provision carries, with the cite's name where it is known. */
export function citeNotHeld(cite: string, name?: string): string {
  return `No provision in the Library carries the ${name === undefined ? "" : `${name} `}cite “${cite}”.`;
}

/**
 * Checks a definition's written styles: at least one, each naming the title
 * and the section once, with words between them, so a number can never run
 * into the other. A wrong one refuses its definition, and its body of law
 * alone is set aside.
 */
export function checkCiteStyles(shortName: string, styles: readonly string[]): void {
  const fail = (problem: string): never => {
    throw new BuildError(`The definition of ${shortName} declares a second cite ${problem}`);
  };
  if (styles.length === 0) fail("with no written style a cite is accepted in.");
  for (const style of styles) {
    for (const part of PARTS) {
      const count = style.split(`{${part}}`).length - 1;
      if (count === 0) fail(`whose written style "${style}" names no part "${part}".`);
      if (count > 1) fail(`whose written style "${style}" names the part "${part}" twice.`);
    }
    const pieces = piecesOf(style);
    for (let i = 1; i < pieces.length; i++) {
      if ("part" in pieces[i] && "part" in pieces[i - 1]) fail(`whose written style "${style}" has nothing but spaces between its parts.`);
    }
  }
}

/**
 * The provision or rule group that typed words reach as a second cite, in a
 * written style one of the bodies of law declares; or that no provision
 * carries the cite they write; or undefined when they are no cite in any
 * declared style.
 */
export function findByCite(bodies: readonly BuiltBodyOfLaw[], typed: string): CiteAnswer | undefined {
  // A cite is short. Words far longer are none, and are never run through a pattern that could take long over them.
  if (typed.length > LONGEST_CITE) return undefined;
  for (const body of bodies) {
    for (const style of body.secondCiteStyles ?? []) {
      const pieces = piecesOf(style);
      for (const numbered of [...body.ruleGroups, ...body.provisions]) {
        // The build sets aside two provisions that one typed cite would reach, so the first is the only one.
        if (numbered.secondCite && matcher(pieces, numbered.secondCite).test(typed)) return { kind: "found", found: { body, numbered } };
      }
    }
  }
  for (const body of bodies) {
    if (body.secondCiteName === undefined) continue;
    for (const style of body.secondCiteStyles ?? []) {
      if (matcher(piecesOf(style)).test(typed)) return { kind: "cite not held", cite: typed.trim().replace(/\s+/g, " "), name: body.secondCiteName };
    }
  }
  return undefined;
}

/**
 * Every two provisions or rule groups, in the bodies of law given, that
 * carry the same cite: the same title and section in the same citation
 * system, which the cite's name gives ("L.P.R.A."), whatever written styles
 * their bodies of law declare; or the same title and section in a written
 * style both declare, whatever they name the cite, since one typed cite would
 * reach both. Each comes with what to say.
 */
export function citeClashes(bodies: readonly BuiltBodyOfLaw[]): { shortNames: string[]; problem: string }[] {
  const carriers = new Map<string, { body: BuiltBodyOfLaw; numbered: NumberedText }>();
  const clashes = new Map<string, { shortNames: string[]; problem: string }>();
  for (const body of bodies) {
    const name = body.secondCiteName;
    if (name === undefined) continue;
    for (const numbered of [...body.ruleGroups, ...body.provisions]) {
      const cite = numbered.secondCite;
      if (!cite) continue;
      const ways = [`name ${name}`, ...(body.secondCiteStyles ?? []).map((style) => `style ${style.replace(/\s+/g, "")}`)];
      for (const way of ways) {
        const key = [way, cite.title, cite.section].join("\u0000");
        const first = carriers.get(key);
        if (!first) {
          carriers.set(key, { body, numbered });
          continue;
        }
        // A written style declared twice, or with other spacing, finds the same provision again: no clash.
        if (first.numbered === numbered) continue;
        const pair = `${formatAddress(first.numbered.address)} and ${formatAddress(numbered.address)}`;
        if (clashes.has(pair)) continue;
        // Named in the first carrier's first written style.
        const style = first.body.secondCiteStyles?.[0];
        clashes.set(pair, {
          shortNames: [...new Set([first.body.shortName, body.shortName])],
          problem: `${pair} would carry the same ${first.body.secondCiteName ?? name} cite, ${style === undefined ? cite.printed : written(style, cite)}. A second cite must reach one provision; check both headings against the PDF.`,
        });
      }
    }
  }
  return [...clashes.values()];
}

/**
 * Whether the words right after a cite continue its last number, as "A" or
 * ".1" or "-1" continue "103" in "103A", "103.1" and "103-1": then the words
 * write another number, and name no provision that carries 103. A sentence's
 * punctuation, a space or the end of the words does not continue it.
 */
export function numberRunsOn(after: string): string | undefined {
  return /^(?:[\p{L}\p{N}]|[.\-](?=[\p{L}\p{N}]))+/u.exec(after)?.[0];
}

/**
 * Whether the words right before a cite run into its first number, as "1."
 * or "1-" or "A-" run into "99" in "1.99", "1-99" and "A-99", or a letter or
 * digit touches it: then the words write another number, and name no
 * provision whose cite has title 99. A space, an opening bracket or the
 * start of the words does not run into it.
 */
export function numberRunsInto(before: string): string | undefined {
  return /[\p{L}\p{N}](?:[\p{L}\p{N}]|[.\-](?=[\p{L}\p{N}]))*[.\-]?$/u.exec(before)?.[0];
}

/** The numbers of a cite written in one of the styles, with any spacing the cite matcher forgives; undefined when it is written in none. */
export function citeNumbersIn(styles: readonly string[], typed: string): CiteNumbers | undefined {
  if (typed.length > LONGEST_CITE) return undefined;
  for (const style of styles) {
    const groups = numbersMatcher(piecesOf(style)).exec(typed)?.groups;
    if (groups?.title !== undefined && groups.section !== undefined) return { title: groups.title, section: groups.section };
  }
  return undefined;
}

/** Whether words are the cite with these numbers in one of the styles, as the cite matcher reads them when it finds a provision by its cite. */
export function isCiteIn(styles: readonly string[], typed: string, numbers: CiteNumbers): boolean {
  return typed.length <= LONGEST_CITE && styles.some((style) => matcher(piecesOf(style), numbers).test(typed));
}

/**
 * A cite written in a style: first as the style writes it; then with each
 * other spacing the cite matcher forgives the same between every two
 * characters of its words and around its parts; then as the style writes it
 * with the spacing changed at one place only, each place in turn: a space
 * taken out where the style has one, or put in where it has none, and the
 * widest run put there, then each space of another kind alone. None longer
 * than the cite matcher reads is given, but the first.
 */
export function spacedCites(style: string, numbers: CiteNumbers): string[] {
  // Each character of the style's words, and each number, with whether the style puts a space before it.
  const units: { text: string; spaced: boolean }[] = [];
  let spaced = false;
  for (const piece of style.split(/(\{title\}|\{section\})/u)) {
    if (piece === "{title}" || piece === "{section}") {
      units.push({ text: numbers[piece === "{title}" ? "title" : "section"], spaced });
      spaced = false;
      continue;
    }
    for (const c of piece) {
      if (/\s/u.test(c)) spaced = true;
      else {
        units.push({ text: c, spaced });
        spaced = false;
      }
    }
  }
  const joined = (gap: (unit: { spaced: boolean }, i: number) => string) => units.map((unit, i) => (i === 0 ? "" : gap(unit, i)) + unit.text).join("");
  const asWritten = (unit: { spaced: boolean }) => (unit.spaced ? " " : "");
  const evenly = SPACINGS.map((space) => joined(() => space));
  const atOnePlace = (place: number, space: string) => joined((unit, i) => (i === place ? space : asWritten(unit)));
  const changedAtOnePlace = units.slice(1).flatMap((unit, i) => [unit.spaced ? "" : " ", WIDEST_SPACING, ...OTHER_SPACES].map((space) => atOnePlace(i + 1, space)));
  // The cite matcher reads no cite longer than LONGEST_CITE, so none is tried; spacing changed at one place still is.
  return [...new Set([joined(asWritten), ...evenly, ...changedAtOnePlace])].filter((cite, i) => i === 0 || cite.length <= LONGEST_CITE);
}

/** A written style in pieces. Its words keep no spaces: spacing is forgiven between any two of their characters. */
function piecesOf(style: string): Piece[] {
  return style
    .split(/(\{title\}|\{section\})/u)
    .flatMap((piece): Piece[] => {
      if (piece === "{title}") return [{ part: "title" }];
      if (piece === "{section}") return [{ part: "section" }];
      const words = piece.replace(/\s+/g, "");
      return words === "" ? [] : [{ words }];
    });
}

/**
 * Whole typed words that write a style: with the cite's own numbers, or, with
 * none given, with any numbers. Any spacing may stand between two characters
 * of its words and around its parts; none may stand inside a number.
 */
function matcher(pieces: Piece[], cite?: CiteNumbers): RegExp {
  return wholeWords(pieces, (part) => (cite ? escapeRegExp(cite[part]) : ANY_NUMBER));
}

/** Whole typed words that write a style with any numbers, each taken by the name of its part. */
function numbersMatcher(pieces: Piece[]): RegExp {
  return wholeWords(pieces, (part) => `(?<${part}>${ANY_NUMBER})`);
}

/** Whole typed words that write a style, each part as `number` gives its pattern. */
function wholeWords(pieces: Piece[], number: (part: Part) => string): RegExp {
  const pattern = pieces.map((piece) => ("words" in piece ? [...piece.words].map(escapeRegExp).join("\\s*") : number(piece.part))).join("\\s*");
  return new RegExp(`^\\s*${pattern}\\s*$`, "u");
}

/** A cite as a style writes it, with single spaces: "99 L.P.R.A. § 101". */
function written(style: string, cite: CiteNumbers): string {
  return style.replace(/\{(title|section)\}/gu, (_, part: Part) => cite[part]).replace(/\s+/g, " ").trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
