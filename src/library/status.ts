// A provision's text status: what is vouched for about one text of it, in one
// language (GLOSSARY.md; issue #1, "Text status"). It is put together when the
// tool starts, from the built body of law and the amendment watch's file, and
// is never part of the Library record: a flag that changes is not a change to
// a provision's words.

import { formatIdentity } from "./address.ts";
import type { BuiltBodyOfLaw, NumberedText } from "./build.ts";
import type { BaseTextSource } from "./definition.ts";
import type { BodyOfLawWatch, PendingBillFlag } from "./watch.ts";

export interface TextStatus {
  language: "es";
  /** The compilation the words come from, what its publisher says of it, and the pages they are on. */
  source: BaseTextSource & { pages: number[] };
  /**
   * What is known of laws that amended the provision after the compilation.
   * Until the body of law has an amendment register (issue #11), nothing is
   * recorded, and the status says so rather than suggest there are none.
   */
  laterLaws: "not recorded";
  /** The date the legislature's record was last checked for amendments to the body of law, when it has been. */
  amendmentsCheckedThrough: string | undefined;
  /** Each bill awaiting the Governor's signature that would amend it. Never the bill's wording. */
  pendingBills: PendingBillFlag[];
}

/**
 * What a card's status mark says at a glance:
 * - "attention": something about the text needs the lawyer's attention;
 * - "unconfirmed": nothing is flagged, but later laws are not recorded, so the
 *   tool cannot say the text is current.
 */
export type StatusMark = "attention" | "unconfirmed";

export function textStatusOf(body: BuiltBodyOfLaw, provision: NumberedText, watch: BodyOfLawWatch | undefined): TextStatus {
  return {
    language: body.baseText.language,
    source: {
      compilation: body.baseText.compilation,
      publisher: body.baseText.publisher,
      upToDate: body.baseText.upToDate,
      official: body.baseText.official,
      pages: provision.pages,
    },
    amendmentsCheckedThrough: watch?.amendmentsCheckedThrough,
    laterLaws: "not recorded",
    pendingBills: watch?.flags.get(formatIdentity(provision.identity)) ?? [],
  };
}

export function markOf(status: TextStatus): StatusMark {
  return status.pendingBills.length > 0 ? "attention" : "unconfirmed";
}

/** A pending bill as one line: "P. de la C. 887, sent to the Governor on 2026-11-17". */
export function describeBill(flag: PendingBillFlag): string {
  return `${flag.bill}, sent to the Governor on ${flag.sentToGovernor ?? "a date not recorded"}`;
}

/** Pages as a lawyer writes them: "p. 88", "pp. 71–72". */
export function formatPages(pages: number[]): string {
  if (pages.length === 0) return "page not recorded";
  const [first, last] = [pages[0], pages.at(-1) ?? pages[0]];
  return first === last ? `p. ${first}` : `pp. ${first}–${last}`;
}

/** What the publisher says about whether the text is official, as one sentence. */
export function describeOfficial(official: BaseTextSource["official"]): string {
  switch (official.says) {
    case "official":
      return `The publisher says it is official: “${official.words}”`;
    case "not official":
      return `The publisher says it is not official: “${official.words}”`;
    case "nothing":
      return "The publisher does not say whether it is official.";
  }
}

/** The text status as one paragraph, for copy text. */
export function describeStatus(status: TextStatus): string {
  const { source, amendmentsCheckedThrough } = status;
  const parts = [
    `Text status: ${source.compilation}, published by ${source.publisher}, which says: “${source.upToDate}”.`,
    describeOfficial(source.official),
    `${formatPages(source.pages)}.`,
    amendmentsCheckedThrough === undefined
      ? "No check for amendments is recorded; later laws are not recorded in the Library."
      : `Amendments checked through ${amendmentsCheckedThrough}; later laws are not recorded in the Library.`,
    ...status.pendingBills.map((flag) => `Bill awaiting signature: ${describeBill(flag)}.`),
  ];
  return parts.join(" ");
}
