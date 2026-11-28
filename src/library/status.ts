// A provision's text status: what is vouched for about one text of it, in one
// language (GLOSSARY.md; issue #1, "Text status"). It is put together when the
// tool starts, from the built body of law, its signed amendment register
// (register.ts) and the amendment watch's file, and is never part of the
// Library record: a flag that changes is not a change to a provision's words.

import { formatIdentity } from "./address.ts";
import type { BuiltBodyOfLaw, NumberedText } from "./build.ts";
import type { BaseTextSource } from "./definition.ts";
import type { RegisterContents, Touch } from "./register.ts";
import type { BodyOfLawWatch, PendingBillFlag } from "./watch.ts";

export interface TextStatus {
  language: "es";
  /** The compilation the words come from, what its publisher says of it, and the pages they are on. */
  source: BaseTextSource & { pages: number[] };
  /** The register the laws below come from: every law it knows to touch the provision. */
  register: { number: number; signedOn: string };
  /**
   * Each law in the amendment register that touches the provision. A law the
   * base text does not include, with no approved operation, is known but not
   * approved: the words (or the number) shown are superseded. Approved
   * operations come with issue #12.
   */
  laterLaws: LaterLaw[];
  /** The date the legislature's record was last checked for amendments to the body of law, when it has been. */
  amendmentsCheckedThrough: string | undefined;
  /** Each bill awaiting the Governor's signature that would amend it. Never the bill's wording. */
  pendingBills: PendingBillFlag[];
}

/** A law in the register that touches a provision, and whether the base text includes it. */
export interface LaterLaw {
  law: string;
  link: string;
  /** What the law does to this provision. */
  touch: Exclude<Touch, { operation: "add" }>;
  /** "in the base text": the base text already includes it; "not approved": it does not, and no operation is approved. */
  state: "in the base text" | "not approved";
}

/**
 * What a card's status mark says at a glance:
 * - "superseded": a law the register knows changed the provision, and its
 *   change is not approved, so what is shown is not current;
 * - "attention": a bill awaiting signature would amend it;
 * - "clear": no law in the register is unapproved for it, and no bill flags it.
 */
export type StatusMark = "superseded" | "attention" | "clear";

export function textStatusOf(
  body: BuiltBodyOfLaw,
  provision: NumberedText,
  watch: BodyOfLawWatch | undefined,
  register: RegisterContents,
): TextStatus {
  const identity = formatIdentity(provision.identity);
  const language = body.baseText.language;
  const laterLaws: LaterLaw[] = register.laws.flatMap((law) =>
    law.touches.flatMap((touch): LaterLaw[] =>
      touch.operation !== "add" && touch.identity === identity
        ? [{ law: law.law, link: law.link, touch, state: law.includedInBaseText[language] ? "in the base text" : "not approved" }]
        : [],
    ),
  );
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
    register: { number: register.number, signedOn: register.signedOn },
    laterLaws,
    pendingBills: watch?.flags.get(identity) ?? [],
  };
}

export function markOf(status: TextStatus): StatusMark {
  if (status.laterLaws.some((law) => law.state === "not approved")) return "superseded";
  return status.pendingBills.length > 0 ? "attention" : "clear";
}

/**
 * The law whose change to a provision's words is known and not approved, if
 * there is one. Such words are not current, so agent access gives none of them
 * (issue #1, "Verbatim, or nothing"). A renumbering that is not approved
 * leaves the words current: only the number shown is superseded.
 */
export function wordingNotApprovedBy(status: TextStatus): LaterLaw | undefined {
  return status.laterLaws.find((law) => law.state === "not approved" && law.touch.operation !== "renumber");
}

/** What a known but unapproved law makes superseded: the words, or the number. */
export function supersededBy(law: LaterLaw): string {
  return law.touch.operation === "renumber"
    ? `renumbers this provision as ${law.touch.becomes}, and the renumbering is not approved here`
    : "amends this provision, and its wording is not approved here";
}

/** A later law as one sentence of the text status, without its link. */
export function describeLaterLaw(law: LaterLaw): string {
  if (law.state === "in the base text") return "the base text includes it.";
  return law.touch.operation === "renumber"
    ? `known, and its renumbering as ${law.touch.becomes} is not approved; the number shown is superseded.`
    : "known, and its wording is not approved; the words shown are superseded.";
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
    amendmentsCheckedThrough === undefined ? "No check for amendments is recorded." : `Amendments checked through ${amendmentsCheckedThrough}.`,
    ...(status.laterLaws.length === 0
      ? [`No law in amendment register no. ${status.register.number} (signed on ${status.register.signedOn}) touches it.`]
      : status.laterLaws.map((law) =>
          law.state === "in the base text"
            ? `${law.law} amended it; the base text includes it.`
            : `Superseded: ${law.law} (${law.link}) ${supersededBy(law)}; ${law.touch.operation === "renumber" ? "this number is" : "these words are"} not current.`,
        )),
    ...status.pendingBills.map((flag) => `Bill awaiting signature: ${describeBill(flag)}.`),
  ];
  return parts.join(" ");
}
