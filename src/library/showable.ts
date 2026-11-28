// What the lawyer reads before signing must be what is signed (ADR 0002,
// ADR 0004). Text the tool reads from a file may hold characters that a
// terminal or a page acts on instead of showing: control characters (escape
// sequences, carriage returns, backspaces), format characters (bidirectional
// overrides and isolates, zero-width characters), line and paragraph
// separators, and private-use characters. Any of them could erase, overwrite,
// reorder or hide words while the lawyer reads them, so the lawyer would sign
// words they were not shown. A file the lawyer signs or approves is refused if
// it holds one, and the commands print what they show through `visible`.

const UNSHOWABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Co}]/u;

/** How a refusal names the problem: "a character that a terminal could act on instead of showing". */
export const UNSHOWABLE_SAYS = "a character that a terminal could act on instead of showing";

function codeOf(character: string): string {
  return `U+${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0")}`;
}

/**
 * The first such character anywhere in a value, as "U+001B", or undefined when
 * there is none. Every string inside the value is looked at, keys included.
 * The value comes from a file anyone on the computer may have written, before
 * its shape is checked, so it is walked with a list of what is left to look
 * at rather than by recursion: nesting however deep cannot exhaust the stack
 * and stop the build (CODING_STANDARDS.md, "One bad input fails alone").
 */
export function unshowableIn(value: unknown): string | undefined {
  const left: unknown[] = [value];
  while (left.length > 0) {
    const next = left.pop();
    if (typeof next === "string") {
      const found = UNSHOWABLE.exec(next)?.[0];
      if (found !== undefined) return codeOf(found);
    } else if (Array.isArray(next)) {
      // Pushed in reverse, so the first character found is the first in the file's order.
      for (let i = next.length - 1; i >= 0; i--) left.push(next[i]);
    } else if (typeof next === "object" && next !== null) {
      for (const [key, item] of Object.entries(next).reverse()) left.push(item, key);
    }
  }
  return undefined;
}

/** A line with every such character written out as ⟨U+001B⟩, so that printing it can hide nothing. */
export function visible(line: string): string {
  return line.replace(new RegExp(UNSHOWABLE.source, "gu"), (c) => `⟨${codeOf(c)}⟩`);
}
