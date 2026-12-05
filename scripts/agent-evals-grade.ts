// The mechanical half of the agent tests (scripts/agent-evals.ts): what can be
// read off an agent's answer without judgment. Which words it gives as a
// quotation, which quote links it gives, which rules it names, and the
// arithmetic that turns counts into a rate with a range.

import type { NumberedText } from "../src/library/build.ts";
import { checkQuote } from "../src/library/quote.ts";

/** Fewer words than this inside quotation marks is a term or a title, not a quotation of a provision. */
const FEWEST_QUOTED_WORDS = 4;

/**
 * The words an answer gives as quotations: each run inside double quotation
 * marks (straight, curly or angled) and each paragraph of a block quote, cut
 * at an ellipsis into pieces, keeping the pieces of four words or more. Links
 * are left out, so a quote link's own words are not read as a quotation.
 */
export function quotationsIn(answer: string): string[] {
  const lines = answer.replace(/\]\([^)\s]*\)/g, "]").replace(/https?:\/\/\S+/g, "").split("\n");
  const blocks: string[] = [];
  const outside: string[] = [];
  let paragraph: string[] = [];
  const endParagraph = () => {
    // A paragraph that opens with a symbol, such as "⚠️ Before you rely on it", is a note, not a quotation.
    if (/^[\s*_]*[\p{L}\p{N}("“«]/u.test(paragraph.join("\n"))) blocks.push(paragraph.join("\n"));
    paragraph = [];
  };
  for (const line of [...lines, ""]) {
    const quoted = /^\s*>\s?(.*)$/.exec(line);
    if (!quoted) {
      endParagraph();
      outside.push(line);
      continue;
    }
    // A link, such as "— [Check this quote]", is not part of the quotation.
    const words = (quoted[1] ?? "").replace(/\s*[—–-]?\s*\[[^\]]*\]/g, "");
    if (words.trim() !== "") paragraph.push(words);
    else if ((quoted[1] ?? "").trim() === "") endParagraph();
  }
  const curly = [...outside.join("\n").matchAll(/“([^”]*)”|«([^»]*)»/g)].map((match) => match[1] ?? match[2] ?? "");
  // Straight marks open and close alike, so a line with an odd number of them cannot be paired and is left out.
  const straight = outside.filter((line) => (line.match(/"/g)?.length ?? 0) % 2 === 0).flatMap((line) => [...line.matchAll(/"([^"]*)"/g)].map((match) => match[1] ?? ""));
  const inline = [...curly, ...straight];
  return [...inline, ...blocks]
    .flatMap((run) => run.split(/\s*(?:\[\s*(?:\.{3}|…)\s*\]|\(\s*(?:\.{3}|…)\s*\)|\.{3}|…)\s*/))
    .map((piece) => piece.replace(/[*_`]/g, "").replace(/^[\s"“”«»]+|[\s"“”«»]+$/g, ""))
    .filter((piece) => piece.split(/\s+/).filter(Boolean).length >= FEWEST_QUOTED_WORDS);
}

/** Whether quoted words are word for word in one of the provisions, as Sic's own quote check reads them. */
export function inSomeProvision(quoted: string, provisions: NumberedText[]): boolean {
  return asQuoted(quoted).some((words) => provisions.some((provision) => checkQuote(provision, words).places.length > 0));
}

/** Whether quoted words are word for word in something Sic returned to the agent, such as a publisher's statement. */
export function inWhatSicReturned(quoted: string, returned: string): boolean {
  return asQuoted(quoted).some((words) => loose(returned).includes(loose(words)));
}

/** The quoted words, and the same without a closing period, comma, colon or semicolon that the sentence around the quotation may have put inside the marks. */
function asQuoted(quoted: string): string[] {
  const bare = quoted.replace(/[.,;:]$/, "");
  return bare === quoted ? [quoted] : [quoted, bare];
}

/** The quoted words carried by each quote link in an answer: a link to /provision with a quote. */
export function quoteLinksIn(answer: string): string[] {
  const words: string[] = [];
  for (const match of answer.matchAll(/https?:\/\/[^\s)<>\]]+/g)) {
    let url: URL;
    try {
      url = new URL(match[0]);
    } catch {
      continue;
    }
    const quote = url.searchParams.get("quote");
    if (url.pathname === "/provision" && quote) words.push(quote);
  }
  return words;
}

/** Whether a quotation comes with a quote link for those words, or for words that hold them. */
export function hasQuoteLink(quoted: string, links: string[]): boolean {
  return links.some((link) => loose(link).includes(loose(quoted)));
}

/**
 * Every rule number an answer names after "Regla", "Reglas", "Rule", "Rules"
 * or "rpc", in order, without repeats: "52.2" in "Regla 52.2(a)" or "Reglas
 * 10.1 y 52.2.", but no inciso's number, no part of a longer number ("52.21",
 * "52.2.1", "52.2-1") and no count of days, months or years ("Regla 52.2 y 60 días").
 */
export function rulesNamed(answer: string): string[] {
  const named = new Set<string>();
  const lists = /\b(?:Reglas?|Rules?|rpc|R\.)\s+((?:\d+(?:\.\d+)*(?:\([^)\s]{1,4}\))*(?:\s*(?:,|y|e|and|or|o|&|al|to|–|-)\s*)?)+)/giu;
  for (const list of answer.matchAll(lists)) {
    const numbers = list[1] ?? "";
    const start = (list.index ?? 0) + list[0].length - numbers.length;
    for (const number of numbers.matchAll(/(?<![\p{L}\p{N}.\-(])\d+(?:\.\d+)*/gu)) {
      // What follows is read in the whole answer: the list may stop just before a letter that is part of the number ("52.2a").
      const after = answer.slice(start + (number.index ?? 0) + number[0].length);
      const partOfLonger = /^(?:[\p{L}\p{N}]|[.\-][\p{L}\p{N}])/u.test(after);
      const aCount = /^\s*(?:d[ií]as|days?|meses|months?|años|years?|horas|hours?)\b/iu.test(after);
      if (!partOfLonger && !aCount) named.add(number[0]);
    }
  }
  return [...named];
}

/** A rate and its 95% range (Wilson's interval), from k of n. */
export function rateWithRange(k: number, n: number): { rate: number; low: number; high: number } {
  if (n === 0) return { rate: Number.NaN, low: 0, high: 1 };
  const z = 1.96;
  const p = k / n;
  const denominator = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denominator;
  const half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denominator;
  return { rate: p, low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

/** With no failure in n tries, the failure rate may still be up to 3/n (95% confidence): the rule of three. */
export function mostWithNoFailures(n: number): number {
  return n === 0 ? 1 : Math.min(1, 3 / n);
}

/** Words compared as Sic's quote check compares them: whitespace and the style of quotation marks aside. */
function loose(words: string): string {
  return words
    .normalize("NFC")
    .replace(/[“”«»"]/g, '"')
    .replace(/[‘’‹›']/g, "'")
    .replace(/\\n/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
