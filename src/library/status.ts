// A provision's text status: what is vouched for about one text of it, in one
// language (GLOSSARY.md; issue #1, "Text status"). It is put together when the
// tool starts, from the built body of law, its signed amendment register
// (register.ts) and the amendment watch's file, and is never part of the
// Library record: a flag that changes is not a change to a provision's words.

import { createHash } from "node:crypto";

import { formatIdentity } from "./address.ts";
import type { AppliedOperation } from "./amendments.ts";
import type { BuiltBodyOfLaw, NumberedText } from "./build.ts";
import type { BaseTextSource } from "./definition.ts";
import type { Language, RegisterContents, Touch } from "./register.ts";
import type { BodyOfLawWatch, MeasureNotice, PendingBillFlag } from "./watch.ts";

export interface TextStatus {
  language: Language;
  /** The compilation the words come from, what its publisher says of it, and the pages they are on. */
  source: BaseTextSource & { pages: number[] };
  /** The law whose approved wording the words are, when they were applied by hand (issue #12). The source above is then the base text it replaces. */
  handApplied: AppliedOperation | undefined;
  /** The law that added the provision, when its addition was applied by hand; a later law may since have replaced its words. */
  addedBy: string | undefined;
  /** The register the laws below come from: every law it knows to touch the provision. */
  register: { number: number; signedOn: string };
  /**
   * Each law in the amendment register that touches the provision. A law the
   * base text does not include, with no approved operation, is known but not
   * approved: the words (or the number) shown are superseded. A law whose
   * operation the lawyer approved is applied (issue #12).
   */
  laterLaws: LaterLaw[];
  /** The date the legislature's record was last checked for amendments to the body of law, when it has been. */
  amendmentsCheckedThrough: string | undefined;
  /**
   * Each bill awaiting the Governor's signature that would amend it, and each
   * one that became a law the amendment register does not hold yet. Never the
   * bill's wording.
   */
  pendingBills: PendingBillFlag[];
  /**
   * The date the lawyer last recorded comparing the provision with its PDF
   * page, when they have (issue #21), and whether it was these words they
   * compared: a law whose wording was approved since, or a new base text,
   * leaves the comparison standing for earlier words only. It is the lawyer's
   * record, not the publisher's.
   */
  comparedWithPage: { on: string; ofTheseWords: boolean } | undefined;
  /** The fingerprint of what is served now: the title and words, where they come from, and their pages. A comparison made now records it. */
  wordingFingerprint: string;
}

/** A law in the register that touches a provision, and whether the base text includes it. */
export interface LaterLaw {
  law: string;
  link: string;
  /** What the law does to this provision. */
  touch: Exclude<Touch, { operation: "add" }>;
  /**
   * "in the base text": the base text already includes it; "applied": the
   * lawyer approved its operation, and the build applied it; "not approved":
   * neither, so what it changed is superseded.
   */
  state: "in the base text" | "applied" | "not approved";
}

/**
 * What a card's status mark says at a glance:
 * - "superseded": a law the register knows changed the provision, and its
 *   change is not approved, so what is shown is not current;
 * - "new-law": a bill that touches it became a law, and the amendment
 *   register does not hold the law yet, so the words shown may not be current;
 * - "attention": a bill awaiting signature would amend it;
 * - "hand-applied": its words are a law's wording the lawyer approved, and
 *   neither of the above holds;
 * - "clear": no law in the register is unapproved for it, and no bill flags it.
 */
export type StatusMark = "superseded" | "new-law" | "attention" | "hand-applied" | "clear";

export function textStatusOf(
  body: BuiltBodyOfLaw,
  provision: NumberedText,
  watch: BodyOfLawWatch | undefined,
  register: RegisterContents,
  applied: readonly AppliedOperation[],
  comparison?: { on: string; wordingFingerprint: string },
): TextStatus {
  const identity = formatIdentity(provision.identity);
  const language = body.baseText.language;
  const appliedHere = applied.filter((a) => a.identity === identity && a.language === language);
  const laterLaws: LaterLaw[] = register.laws.flatMap((law) =>
    law.touches.flatMap((touch): LaterLaw[] => {
      if (touch.operation === "add" || touch.identity !== identity) return [];
      const state = law.includedInBaseText[language]
        ? "in the base text"
        : appliedHere.some((a) => a.law === law.law && a.operation === touch.operation)
          ? "applied"
          : "not approved";
      return [{ law: law.law, link: law.link, touch, state }];
    }),
  );
  // The build applies each provision's operations in the register's order, so the last one applied gave it its words.
  const handApplied = appliedHere.filter((a) => a.operation !== "renumber").at(-1);
  const wordingFingerprint = wordingFingerprintOf(provision, handApplied?.law ?? body.baseText.compilation);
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
    handApplied,
    addedBy: appliedHere.find((a) => a.operation === "add")?.law,
    register: { number: register.number, signedOn: register.signedOn },
    laterLaws,
    // A law the lawyer has signed into the register is the register's to show from then on (issue #27).
    pendingBills: (watch?.flags.get(identity) ?? []).filter((flag) => flag.becameLaw === undefined || !register.laws.some((law) => law.law === flag.becameLaw?.law)),
    comparedWithPage: comparison && { on: comparison.on, ofTheseWords: comparison.wordingFingerprint === wordingFingerprint },
    wordingFingerprint,
  };
}

/**
 * A fingerprint of what the lawyer compares with the page: the title and the
 * words as served, where they come from, and the pages they are on. A
 * renumbering changes none of these, so a comparison survives it; replaced
 * wording or a new base text changes it.
 */
function wordingFingerprintOf(provision: NumberedText, source: string): string {
  const compared = {
    source,
    pages: provision.pages,
    title: provision.title,
    text: provision.text.map((p) => ({ inciso: p.inciso ?? null, depth: p.depth, words: p.words })),
  };
  return createHash("sha256").update(JSON.stringify(compared)).digest("hex");
}

export function markOf(status: TextStatus): StatusMark {
  if (status.laterLaws.some((law) => law.state === "not approved")) return "superseded";
  if (status.pendingBills.some((flag) => flag.becameLaw !== undefined)) return "new-law";
  if (status.pendingBills.length > 0) return "attention";
  return status.handApplied !== undefined ? "hand-applied" : "clear";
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
  if (law.touch.operation === "renumber" && law.state !== "not approved") {
    const moved = `renumbered it from ${law.touch.addressAtTheTime} as ${law.touch.becomes}`;
    return law.state === "applied" ? `${moved}; the renumbering is applied.` : `${moved}; the base text includes it.`;
  }
  if (law.state === "in the base text") return "the base text includes it.";
  if (law.state === "applied") return "applied by hand.";
  return law.touch.operation === "renumber"
    ? `known, and its renumbering as ${law.touch.becomes} is not approved; the number shown is superseded.`
    : "known, and its wording is not approved; the words shown are superseded.";
}

/** How hand-applied wording came to be: "typed from the law's scan and approved by the lawyer against it". */
export function describeTranscription(applied: AppliedOperation): string {
  const how = applied.transcribedBy === "typed" ? "typed from the law's scan" : `transcribed from the law's scan as an ${applied.transcribedBy === "OCR draft" ? "OCR" : "AI model's"} draft`;
  return `${how} and approved by the lawyer against it`;
}

/**
 * A flagging bill as one line: "P. de la C. 887, sent to the Governor on
 * 2026-11-17"; or, once it became law, "P. de la C. 887 became Ley 7-2026 on
 * 2026-11-27 (sent to the Governor on 2026-11-17); the amendment register
 * does not hold it yet".
 */
export function describeBill(flag: PendingBillFlag): string {
  if (flag.becameLaw !== undefined) {
    const sent = flag.sentToGovernor === undefined ? "" : ` (sent to the Governor on ${flag.sentToGovernor})`;
    return `${flag.bill} became ${flag.becameLaw.law} on ${flag.becameLaw.on}${sent}; the amendment register does not hold it yet`;
  }
  return `${flag.bill}, sent to the Governor on ${flag.sentToGovernor ?? "a date not recorded"}`;
}

/** What a flag is, as a heading for it: a bill awaiting signature, or a new law. */
export function billHeading(flag: PendingBillFlag): string {
  return flag.becameLaw === undefined ? "Bill awaiting signature" : "New law not yet in the register";
}

/** Where a measure the watch found stands, as words: "sent to the Governor on 2026-11-20". */
export function describeStage(notice: MeasureNotice): string {
  switch (notice.stage) {
    case undefined:
      return "where it stands has not been read";
    case "in the legislature":
      return "in the legislature";
    case "sent to the Governor":
      return `sent to the Governor on ${notice.sentToGovernor ?? "a date not recorded"}`;
    case "law":
      return notice.becameLaw === undefined ? "became law" : `became ${notice.becameLaw.law} on ${notice.becameLaw.on}`;
    case "vetoed":
      return "vetoed";
  }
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
  const { source, amendmentsCheckedThrough, handApplied } = status;
  const parts = [
    ...(handApplied === undefined
      ? [
          `Text status: ${source.compilation}, published by ${source.publisher}, which says: “${source.upToDate}”.`,
          describeOfficial(source.official),
          `${formatPages(source.pages)}.`,
        ]
      : [
          `Text status: hand-applied wording of ${handApplied.law} (${handApplied.pdf}), ${describeTranscription(handApplied)} on ${handApplied.approvedOn}.`,
          status.addedBy !== undefined
            ? `${status.addedBy} added this provision; the ${source.compilation} does not hold it.`
            : `It replaces the words of the ${source.compilation} (${formatPages(source.pages)}).`,
        ]),
    amendmentsCheckedThrough === undefined ? "No check for amendments is recorded." : `Amendments checked through ${amendmentsCheckedThrough}.`,
    ...(status.laterLaws.length === 0
      ? [`No law in amendment register no. ${status.register.number} (signed on ${status.register.signedOn}) touches it.`]
      : status.laterLaws.map((law) =>
          law.touch.operation === "renumber" && law.state !== "not approved"
            ? `${law.law} renumbered it from ${law.touch.addressAtTheTime} as ${law.touch.becomes}.`
            : law.state === "in the base text"
            ? `${law.law} amended it; the base text includes it.`
            : law.state === "applied"
              ? `${law.law} amended it; its wording is applied by hand.`
              : `Superseded: ${law.law} (${law.link}) ${supersededBy(law)}; ${law.touch.operation === "renumber" ? "this number is" : "these words are"} not current.`,
        )),
    ...status.pendingBills.map((flag) => `${billHeading(flag)}: ${describeBill(flag)}.`),
  ];
  return parts.join(" ");
}
