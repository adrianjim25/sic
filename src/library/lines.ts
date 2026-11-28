// A base text's lines, and which declared rule sets each one aside. The split
// and the mechanical check both read a text this way: the split from the
// reading that keeps the PDF's layout, the check from its second reading.

import type { BodyOfLawDefinition, SetAsideRule } from "./definition.ts";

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
