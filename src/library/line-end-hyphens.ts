// Words broken across two lines with a hyphen (issue #195 slice E, ADR 0011).
// A definition that declares `lineEndHyphens` has each such break joined into
// one word: by its declared pair, or else by the one form the base text prints
// whole elsewhere. Nothing is guessed: a break neither declared nor settled so
// fails the build.

import type { LineEndHyphens } from "./definition.ts";
import type { PlaceInText } from "./build.ts";

// A word: letters, with hyphens only between letters.
const WORD = "[\\p{L}\\p{M}]+(?:-[\\p{L}\\p{M}]+)*";
const BROKEN = new RegExp(`(${WORD})-$`, "u");
const GOES_ON = new RegExp(`^(${WORD})`, "u");
const WORDS = new RegExp(WORD, "gu");

/** One pair joined, as printed: "pro-" at a line's end, "ceedings" on the next, served "proceedings". */
export interface JoinedPair {
  before: string;
  after: string;
  served: string;
}

/** Where a run of lines is, for a failure to name. */
interface Where {
  where: string;
  at: PlaceInText;
}

/** Joins the lines of one body of law, and keeps what it joined and what it could not settle. */
export class LineEndJoins {
  private readonly declared = new Map<string, boolean>();
  private readonly printed = new Set<string>();
  /** Pairs joined, by key, in the order the text first breaks them; `declared` tells which the definition settled. */
  private readonly joined = new Map<string, JoinedPair & { declared: boolean }>();
  private readonly unsettled = new Map<string, { before: string; after: string; both: boolean } & Where>();

  /** `words` is every line of the base text, for the forms it prints whole. */
  constructor(rule: LineEndHyphens, words: readonly string[]) {
    for (const pair of rule.keep) this.declared.set(pair.toLowerCase(), true);
    for (const pair of rule.drop) this.declared.set(pair.toLowerCase(), false);
    for (const line of words) for (const [word] of line.matchAll(WORDS)) this.printed.add(word.toLowerCase());
  }

  /** Lines joined into running text, as `joinLines` joins them, except where a line ends with a broken word. */
  join(lines: readonly string[], where: Where): string {
    let text = "";
    let last = "";
    for (const line of lines) {
      const words = line.trim();
      if (words === "") continue;
      const before = BROKEN.exec(last)?.[1];
      const after = GOES_ON.exec(words)?.[1];
      const keep = text !== "" && before !== undefined && after !== undefined ? this.settle(before, after, where) : undefined;
      text = keep === undefined ? (text === "" ? words : `${text} ${words}`) : `${keep ? text : text.slice(0, -1)}${words}`;
      last = words;
    }
    return text.replace(/\s+/gu, " ");
  }

  /** Whether the pair keeps its hyphen, or undefined when nothing settles it. */
  private settle(before: string, after: string, where: Where): boolean | undefined {
    const key = `${before}-${after}`.toLowerCase();
    // shortcut: a word with a hyphen of its own gives one key for a break at either hyphen ("sub-ject-matter"); key on the break's place if a text ever needs both.
    const declared = this.declared.get(key);
    const withHyphen = this.printed.has(key);
    const without = this.printed.has(`${before}${after}`.toLowerCase());
    const keep = declared ?? (withHyphen !== without ? withHyphen : undefined);
    if (keep === undefined) {
      if (!this.unsettled.has(key)) this.unsettled.set(key, { before, after, both: withHyphen, ...where });
      return undefined;
    }
    if (!this.joined.has(key)) this.joined.set(key, { before, after, served: keep ? `${before}-${after}` : `${before}${after}`, declared: declared !== undefined });
    return keep;
  }

  /** What the build fails on: every pair not settled and every declared pair the text never breaks, in one message. */
  problem(): { message: string; at?: PlaceInText } | undefined {
    const unsettled = [...this.unsettled.values()].map(
      ({ before, after, both, where }) =>
        `"${before}-" / "${after}" (in the paragraph or heading name from ${where}): ${both ? `both "${before}${after}" and "${before}-${after}" are` : `neither "${before}${after}" nor "${before}-${after}" is`} printed whole elsewhere.`,
    );
    const unused = [...this.declared.keys()].filter((key) => !this.joined.has(key)).map((key) => `"${key}" is declared under lineEndHyphens, and no line of a paragraph or a heading's name breaks there.`);
    if (unsettled.length + unused.length === 0) return undefined;
    const parts = [
      ...(unsettled.length > 0
        ? [`${unsettled.length === 1 ? "A word broken at a line's end is" : `${unsettled.length} words broken at a line's end are`} not settled by the text, all listed here; look at each on its page and declare it under lineEndHyphens "keep" or "drop". ${unsettled.join(" ")}`]
        : []),
      ...unused,
    ];
    return { message: parts.join(" "), at: [...this.unsettled.values()][0]?.at };
  }

  /** The pairs the definition settled, and the pairs the text settled, in the order the text first breaks them. */
  report(): { declared: JoinedPair[]; settled: JoinedPair[] } {
    const pairs = [...this.joined.values()];
    const plain = ({ before, after, served }: JoinedPair): JoinedPair => ({ before, after, served });
    return { declared: pairs.filter((p) => p.declared).map(plain), settled: pairs.filter((p) => !p.declared).map(plain) };
  }
}
