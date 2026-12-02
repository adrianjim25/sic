// The lawyer's additions (GLOSSARY.md): also-read links (issue #21), notes
// (issue #23) and pinned cases (issue #24), and beside them the lawyer's records of comparing a provision with its PDF page,
// which are the lawyer's too but are not additions. Each body of law's are
// kept in one plain file, <library>/additions/<short name>.json, read and
// written through plain-files.ts, which holds the file's lock, reads it again
// before each change, and never overwrites it while it cannot be read. An
// also-read link is kept in the file of the body of law it starts from, and a
// pinned case in the file of the provision it is pinned to.
// A pinned case's kept copy of the opinion is a file beside them
// (kept-copies.ts). A pinned case may begin as an agent's suggested case the
// lawyer accepts (issue #72); it then records the agent's name and when the
// suggestion was left, and nothing else of the suggestion.
//
// Each addition attaches to provision identities, never to addresses
// (ADR 0003), and also records the address at the time it was made, so the
// file stays readable after a renumbering.
//
// Only the Reader's own forms write these files (server.ts). A file that
// cannot be read, or holds a field the tool does not know, is reported and
// set aside. Entries naming a provision the Library does not hold are
// reported, kept in the file, and not shown.

import { createHash } from "node:crypto";
import { join } from "node:path";

import { formatIdentity } from "./address.ts";
import { attachedOf, isLine, unknownFieldOf, type Attached } from "./attached.ts";
import type { Library } from "./build.ts";
import { caseDetailsOf, citationKey, type CaseDetails } from "./case-details.ts";
import { isFingerprint, KEPT_COPY_FIELDS, KeptCopies, keptCopyOf, type KeptCopy, type KeptCopyState } from "./kept-copies.ts";
import { PlainFiles, refused, type Change, type FileProblems } from "./plain-files.ts";
import { isObject } from "./record.ts";
import { SUGGESTION_LIMITS } from "./suggestions.ts";
import { isCalendarDate, isTimestamp } from "./watch.ts";

export const ADDITIONS_FOLDER = "additions";

/** The longest reason an also-read link may have: one line. */
export const LONGEST_REASON = 300;

/** The longest description of a dismissed item: a name or words of the agent's reading, up to 300 characters, and where it was shown. */
const LONGEST_DISMISSAL = 1_000;

/** The longest note the lawyer may write on one provision. */
export const LONGEST_NOTE = 5_000;

/** The notice every pinned case carries: nothing is vouched for about the opinion (issue #1, "Cases and opinion files"). */
export const NOT_VOUCHED_FOR = "The tool does not know whether this case is still good law, or whether the court has corrected the opinion since this copy was kept.";

/** A link the lawyer adds from one provision to another, with a one-line reason. It shows on the provision it starts from. */
export interface AlsoReadLink {
  from: Attached;
  to: Attached;
  reason: string;
  /** The agent's suggestion the lawyer accepted it from (issue #73), when it began as one. */
  suggestedBy?: AcceptedFrom;
}

/**
 * The suggested also-read link a link of the lawyer's was accepted from: the
 * agent and the moment it was left, which with the link's two provisions name
 * it in the suggestions file, and the day it was accepted. A suggestion whose
 * link names it so counts as accepted even before the suggestions file says
 * so: an acceptance that stopped after writing the link is still one.
 */
export interface AcceptedFrom {
  agent: string;
  leftAt: string;
  acceptedOn: string;
}

/** Whether a link was accepted from the suggestion left by this agent at this moment. */
export function acceptedFrom(link: AlsoReadLink | undefined, suggested: { agent: string; leftAt: string }): boolean {
  return link?.suggestedBy !== undefined && link.suggestedBy.agent === suggested.agent && link.suggestedBy.leftAt === suggested.leftAt;
}

/** The lawyer's plain note on a provision or rule group. There is at most one on each. */
export interface Note extends Attached {
  text: string;
}

/** The lawyer's record that they compared a provision's words with its PDF page, on the date given, and which words they were (status.ts). */
export interface PageComparison extends Attached {
  on: string;
  wordingFingerprint: string;
}

/**
 * An opinion the lawyer pins to a provision (GLOSSARY.md), with a kept copy of
 * its PDF, or with none and the reason. It is the lawyer's choice; nothing is
 * vouched for about the opinion.
 */
export type PinnedCase = Attached &
  CaseDetails & {
    pinnedOn: string;
    keptCopy: KeptCopy | null;
    /** Why no copy is kept, when none is. */
    noCopyBecause?: string;
    /** The suggestion the case began as, when the lawyer accepted an agent's suggested case (issue #72). A case pinned by hand has none. */
    suggestedBy?: SuggestedBy;
  };

/** Which agent left the suggestion a pinned case began as, by the name it gave, and when, written as 2026-11-28T14:05:00.000Z. */
export interface SuggestedBy {
  agent: string;
  leftAt: string;
}

/**
 * An item of the agent's reading the lawyer dismissed (issue #163), named by
 * its fingerprint, so the same item written again is not shown again. `what`
 * says which item it was, for the people who read the file.
 */
export interface Dismissal {
  fingerprint: string;
  what: string;
  on: string;
}

/** What one body of law's file holds. */
interface AdditionsFile {
  alsoRead: AlsoReadLink[];
  notes: Note[];
  pinnedCases: PinnedCase[];
  comparedWithPage: PageComparison[];
  dismissed: Dismissal[];
}

/** What is wrong with one body of law's additions file, for the lawyer to see. */
export type AdditionsProblems = FileProblems;

/**
 * Every body of law's additions, as last read or written. The Reader and
 * agent access read the same instance, so a change the lawyer makes is seen
 * by both at once.
 */
export class Additions {
  /** Every provision and rule group the Library holds, by identity, with the short name of its body of law. */
  private readonly held: Map<string, string>;
  private readonly files: PlainFiles<AdditionsFile>;
  /** The short name of every body of law the Library holds, each with a file. */
  private readonly shortNames: string[];
  /** The pinned cases' kept copies of their opinions. */
  readonly keptCopies: KeptCopies;

  private constructor(libraryDir: string, library: Library) {
    this.keptCopies = new KeptCopies(join(libraryDir, ADDITIONS_FOLDER));
    this.shortNames = library.bodiesOfLaw.map((body) => body.shortName);
    this.held = new Map(library.bodiesOfLaw.flatMap((body) => [...body.ruleGroups, ...body.provisions].map((n) => [formatIdentity(n.identity), body.shortName] as const)));
    this.files = new PlainFiles(libraryDir, {
      folder: ADDITIONS_FOLDER,
      calledInMessages: "additions file",
      empty: () => ({ alsoRead: [], notes: [], pinnedCases: [], comparedWithPage: [], dismissed: [] }),
      parse: parseAdditionsFile,
      layOut: laidOut,
      problemsIn: (file, shortName) => this.unheld(file, shortName),
    });
  }

  /** Reads the additions file of each body of law the Library holds. A missing file is a body of law with no additions. */
  static async read(libraryDir: string, library: Library): Promise<Additions> {
    const additions = new Additions(libraryDir, library);
    await additions.files.read(additions.shortNames);
    await additions.keptCopies.check(additions.keptFingerprints());
    return additions;
  }

  /**
   * Reads every file again, as another copy of the tool on the same Library
   * may have changed one since, or it may have been damaged or put right by
   * hand: before the Reader's page is served and before agent access answers
   * (issue #77), and before a suggestion is decided on while its file's lock
   * is held (issue #72). A file whose text is unchanged is not parsed again.
   */
  refresh(): Promise<void> {
    return this.files.refresh(this.shortNames);
  }

  /** Rises at every change, so a page rendered before it can be rendered again. */
  get version(): number {
    return this.files.version;
  }

  /** What could not be used in each body of law's file. */
  problems(): AdditionsProblems[] {
    return this.files.problems();
  }

  /** The also-read links that start from a provision, in the order they were added. */
  alsoReadFrom(identity: string): AlsoReadLink[] {
    return this.fileOf(identity)?.alsoRead.filter((link) => link.from.identity === identity) ?? [];
  }

  /** The lawyer's note on a provision, if they have written one. */
  noteOn(identity: string): Note | undefined {
    return this.fileOf(identity)?.notes.find((note) => note.identity === identity);
  }

  /** The cases pinned to a provision, in the order they were pinned. */
  pinnedTo(identity: string): PinnedCase[] {
    return this.fileOf(identity)?.pinnedCases.filter((pinned) => pinned.identity === identity) ?? [];
  }

  /**
   * Whether a case is pinned to this provision from the suggestion left by
   * `agent` at `leftAt`, with the kept copy named `sha256` (issue #72). Such a
   * suggestion counts as accepted even if its file was not marked: a run
   * stopped between pinning the case and marking the suggestion leaves it so.
   */
  holdsCaseFrom(identity: string, agent: string, leftAt: string, sha256: string): boolean {
    return this.pinnedTo(identity).some(pinnedFrom(identity, { agent, leftAt }, sha256));
  }

  /** The fingerprint of every kept copy a pinned case shown names. */
  keptFingerprints(): string[] {
    return this.shortNames.flatMap((shortName) =>
      (this.files.readableFor(shortName)?.pinnedCases ?? []).flatMap((pinned) => (pinned.keptCopy && this.held.get(pinned.identity) === shortName ? [pinned.keptCopy.sha256] : [])),
    );
  }

  /** Whether the lawyer dismissed the item of a body of law's agent's reading with this fingerprint. */
  isDismissed(shortName: string, fingerprint: string): boolean {
    return this.files.readableFor(shortName)?.dismissed.some((d) => d.fingerprint === fingerprint) ?? false;
  }

  /** Dismisses an item of the agent's reading. Dismissing it again changes nothing. */
  dismiss(shortName: string, dismissal: Dismissal): Promise<Change> {
    return this.files.change(shortName, (file) => {
      if (!file.dismissed.some((d) => d.fingerprint === dismissal.fingerprint)) file.dismissed.push(dismissal);
      return undefined;
    });
  }

  /** The lawyer's last record of comparing a provision with its page, if they have made one. */
  comparisonOf(identity: string): PageComparison | undefined {
    return this.fileOf(identity)?.comparedWithPage.find((c) => c.identity === identity);
  }

  /**
   * Adds an also-read link. One accepted from a suggestion carries
   * `suggestedBy`; when the link is already there, accepted from the same
   * suggestion by an acceptance that stopped before it was recorded, the
   * acceptance is made again with nothing written, and the link is left as
   * that acceptance wrote it.
   */
  addAlsoRead(shortName: string, link: AlsoReadLink): Promise<Change> {
    const reason = checkReason(link.reason);
    if (reason) return Promise.resolve(reason);
    if (link.from.identity === link.to.identity) return Promise.resolve(refused(400, "A provision cannot be linked to itself. Nothing was changed."));
    return this.files.change(shortName, (file) => {
      const there = file.alsoRead.find(sameLink(link.from.identity, link.to.identity));
      if (link.suggestedBy && acceptedFrom(there, link.suggestedBy)) return { kind: "made" };
      if (there) {
        return refused(409, `There is already an also-read link from ${link.from.addressAtTheTime} to ${link.to.addressAtTheTime}. Edit its reason instead. Nothing was changed.`);
      }
      file.alsoRead.push({ ...link, reason: link.reason.trim() });
      return undefined;
    });
  }

  editAlsoRead(shortName: string, from: string, to: string, reason: string): Promise<Change> {
    const wrong = checkReason(reason);
    if (wrong) return Promise.resolve(wrong);
    return this.files.change(shortName, (file) => {
      const link = file.alsoRead.find(sameLink(from, to));
      if (!link) return refused(404, "That also-read link is not in the additions file. Nothing was changed.");
      link.reason = reason.trim();
      return undefined;
    });
  }

  /**
   * Removes an also-read link. One accepted from a suggestion is removed only
   * while the suggestions file's lock is held (`suggestionsLocked`), so its
   * acceptance is recorded there before it goes.
   */
  removeAlsoRead(shortName: string, from: string, to: string, suggestionsLocked: boolean): Promise<Change> {
    return this.files.change(shortName, (file) => {
      const at = file.alsoRead.findIndex(sameLink(from, to));
      if (at < 0) return refused(404, "That also-read link is not in the additions file. Nothing was changed.");
      if (file.alsoRead[at].suggestedBy && !suggestionsLocked) {
        return refused(409, "That also-read link was accepted from an agent's suggestion since this page showed it. Read the page again and remove it from there. Nothing was changed.");
      }
      file.alsoRead.splice(at, 1);
      return undefined;
    });
  }

  /**
   * The day the lawyer accepted the suggestion left by this agent at this
   * moment as the also-read link from one provision to another, read from the
   * additions file under its lock; undefined when no link was accepted from it,
   * or the refusal when the file cannot be read.
   */
  async acceptedOn(shortName: string, from: string, to: string, suggested: { agent: string; leftAt: string }): Promise<string | undefined | Change> {
    let on: string | undefined;
    const read = await this.files.change(shortName, (file) => {
      const there = file.alsoRead.find(sameLink(from, to));
      if (acceptedFrom(there, suggested)) on = there?.suggestedBy?.acceptedOn;
      return { kind: "made" };
    });
    return read.kind === "refused" ? read : on;
  }

  addNote(shortName: string, note: Note): Promise<Change> {
    const text = noteText(note.text);
    if (typeof text !== "string") return Promise.resolve(text);
    return this.files.change(shortName, (file) => {
      if (file.notes.some((n) => n.identity === note.identity)) {
        return refused(409, `There is already a note on ${note.addressAtTheTime}. Edit it instead. Nothing was changed.`);
      }
      file.notes.push({ ...note, text });
      return undefined;
    });
  }

  /**
   * Replaces a note's text. `seen` is the fingerprint of the note as the page
   * that sent the change showed it: a page shown before the note was changed
   * elsewhere, in another tab or another copy of the tool, is refused, so it
   * never writes over the newer note.
   */
  editNote(shortName: string, identity: string, seen: string, typed: string): Promise<Change> {
    const text = noteText(typed);
    if (typeof text !== "string") return Promise.resolve(text);
    return this.files.change(shortName, (file) => {
      const note = file.notes.find((n) => n.identity === identity);
      if (!note) return refused(404, "That note is not in the additions file. Nothing was changed.");
      if (noteFingerprintOf(note.text) !== seen) return NOTE_CHANGED;
      note.text = text;
      return undefined;
    });
  }

  /** Removes a note, only if it is still the note the page showed (`seen`, as for editNote). */
  removeNote(shortName: string, identity: string, seen: string): Promise<Change> {
    return this.files.change(shortName, (file) => {
      const at = file.notes.findIndex((n) => n.identity === identity);
      if (at < 0) return refused(404, "That note is not in the additions file. Nothing was changed.");
      if (noteFingerprintOf(file.notes[at].text) !== seen) return NOTE_CHANGED;
      file.notes.splice(at, 1);
      return undefined;
    });
  }

  /**
   * Pins a case to a provision. A provision has each citation pinned at most
   * once. The case is checked as the file will be read back, so nothing is
   * written that would make the file unreadable.
   */
  addPinnedCase(shortName: string, pinned: PinnedCase): Promise<Change> {
    const problem = pinnedCaseOf(pinned);
    if (typeof problem === "string") return Promise.resolve(refused(500, `The pinned case could not be kept: it ${problem} Nothing was changed.`));
    return this.files.change(shortName, (file) => {
      if (file.pinnedCases.some(samePinnedCase(pinned.identity, pinned.citation))) {
        return refused(409, `${pinned.citation} is already pinned to ${pinned.addressAtTheTime}. Nothing was changed.`);
      }
      file.pinnedCases.push(pinned);
      return undefined;
    });
  }

  /**
   * Pins a case the lawyer accepts from an agent's suggested case (issue
   * #72). It is called while the suggestions file's lock is held, so the
   * suggestion cannot be decided meanwhile. A case already pinned from the
   * same suggestion, by an acceptance a stopped run did not finish, is left
   * as it is and counts as pinned, with nothing written: accepting again
   * completes the decision. Another case with the same citation, however it
   * is written, is refused; so is a kept copy that, checked again here with
   * both files' locks held, is no longer the one fetched.
   */
  pinAcceptedCase(shortName: string, pinned: PinnedCase & { suggestedBy: SuggestedBy }): Promise<Change> {
    const problem = pinnedCaseOf(pinned);
    if (typeof problem === "string") return Promise.resolve(refused(500, `The pinned case could not be kept: it ${problem} Nothing was accepted.`));
    return this.files.change(shortName, async (file) => {
      if (file.pinnedCases.some(pinnedFrom(pinned.identity, pinned.suggestedBy, pinned.keptCopy?.sha256))) return { kind: "made" };
      if (file.pinnedCases.some(samePinnedCase(pinned.identity, pinned.citation))) {
        return refused(409, `${pinned.citation} is already pinned to ${pinned.addressAtTheTime}. Nothing was accepted.`);
      }
      // The copy may have been changed or removed while this waited for the locks.
      if (pinned.keptCopy) {
        const kept = await this.keptCopies.read(pinned.keptCopy.sha256);
        await this.keptCopies.check([pinned.keptCopy.sha256]);
        if (kept.state !== "matches") return refused(409, notTheCopySeen(kept.state));
      }
      file.pinnedCases.push(pinned);
      return undefined;
    });
  }

  /** Records that the lawyer compared a provision with its page on the given day. A later record replaces an earlier one; git keeps the history. */
  recordComparison(shortName: string, comparison: PageComparison): Promise<Change> {
    return this.files.change(shortName, (file) => {
      file.comparedWithPage = [...file.comparedWithPage.filter((c) => c.identity !== comparison.identity), comparison];
      return undefined;
    });
  }

  /** An entry that names a provision the Library does not hold, as a problem. */
  /**
   * The file of the body of law a provision belongs to, the only one read for
   * it: an entry in another body's file is reported (unheld) and not shown,
   * since every change to it is made in its own body's file.
   */
  private fileOf(identity: string): AdditionsFile | undefined {
    const shortName = this.held.get(identity);
    return shortName === undefined ? undefined : this.files.readableFor(shortName);
  }

  private unheld(file: AdditionsFile, shortName: string): string[] {
    const problems: string[] = [];
    for (const link of file.alsoRead) {
      for (const end of [link.from, link.to]) {
        if (!this.held.has(end.identity)) {
          problems.push(`The also-read link from ${link.from.addressAtTheTime} to ${link.to.addressAtTheTime} names ${end.identity}, which is not in the Library.`);
        }
      }
    }
    const misplaced = (named: string, identity: string) => {
      const belongsTo = this.held.get(identity);
      if (belongsTo === undefined) return [`${named} names ${identity}, which is not in the Library.`];
      return belongsTo === shortName ? [] : [`${named} is in the additions file for ${shortName}, but names ${identity}, a provision of ${belongsTo}. It is not shown.`];
    };
    for (const link of file.alsoRead) {
      if (this.held.has(link.from.identity)) problems.push(...misplaced(`The also-read link from ${link.from.addressAtTheTime} to ${link.to.addressAtTheTime}`, link.from.identity));
    }
    for (const note of file.notes) problems.push(...misplaced(`The note on ${note.addressAtTheTime}`, note.identity));
    for (const pinned of file.pinnedCases) problems.push(...misplaced(`The pinned case ${pinned.citation}`, pinned.identity));
    for (const comparison of file.comparedWithPage) problems.push(...misplaced(`The comparison recorded on ${comparison.on}`, comparison.identity));
    return problems;
  }
}

/** Whether a link is the one from one provision to another. There is at most one each way. */
function sameLink(from: string, to: string): (link: AlsoReadLink) => boolean {
  return (link) => link.from.identity === from && link.to.identity === to;
}

/**
 * Whether a pinned case is the one with this citation on this provision,
 * however the citation is written (citationKey): the same rule that makes two
 * suggestions of a case one, so a case pinned as 2026 T.S.P.R. 41 is not
 * pinned again as 2026 TSPR 41, by hand or by accepting a suggestion.
 */
export function samePinnedCase(identity: string, citation: string): (pinned: PinnedCase) => boolean {
  const key = citationKey(citation);
  return (pinned) => pinned.identity === identity && citationKey(pinned.citation) === key;
}

/** Why a suggested case is not accepted when its kept copy is no longer the one fetched, which the lawyer saw. */
export function notTheCopySeen(state: Exclude<KeptCopyState, "matches">): string {
  const what = { changed: "no longer matches the fingerprint recorded when it was fetched", missing: "is missing from the additions folder", unreadable: "could not be read" }[state];
  return `The kept copy of the opinion ${what}, so it may not be the copy you saw. Restore it from git before you accept the suggestion. Nothing was accepted.`;
}

/** Whether a pinned case is the one pinned to this provision from the suggestion left by this agent at this moment, with this kept copy. */
function pinnedFrom(identity: string, { agent, leftAt }: SuggestedBy, sha256: string | undefined): (pinned: PinnedCase) => boolean {
  return (pinned) => pinned.identity === identity && pinned.suggestedBy?.agent === agent && pinned.suggestedBy.leftAt === leftAt && pinned.keptCopy?.sha256 === sha256;
}

/** A fingerprint of a note's text, which a form that edits or removes the note carries. */
export function noteFingerprintOf(text: string): string {
  return createHash("sha256").update(text).digest("hex");
}

const NOTE_CHANGED = refused(409, "The note has changed since this page showed it. Read it again before you change it. Nothing was changed.");

/**
 * A note as it is kept: line breaks written as one newline, with the blank
 * space around it trimmed. It may run to several lines and paragraphs, and
 * holds no other character that hides what is written.
 */
function noteText(typed: string): string | Change {
  const text = typed.replace(/\r\n?/g, "\n").trim();
  return isNoteText(text) ? text : refused(400, `A note needs some text, up to ${LONGEST_NOTE} characters. Nothing was changed.`);
}

function isNoteText(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= LONGEST_NOTE && !/[\p{Cf}\p{Zl}\p{Zp}]|(?![\n\t])\p{Cc}/u.test(value);
}

function checkReason(reason: string): Change | undefined {
  return isLine(reason.trim(), LONGEST_REASON) ? undefined : refused(400, `An also-read link needs a reason of one line, up to ${LONGEST_REASON} characters. Nothing was changed.`);
}

/** The file as it is written: one field to a line, indented, so it reads without the tool and its changes show plainly in git. */
function laidOut(file: AdditionsFile): string {
  return `${JSON.stringify(
    {
      about: "The lawyer's own additions, written from the Reader. They are the lawyer's judgment, never the text of the law.",
      alsoRead: file.alsoRead,
      notes: file.notes,
      pinnedCases: file.pinnedCases,
      comparedWithPage: file.comparedWithPage,
      // Written only once there is one, so a file from before dismissals reads as it did.
      ...(file.dismissed.length > 0 ? { dismissed: file.dismissed } : {}),
    },
    null,
    2,
  )}\n`;
}

/** The file's contents, or what is wrong with them. Only the fields named here are ever read. */
function parseAdditionsFile(text: string): AdditionsFile | string {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return "it is not JSON.";
  }
  if (!isObject(value)) return "it is not a JSON object.";
  const unknown = unknownFieldOf(value, ["about", "alsoRead", "notes", "pinnedCases", "comparedWithPage", "dismissed"]);
  if (unknown !== undefined) return `it has a field the tool does not know: "${unknown}".`;
  const links: unknown = value.alsoRead ?? [];
  const notes: unknown = value.notes ?? [];
  const comparisons: unknown = value.comparedWithPage ?? [];
  const pinnedCases: unknown = value.pinnedCases ?? [];
  const dismissed: unknown = value.dismissed ?? [];
  if (!Array.isArray(links)) return `"alsoRead" is not a list.`;
  if (!Array.isArray(notes)) return `"notes" is not a list.`;
  if (!Array.isArray(pinnedCases)) return `"pinnedCases" is not a list.`;
  if (!Array.isArray(comparisons)) return `"comparedWithPage" is not a list.`;
  if (!Array.isArray(dismissed)) return `"dismissed" is not a list.`;

  const file: AdditionsFile = { alsoRead: [], notes: [], pinnedCases: [], comparedWithPage: [], dismissed: [] };
  for (const [i, link] of links.entries()) {
    const from = isObject(link) ? attachedOf(link.from) : undefined;
    const to = isObject(link) ? attachedOf(link.to) : undefined;
    if (!isObject(link) || !from || !to || typeof link.reason !== "string" || !isLine(link.reason, LONGEST_REASON)) {
      return `link ${i + 1} in "alsoRead" does not have a "from" and a "to", each with an "identity" and an "addressAtTheTime", and a "reason" of one line.`;
    }
    const unknown = unknownFieldOf(link, ["from", "to", "reason", "suggestedBy"]) ?? unknownFieldOf(link.from, ["identity", "addressAtTheTime"]) ?? unknownFieldOf(link.to, ["identity", "addressAtTheTime"]);
    if (unknown !== undefined) return `link ${i + 1} in "alsoRead" has a field the tool does not know: "${unknown}".`;
    if (link.suggestedBy === undefined) {
      file.alsoRead.push({ from, to, reason: link.reason });
      continue;
    }
    const suggestedBy = acceptedFromOf(link.suggestedBy);
    if (!suggestedBy) {
      return `link ${i + 1} in "alsoRead" has a "suggestedBy" that is not the "agent" whose suggestion it was accepted from, the moment it was left, "leftAt", written as 2026-11-28T14:05:00.000Z, and the day it was accepted, "acceptedOn", written as 2026-11-29.`;
    }
    file.alsoRead.push({ from, to, reason: link.reason, suggestedBy });
  }
  for (const [i, note] of notes.entries()) {
    const attached = attachedOf(note);
    if (!isObject(note) || !attached || !isNoteText(note.text)) {
      return `note ${i + 1} in "notes" does not have an "identity", an "addressAtTheTime" and a "text" of up to ${LONGEST_NOTE} characters.`;
    }
    const unknown = unknownFieldOf(note, ["identity", "addressAtTheTime", "text"]);
    if (unknown !== undefined) return `note ${i + 1} in "notes" has a field the tool does not know: "${unknown}".`;
    if (file.notes.some((n) => n.identity === attached.identity)) return `note ${i + 1} in "notes" is a second note on ${attached.addressAtTheTime}; a provision has one note.`;
    file.notes.push({ ...attached, text: note.text });
  }
  for (const [i, pinned] of pinnedCases.entries()) {
    const read = pinnedCaseOf(pinned);
    if (typeof read === "string") return `case ${i + 1} in "pinnedCases" ${read}`;
    file.pinnedCases.push(read);
  }
  for (const [i, comparison] of comparisons.entries()) {
    const attached = attachedOf(comparison);
    if (!isObject(comparison) || !attached || !isCalendarDate(comparison.on) || !isFingerprint(comparison.wordingFingerprint)) {
      return `entry ${i + 1} in "comparedWithPage" does not have an "identity", an "addressAtTheTime", a date "on" written as 2026-11-28 and the "wordingFingerprint" of the words compared.`;
    }
    const unknown = unknownFieldOf(comparison, ["identity", "addressAtTheTime", "on", "wordingFingerprint"]);
    if (unknown !== undefined) return `entry ${i + 1} in "comparedWithPage" has a field the tool does not know: "${unknown}".`;
    file.comparedWithPage.push({ ...attached, on: comparison.on, wordingFingerprint: comparison.wordingFingerprint });
  }
  for (const [i, d] of dismissed.entries()) {
    if (!isObject(d) || !isFingerprint(d.fingerprint) || typeof d.what !== "string" || !isLine(d.what, LONGEST_DISMISSAL) || !isCalendarDate(d.on)) {
      return `entry ${i + 1} in "dismissed" does not have the "fingerprint" of the item dismissed, a "what" of one line and a date "on" written as 2026-11-28.`;
    }
    const unknown = unknownFieldOf(d, ["fingerprint", "what", "on"]);
    if (unknown !== undefined) return `entry ${i + 1} in "dismissed" has a field the tool does not know: "${unknown}".`;
    file.dismissed.push({ fingerprint: d.fingerprint, what: d.what, on: d.on });
  }
  return file;
}

/** The suggestion an accepted link names as the file holds it, or undefined when it is not in the shape the tool writes. */
function acceptedFromOf(value: unknown): AcceptedFrom | undefined {
  if (!isObject(value) || unknownFieldOf(value, ["agent", "leftAt", "acceptedOn"]) !== undefined) return undefined;
  if (typeof value.agent !== "string" || !isLine(value.agent, SUGGESTION_LIMITS.agent) || !isTimestamp(value.leftAt) || !isCalendarDate(value.acceptedOn)) return undefined;
  return { agent: value.agent, leftAt: value.leftAt, acceptedOn: value.acceptedOn };
}

const PINNED_CASE_FIELDS = ["identity", "addressAtTheTime", "name", "citation", "court", "decided", "courtListener", "judiciary", "holds", "pinnedOn", "keptCopy", "noCopyBecause", "suggestedBy"];

/** A pinned case as the file holds it, or what is wrong with it, said after "case 1 in "pinnedCases"". */
function pinnedCaseOf(value: unknown): PinnedCase | string {
  const attached = attachedOf(value);
  if (!isObject(value) || !attached) return `does not have an "identity" and an "addressAtTheTime".`;
  const unknown = unknownFieldOf(value, PINNED_CASE_FIELDS) ?? (isObject(value.keptCopy) ? unknownFieldOf(value.keptCopy, KEPT_COPY_FIELDS) : undefined);
  if (unknown !== undefined) return `has a field the tool does not know: "${unknown}".`;
  const linksAsWritten = (value.courtListener === undefined || typeof value.courtListener === "string") && (value.judiciary === undefined || typeof value.judiciary === "string");
  if (!linksAsWritten) return `has a link that is not text.`;
  const details = caseDetailsOf((name) => value[name]);
  if (typeof details === "string") return `cannot be read: ${details}`;
  if (!isCalendarDate(value.pinnedOn)) return `does not have the date it was pinned, "pinnedOn", written as 2026-11-28.`;
  // A case pinned before suggestions could be accepted has no "suggestedBy", and reads as it always did.
  const suggestedBy = value.suggestedBy === undefined ? undefined : suggestedByOf(value.suggestedBy);
  if (suggestedBy === null) {
    return `has a "suggestedBy" that is not the name of the agent that left the suggestion, "agent", and the moment it was left, "leftAt", written as 2026-11-28T14:05:00.000Z.`;
  }
  const origin = suggestedBy ? { suggestedBy } : {};
  const kept = value.keptCopy;
  if (kept === null) {
    if (value.noCopyBecause !== undefined && !isLine(value.noCopyBecause, 500)) return `has a "noCopyBecause" that is not one line.`;
    return { ...attached, ...details, pinnedOn: value.pinnedOn, keptCopy: null, ...(typeof value.noCopyBecause === "string" ? { noCopyBecause: value.noCopyBecause } : {}), ...origin };
  }
  const keptCopy = keptCopyOf(kept);
  if (!keptCopy) {
    return `has a "keptCopy" that is neither null nor the address on the Judiciary's site or CourtListener it was fetched "from", the date "fetchedOn" and its "sha256".`;
  }
  if (value.noCopyBecause !== undefined) return `has a "keptCopy" and says why there is none.`;
  return { ...attached, ...details, pinnedOn: value.pinnedOn, keptCopy, ...origin };
}

/** The suggestion a pinned case began as, as the file holds it, or null when it is not one the tool knows. */
function suggestedByOf(value: unknown): SuggestedBy | null {
  if (!isObject(value) || unknownFieldOf(value, ["agent", "leftAt"]) !== undefined) return null;
  if (!isLine(value.agent, SUGGESTION_LIMITS.agent) || !isTimestamp(value.leftAt)) return null;
  return { agent: value.agent, leftAt: value.leftAt };
}
