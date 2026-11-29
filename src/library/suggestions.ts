// The agents' suggestions (GLOSSARY.md, spec #4): cases an agent leaves on a
// provision or rule group for the lawyer to consider (issue #69). A later
// ticket adds suggested also-read links to the same file. Each body of law's
// are kept in one plain file, <library>/suggestions/<short name>.json, apart
// from the lawyer's additions, read and written through plain-files.ts, which
// holds the file's lock, reads it again before each change, and never
// overwrites it while it cannot be read.
//
// A suggestion is a pointer only (ADR 0002): it names a case and a link to its
// opinion, and holds no opinion text and nothing that touches a provision's
// words. Everything on it is the agent's claim, the agent's name included.
// It attaches to a provision identity and records the address at the time
// (ADR 0003), so it stays on its provision after a renumbering.
//
// Agent access writes these files only to leave a suggestion (agent/access.ts).
// The lawyer decides on each in the Reader, and the decision is written on the
// suggestion, which stays in the file: a dismissed one (issue #70) is kept,
// marked with the date, so git keeps it and the same suggestion is not shown
// again. An accepted one (issue #72) is kept the same way, marked with the
// date, while the pinned case made from it goes to the lawyer's additions.
// The case is pinned before the suggestion is marked, so a suggestion whose
// case is pinned from it counts as accepted even while it is not marked: a
// run stopped between the two writes leaves nothing waiting that is decided.
// Only the Reader shows them: no agent answer ever carries one. The
// Reader also writes what opening a suggested case came to (issue #71): the
// kept copy of its opinion or why none could be fetched. The copy itself is
// kept beside the pinned cases' copies (kept-copies.ts), named by its
// fingerprint.

import { formatIdentity } from "./address.ts";
import { attachedOf, isLine, unknownFieldOf, type Attached } from "./attached.ts";
import type { Library } from "./build.ts";
import { CASE_LIMITS, citationKey } from "./case-details.ts";
import { KEPT_COPY_FIELDS, keptCopyOf, type KeptCopy } from "./kept-copies.ts";
import { siteOf } from "./opinions.ts";
import { PlainFiles, refused, type Change, type FileProblems } from "./plain-files.ts";
import { isObject } from "./record.ts";
import { isCalendarDate, isTimestamp } from "./watch.ts";

const SUGGESTIONS_FOLDER = "suggestions";

/** The longest each field of a suggested case may be, beyond those a pinned case shares, in characters. */
export const SUGGESTION_LIMITS = { whyItMatters: 300, citationCheck: 300, agent: 100 } as const;

/** What the Reader says of a suggested case whose opinion could not be fetched: #72 accepts only a case whose opinion the lawyer has seen. */
export const CANNOT_BE_ACCEPTED_UNSEEN = "This suggestion cannot be accepted until its opinion has been seen.";

/** The longest reason a suggested case may give for having no kept copy, in characters. Every reason opinions.ts gives is far shorter. */
const LONGEST_NO_COPY_REASON = 500;

/**
 * A case an agent suggests for a provision: what identifies it, a link to its
 * opinion on the Judiciary's site or CourtListener, one line on why it
 * matters, what the agent reports CourtListener's citation check returned,
 * and which agent left it, by the name it gave, and when.
 */
export type SuggestedCase = Attached & {
  name: string;
  citation: string;
  court: string;
  /** The date of the decision, written as 2026-03-12. */
  decided: string;
  link: string;
  whyItMatters: string;
  citationCheck: string;
  agent: string;
  /** When it was left, written as 2026-11-28T14:05:00.000Z. */
  leftAt: string;
  /** The copy of the opinion kept when the lawyer opened the suggestion (issue #71). Once recorded, it is never replaced. */
  keptCopy?: KeptCopy;
  /** Why the opinion's PDF could not be fetched when the lawyer last opened the suggestion, while no copy is kept. */
  noCopyBecause?: string;
  /** What the lawyer decided on it, and when; a suggestion with none waits for the lawyer. */
  decision?: Decision;
};

/**
 * What the lawyer decided on a suggestion, on which day, written as
 * 2026-11-29: dismissed (issue #70), or accepted as a pinned case (issue #72).
 */
export interface Decision {
  made: "dismissed" | "accepted";
  on: string;
}

/** What opening a suggested case came to: the copy of its opinion kept, or why none could be fetched. */
export type Opened = { keptCopy: KeptCopy } | { noCopyBecause: string };

/** The pinned cases, as far as a suggestion needs them: the lawyer's additions (Additions). */
export interface PinnedFrom {
  /** Whether a case is pinned to a provision from the suggestion left on it by `agent` at `leftAt`, with the kept copy named `sha256`. */
  holdsCaseFrom(identity: string, agent: string, leftAt: string, sha256: string): boolean;
  /** Reads the pinned cases again from their files, as another copy of the tool may have pinned one. */
  refresh(): Promise<void>;
}

/** A suggested case as an agent sends it, before it is attached to a provision and timed. */
export type SuggestedCaseDetails = Omit<SuggestedCase, keyof Attached | "leftAt" | "keptCopy" | "noCopyBecause" | "decision">;

/** The fields of a suggested case that the agent gives, in the order the file holds them. */
const DETAIL_FIELDS = ["name", "citation", "court", "decided", "link", "whyItMatters", "citationCheck", "agent"] as const;

/** What one body of law's file holds. */
interface SuggestionsFile {
  cases: SuggestedCase[];
}

/**
 * Every body of law's suggestions, as last read or written. The Reader and
 * agent access hold the same instance, so a suggestion an agent leaves shows
 * in the Reader at once.
 */
export class Suggestions {
  /** The body of law each provision and rule group the Library holds belongs to, by its identity. */
  private readonly held: Map<string, string>;
  private readonly files: PlainFiles<SuggestionsFile>;
  /** The short name of every body of law the Library holds, each with a file. */
  private readonly shortNames: string[];
  /** The pinned cases, to tell whether a suggested case's case is pinned from it, so that it counts as accepted. */
  private readonly pinnedFrom: PinnedFrom;

  private constructor(libraryDir: string, library: Library, pinnedFrom: PinnedFrom) {
    this.pinnedFrom = pinnedFrom;
    this.shortNames = library.bodiesOfLaw.map((body) => body.shortName);
    this.held = new Map(library.bodiesOfLaw.flatMap((body) => [...body.ruleGroups, ...body.provisions].map((n) => [formatIdentity(n.identity), body.shortName] as const)));
    this.files = new PlainFiles(libraryDir, {
      folder: SUGGESTIONS_FOLDER,
      calledInMessages: "suggestions file",
      empty: () => ({ cases: [] }),
      parse: parseSuggestionsFile,
      layOut: laidOut,
      problemsIn: (file, shortName) => this.notShown(file, shortName),
    });
  }

  /**
   * Reads the suggestions file of each body of law the Library holds. A
   * missing file is a body of law with no suggestions. `pinnedFrom` gives the
   * pinned cases (Additions), to tell whether a case is pinned from a suggestion.
   */
  static async read(libraryDir: string, library: Library, pinnedFrom: PinnedFrom): Promise<Suggestions> {
    const suggestions = new Suggestions(libraryDir, library, pinnedFrom);
    await suggestions.files.read(suggestions.shortNames);
    return suggestions;
  }

  /**
   * Reads every file again, before the Reader shows them: another copy of the
   * tool may have received a suggestion since, and a file may have been
   * damaged or put right by hand.
   */
  refresh(): Promise<void> {
    return this.files.refresh(this.shortNames);
  }

  /** Rises at every change, so a page rendered before it can be rendered again. */
  get version(): number {
    return this.files.version;
  }

  /** What could not be used in each body of law's file. */
  problems(): FileProblems[] {
    return this.files.problems();
  }

  /**
   * The cases suggested for a provision or rule group that wait for the
   * lawyer, in the order they were left: those with no decision, and whose
   * case is not pinned from them. Only its own body of law's file is read for
   * them, so a file vouches for its own body of law only, and one that cannot
   * be read shows nothing. Every path that asks what waits comes here: the
   * tray, the counts, the kept copies served, and opening. Accepting asks
   * undecidedCase instead, so accepting again completes a stopped run's.
   */
  pendingCasesFor(identity: string): SuggestedCase[] {
    const shortName = this.held.get(identity);
    const file = shortName === undefined ? undefined : this.files.readableFor(shortName);
    return file?.cases.filter((suggested) => suggested.identity === identity && suggested.decision === undefined && !this.isPinnedFrom(suggested)) ?? [];
  }

  /** Whether a suggested case's case is pinned to its provision from it, with its kept copy: then it counts as accepted. */
  private isPinnedFrom(suggested: SuggestedCase): boolean {
    return suggested.keptCopy !== undefined && this.pinnedFrom.holdsCaseFrom(suggested.identity, suggested.agent, suggested.leftAt, suggested.keptCopy.sha256);
  }

  /** The suggested case with this citation, however it is written (sameCaseKey), waiting on a provision or rule group; undefined when none waits there or the lawyer has decided on it. */
  pendingCase(identity: string, citation: string): SuggestedCase | undefined {
    return this.pendingCasesFor(identity).find(sameCase(identity, citation));
  }

  /**
   * The fingerprint of every kept copy a pending suggestion names, so the
   * copy is served while the suggestion waits. It goes through
   * pendingCasesFor, so a suggestion that no longer waits keeps no copy served.
   */
  keptFingerprints(): string[] {
    const identities = new Set(this.shortNames.flatMap((shortName) => this.files.readableFor(shortName)?.cases.map((suggested) => suggested.identity) ?? []));
    return [...identities].flatMap((identity) => this.pendingCasesFor(identity).flatMap((suggested) => (suggested.keptCopy ? [suggested.keptCopy.sha256] : [])));
  }

  /**
   * Records what opening a suggested case came to (issue #71). A copy already
   * recorded is never replaced, not even by a later failure or another copy
   * of the tool's fetch: it is the copy the lawyer saw. A copy kept clears the
   * reason a fetch failed before. Refused when the suggestion no longer waits
   * in its body of law's file, when the lawyer has dismissed it meanwhile
   * (issue #70), or when its link is no longer `fetched`, the
   * one the fetch started from: the file may have been corrected while the
   * site was answering, and an old fetch must not pass for the new link's.
   */
  recordOpened(shortName: string, identity: string, citation: string, fetched: string, opened: Opened): Promise<Change> {
    return this.files.change(shortName, (file) => {
      const at = file.cases.findIndex(sameCase(identity, citation));
      const found = file.cases[at];
      if (found === undefined || this.held.get(identity) !== shortName) {
        return refused(404, `No suggestion of ${citation} waits on that provision any longer. Nothing was recorded.`);
      }
      if (found.decision) {
        return refused(409, `The suggestion of ${citation} was ${found.decision.made} on ${found.decision.on} while its opinion was being fetched, so what was fetched is not recorded on it.`);
      }
      if (found.keptCopy) return undefined;
      if (found.link !== fetched) {
        return refused(409, `The suggestion of ${citation} was changed while its opinion was being fetched, so what was fetched is not recorded on it. Open it again.`);
      }
      const { noCopyBecause: _, ...rest } = found;
      const updated = "keptCopy" in opened ? { ...rest, keptCopy: opened.keptCopy } : { ...rest, noCopyBecause: opened.noCopyBecause };
      const checked = suggestedCaseOf(updated);
      if (typeof checked === "string") throw new Error(`what opening a suggested case came to was not checked before it was recorded: it ${checked}`);
      file.cases[at] = checked;
      return undefined;
    });
  }

  /**
   * Keeps a case an agent suggests, in the file of the body of law its
   * provision belongs to. The same case on the same provision is kept once:
   * leaving it again changes nothing, and is still only received, whether
   * the first still waits or the lawyer has dismissed it. It is
   * checked as the file will be read back, so nothing is written that would
   * make the file unreadable.
   */
  leaveCase(shortName: string, suggested: SuggestedCase): Promise<Change> {
    const checked = suggestedCaseOf(suggested);
    if (typeof checked === "string") throw new Error(`a suggested case was not checked before it was kept: it ${checked}`);
    return this.files.change(shortName, (file) => {
      if (!file.cases.some(sameCase(checked.identity, checked.citation))) file.cases.push(checked);
      return undefined;
    });
  }

  /**
   * Dismisses the case suggested with this citation for this provision, at
   * the lawyer's click in the Reader: it stays in the file, marked as
   * dismissed on `on`, and is not shown again. One the lawyer has already
   * decided on is refused, so a page shown before that decision changes
   * nothing.
   */
  dismissCase(shortName: string, identity: string, citation: string, on: string): Promise<Change> {
    return this.files.change(shortName, async (file) => {
      // The additions file as it is now, read while this lock is held: another copy of the tool may have pinned the
      // case from this suggestion and stopped before it marked it, and then it was accepted.
      await this.pinnedFrom.refresh();
      const suggested = file.cases.find(sameCase(identity, citation));
      if (!suggested) return refused(404, "That suggestion is not in the suggestions file. Nothing was changed.");
      if (suggested.decision) return refused(409, `That suggestion was already ${suggested.decision.made} on ${suggested.decision.on}. Nothing was changed.`);
      if (this.isPinnedFrom(suggested)) return refused(409, "That suggestion was already accepted: its case is pinned from it. Nothing was changed.");
      suggested.decision = { made: "dismissed", on };
      return undefined;
    });
  }

  /**
   * Accepts the case suggested with this citation for this provision on
   * `on`, at the lawyer's click in the Reader (issue #72): `pin` pins its case
   * in the lawyer's additions, and then the suggestion is marked as accepted,
   * so it leaves the tray and is not shown again. The suggestions file's lock
   * is held across both, so the suggestion cannot be dismissed or accepted
   * elsewhere meanwhile, and whether it still waits is checked inside it,
   * before anything is written. Refused, with nothing written, when it is no
   * longer in its body of law's file, when the lawyer has already decided on
   * it, when its kept copy is no longer the one named `sha256`, the copy shown
   * on the page the lawyer accepted it from, or when `pin` refuses. A run
   * stopped after the pin and before the mark leaves a suggestion whose case
   * is pinned from it, which counts as accepted (pendingCasesFor), and which
   * accepting again marks.
   */
  acceptCase(shortName: string, identity: string, citation: string, sha256: string, on: string, pin: (suggested: SuggestedCase) => Promise<Change>): Promise<Change> {
    return this.files.change(shortName, async (file) => {
      // The additions file as it is now, read while this lock is held: another copy of the tool may have pinned the case.
      await this.pinnedFrom.refresh();
      const suggested = file.cases.find(sameCase(identity, citation));
      if (!suggested || this.held.get(identity) !== shortName) return refused(404, `No suggestion of ${citation} waits on that provision any longer. Nothing was accepted.`);
      if (suggested.decision) return refused(409, `The suggestion of ${citation} was already ${suggested.decision.made} on ${suggested.decision.on}. Nothing was accepted.`);
      if (suggested.keptCopy?.sha256 !== sha256) return refused(409, `The kept copy of ${citation} has changed since this page showed it. Read it again before you accept the suggestion. Nothing was accepted.`);
      const pinned = await pin(suggested);
      if (pinned.kind === "refused") return pinned;
      suggested.decision = { made: "accepted", on };
      return undefined;
    });
  }

  /**
   * The suggested case with this citation on a provision or rule group that
   * the file holds undecided, whether or not its case is pinned from it: the
   * one accepting is asked for, so accepting again completes what a stopped
   * run left unmarked. Undefined when there is none, or the lawyer has decided.
   */
  undecidedCase(identity: string, citation: string): SuggestedCase | undefined {
    const shortName = this.held.get(identity);
    const file = shortName === undefined ? undefined : this.files.readableFor(shortName);
    return file?.cases.find((suggested) => sameCase(identity, citation)(suggested) && suggested.decision === undefined);
  }

  /**
   * A waiting entry that names a provision the Library does not hold, or one
   * of another body of law, as a problem: it is kept in the file and not
   * shown. One the lawyer has decided on is never shown, so it is no problem.
   */
  private notShown(file: SuggestionsFile, shortName: string): string[] {
    return file.cases.flatMap((suggested) => {
      if (suggested.decision) return [];
      const belongsTo = this.held.get(suggested.identity);
      if (belongsTo === undefined) return [`The suggested case ${suggested.citation} names ${suggested.identity}, which is not in the Library.`];
      if (belongsTo !== shortName) {
        return [`The suggested case ${suggested.citation} is in the suggestions file for ${shortName}, but names ${suggested.identity}, a provision of ${belongsTo}. It is not shown.`];
      }
      return [];
    });
  }
}

/**
 * A case an agent sends, checked by form only, with no outside call; or the
 * reason it is refused, for the agent to read. `field` gives each field as it
 * was sent. The link must be on the Judiciary's site or CourtListener, the
 * same rule as a pinned case's, so the tool never fetches from anywhere else.
 */
export function suggestedCaseDetailsOf(field: (name: keyof SuggestedCaseDetails) => unknown): SuggestedCaseDetails | string {
  const text = (name: keyof SuggestedCaseDetails) => {
    const value = field(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const [name, citation, court, decided, link, whyItMatters, citationCheck, agent] = DETAIL_FIELDS.map(text);
  if (!isLine(agent, SUGGESTION_LIMITS.agent)) return `A suggestion needs the name of the agent that leaves it, on one line, up to ${SUGGESTION_LIMITS.agent} characters.`;
  if (!isLine(name, CASE_LIMITS.name)) return `A suggested case needs the case's name, on one line, up to ${CASE_LIMITS.name} characters.`;
  if (!isLine(citation, CASE_LIMITS.citation)) return `A suggested case needs its citation, on one line, such as 2026 TSPR 41.`;
  if (!isLine(court, CASE_LIMITS.court)) return `A suggested case needs the court that decided it, on one line.`;
  if (!isCalendarDate(decided)) return "A suggested case needs the date of the decision, written as 2026-03-12.";
  if (link === "") return "A suggested case needs a link to the opinion on CourtListener (courtlistener.com) or on the Judiciary's site (poderjudicial.pr).";
  if (!isLine(link, CASE_LIMITS.link) || siteOf(link) === undefined) {
    return "The link to the opinion must be an https address on courtlistener.com or poderjudicial.pr. The tool fetches from nowhere else.";
  }
  if (!isLine(whyItMatters, SUGGESTION_LIMITS.whyItMatters)) {
    return `A suggested case needs one line on why it matters to that provision, up to ${SUGGESTION_LIMITS.whyItMatters} characters.`;
  }
  if (!isLine(citationCheck, SUGGESTION_LIMITS.citationCheck)) {
    return `A suggested case needs what CourtListener's citation check returned for it, on one line, up to ${SUGGESTION_LIMITS.citationCheck} characters.`;
  }
  return { name, citation, court, decided, link, whyItMatters, citationCheck, agent };
}

/** Whether a suggested case is the one with this citation on this provision, however the citation is spaced, punctuated with periods or capitalised. */
function sameCase(identity: string, citation: string): (suggested: SuggestedCase) => boolean {
  const key = sameCaseKey(identity, citation);
  return (suggested) => sameCaseKey(suggested.identity, suggested.citation) === key;
}

/** What makes two suggested cases the same: the provision, and the citation however it is written (citationKey). */
function sameCaseKey(identity: string, citation: string): string {
  return `${identity}\n${citationKey(citation)}`;
}

/** The file as it is written: one field to a line, indented, so it reads without the tool and its changes show plainly in git. */
function laidOut(file: SuggestionsFile): string {
  return `${JSON.stringify(
    {
      about:
        "The agents' suggestions, left through agent access for the lawyer to consider. Each is an agent's claim, unchecked: never the lawyer's judgment, and never the text of the law.",
      cases: file.cases,
    },
    null,
    2,
  )}\n`;
}

/** The file's contents, or what is wrong with them. Only the fields named here are ever read. */
function parseSuggestionsFile(text: string): SuggestionsFile | string {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return "it is not JSON.";
  }
  if (!isObject(value)) return "it is not a JSON object.";
  const unknown = unknownFieldOf(value, ["about", "cases"]);
  if (unknown !== undefined) return `it has a field the tool does not know: "${unknown}".`;
  const cases: unknown = value.cases ?? [];
  if (!Array.isArray(cases)) return `"cases" is not a list.`;
  const file: SuggestionsFile = { cases: [] };
  // Each case already read, by sameCaseKey, with where it is, so a file is read in one pass however many cases it holds.
  const read = new Map<string, { at: number; suggested: SuggestedCase }>();
  for (const [i, suggested] of cases.entries()) {
    const checked = suggestedCaseOf(suggested);
    if (typeof checked === "string") return `case ${i + 1} in "cases" ${checked}`;
    const key = sameCaseKey(checked.identity, checked.citation);
    const first = read.get(key);
    if (first) {
      // The file is left as it is until the lawyer removes one, so a dismissal in it is never lost; the message says which to remove.
      const remove = (first.suggested.decision === undefined) === (checked.decision === undefined) ? "Remove one of them." : `Remove the one that has no "decision", so the lawyer's decision is kept.`;
      return `case ${i + 1} in "cases" is a second suggestion of ${checked.citation} on ${checked.addressAtTheTime}. Case ${first.at + 1} is the same case. ${remove}`;
    }
    read.set(key, { at: i, suggested: checked });
    file.cases.push(checked);
  }
  return file;
}

const SUGGESTED_CASE_FIELDS = ["identity", "addressAtTheTime", ...DETAIL_FIELDS, "leftAt", "keptCopy", "noCopyBecause", "decision"];

/** A suggested case as the file holds it, or what is wrong with it, said after "case 1 in "cases"". */
function suggestedCaseOf(value: unknown): SuggestedCase | string {
  const attached = attachedOf(value);
  if (!isObject(value) || !attached) return `does not have an "identity" and an "addressAtTheTime".`;
  const unknown = unknownFieldOf(value, SUGGESTED_CASE_FIELDS) ?? (isObject(value.keptCopy) ? unknownFieldOf(value.keptCopy, KEPT_COPY_FIELDS) : undefined);
  if (unknown !== undefined) return `has a field the tool does not know: "${unknown}".`;
  if (!DETAIL_FIELDS.every((name) => typeof value[name] === "string")) return `has a field that is not text.`;
  const details = suggestedCaseDetailsOf((name) => value[name]);
  if (typeof details === "string") return `cannot be read: ${details}`;
  if (!isTimestamp(value.leftAt)) return `does not have the moment it was left, "leftAt", written as 2026-11-28T14:05:00.000Z.`;
  const suggested: SuggestedCase = { ...attached, ...details, leftAt: value.leftAt };
  if (value.keptCopy !== undefined) {
    const keptCopy = keptCopyOf(value.keptCopy);
    if (!keptCopy) return `has a "keptCopy" that is not the address on the Judiciary's site or CourtListener it was fetched "from", the date "fetchedOn" and its "sha256".`;
    if (value.noCopyBecause !== undefined) return `has a "keptCopy" and says why there is none.`;
    suggested.keptCopy = keptCopy;
  }
  if (value.noCopyBecause !== undefined) {
    if (!isLine(value.noCopyBecause, LONGEST_NO_COPY_REASON)) return `has a "noCopyBecause" that is not one line, up to ${LONGEST_NO_COPY_REASON} characters.`;
    suggested.noCopyBecause = value.noCopyBecause;
  }
  if (value.decision !== undefined) {
    const decision = decisionOf(value.decision);
    if (!decision) return `has a "decision" the tool does not know: it is not "dismissed" or "accepted" with the date it was made, written as 2026-11-29.`;
    suggested.decision = decision;
  }
  return suggested;
}

/** A decision as the file holds it, or undefined when it is not one the tool knows. */
function decisionOf(value: unknown): Decision | undefined {
  if (!isObject(value) || unknownFieldOf(value, ["made", "on"]) !== undefined) return undefined;
  if ((value.made !== "dismissed" && value.made !== "accepted") || !isCalendarDate(value.on)) return undefined;
  return { made: value.made, on: value.on };
}
