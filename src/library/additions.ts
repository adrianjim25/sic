// The lawyer's additions (GLOSSARY.md): also-read links (issue #21), notes
// (issue #23) and pinned cases (issue #24), and beside them the lawyer's records of comparing a provision with its PDF page,
// which are the lawyer's too but are not additions. Each body of law's are
// kept in one plain file, <library>/additions/<short name>.json,
// laid out to be read without the tool and committed, so git holds their
// history. An also-read link is kept in the file of the body of law it
// starts from, and a pinned case in the file of the provision it is pinned to.
// A pinned case's kept copy of the opinion is a file beside them
// (kept-copies.ts).
//
// Each addition attaches to provision identities, never to addresses
// (ADR 0003), and also records the address at the time it was made, so the
// file stays readable after a renumbering.
//
// Only the Reader's own forms write these files (server.ts). Like everything
// else the tool reads, the file may have been written by anything on this
// computer (ADR 0004): its shape is checked before use, a file that cannot be
// read, or holds a field the tool does not know, is reported and set aside,
// and it is never overwritten until it can be read again: rewriting it would
// drop what the tool did not understand.
//
// More than one copy of the tool may serve the same Library. Each change
// therefore holds the file's lock, <short name>.json.lock, from reading the
// file to writing it, so no copy writes over a change another has made. Entries naming a provision the Library does not hold are
// reported, kept in the file, and not shown.

import { createHash } from "node:crypto";
import { mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { join } from "node:path";

import { formatIdentity } from "./address.ts";
import type { Library } from "./build.ts";
import { isFingerprint, KeptCopies } from "./kept-copies.ts";
import { siteOf, type OpinionSite } from "./opinions.ts";
import { isObject } from "./record.ts";
import { isCalendarDate } from "./watch.ts";

export const ADDITIONS_FOLDER = "additions";

/** The longest reason an also-read link may have: one line. */
export const LONGEST_REASON = 300;

/** The longest note the lawyer may write on one provision. */
export const LONGEST_NOTE = 5_000;

/** The notice every pinned case carries: nothing is vouched for about the opinion (issue #1, "Cases and opinion files"). */
export const NOT_VOUCHED_FOR = "The tool does not know whether this case is still good law, or whether the court has corrected the opinion since this copy was kept.";

/** The longest each field of a pinned case may be, in characters. The Reader's form holds the same limits. */
export const CASE_LIMITS = { name: 300, citation: 100, court: 150, holds: 300, link: 2000 } as const;

/** A provision an addition attaches to: its identity, and its address when the addition was made. */
export interface Attached {
  identity: string;
  addressAtTheTime: string;
}

/** A link the lawyer adds from one provision to another, with a one-line reason. It shows on the provision it starts from. */
export interface AlsoReadLink {
  from: Attached;
  to: Attached;
  reason: string;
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

/** Where and when an opinion's PDF was fetched, and the fingerprint of what was kept. */
export interface KeptCopy {
  from: string;
  fetchedOn: string;
  sha256: string;
}

/** What the lawyer types to pin a case. */
export interface CaseDetails {
  name: string;
  citation: string;
  court: string;
  /** The date of the decision, written as 2026-03-12. */
  decided: string;
  courtListener?: string;
  judiciary?: string;
  /** The lawyer's one-line note on what the case holds. */
  holds: string;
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
  };

/** What one body of law's file holds. */
interface AdditionsFile {
  alsoRead: AlsoReadLink[];
  notes: Note[];
  pinnedCases: PinnedCase[];
  comparedWithPage: PageComparison[];
}

/** What is wrong with one body of law's file, for the lawyer to see. */
export interface AdditionsProblems {
  shortName: string;
  /** Why the file could not be read at all, when it could not; nothing in it is then used. */
  unreadable?: string;
  /** Entries in a readable file that are not shown. */
  problems: string[];
}

/** The outcome of a change the lawyer asked for: made, or refused with the reason. */
export type Change = { kind: "made" } | { kind: "refused"; status: number; reason: string };

/**
 * Every body of law's additions, as last read or written. The Reader and
 * agent access read the same instance, so a change the lawyer makes is seen
 * by both at once.
 */
export class Additions {
  private readonly libraryDir: string;
  private readonly held: Set<string>;
  private readonly files = new Map<string, AdditionsFile>();
  private readonly problemsOf = new Map<string, AdditionsProblems>();
  /** Writes one at a time within this copy of the tool; the file's lock keeps out the others. */
  private writing: Promise<unknown> = Promise.resolve();
  /** Rises at every change, so a page rendered before it can be rendered again. */
  version = 0;
  /** The pinned cases' kept copies of their opinions. */
  readonly keptCopies: KeptCopies;

  private constructor(libraryDir: string, library: Library) {
    this.libraryDir = libraryDir;
    this.keptCopies = new KeptCopies(join(libraryDir, ADDITIONS_FOLDER));
    this.held = new Set(library.bodiesOfLaw.flatMap((body) => [...body.ruleGroups, ...body.provisions].map((n) => formatIdentity(n.identity))));
  }

  /** Reads the additions file of each body of law the Library holds. A missing file is a body of law with no additions. */
  static async read(libraryDir: string, library: Library): Promise<Additions> {
    const additions = new Additions(libraryDir, library);
    for (const body of library.bodiesOfLaw) {
      const read = await additions.readFile(body.shortName);
      if (typeof read === "string") {
        additions.problemsOf.set(body.shortName, { shortName: body.shortName, unreadable: read, problems: [] });
      } else {
        additions.files.set(body.shortName, read);
        additions.problemsOf.set(body.shortName, { shortName: body.shortName, problems: additions.unheld(read) });
      }
    }
    await additions.keptCopies.check(additions.keptFingerprints());
    return additions;
  }

  /** What could not be used in each body of law's file. */
  problems(): AdditionsProblems[] {
    return [...this.problemsOf.values()];
  }

  /** The also-read links that start from a provision, in the order they were added. */
  alsoReadFrom(identity: string): AlsoReadLink[] {
    return [...this.files.values()].flatMap((file) => file.alsoRead.filter((link) => link.from.identity === identity && this.held.has(identity)));
  }

  /** The lawyer's note on a provision, if they have written one. */
  noteOn(identity: string): Note | undefined {
    if (!this.held.has(identity)) return undefined;
    for (const file of this.files.values()) {
      const found = file.notes.find((note) => note.identity === identity);
      if (found) return found;
    }
    return undefined;
  }

  /** The cases pinned to a provision, in the order they were pinned. */
  pinnedTo(identity: string): PinnedCase[] {
    if (!this.held.has(identity)) return [];
    return [...this.files.values()].flatMap((file) => file.pinnedCases.filter((pinned) => pinned.identity === identity));
  }

  /** The fingerprint of every kept copy a pinned case shown names. */
  keptFingerprints(): string[] {
    return [...this.files.values()].flatMap((file) => file.pinnedCases.flatMap((pinned) => (pinned.keptCopy && this.held.has(pinned.identity) ? [pinned.keptCopy.sha256] : [])));
  }

  /** The lawyer's last record of comparing a provision with its page, if they have made one. */
  comparisonOf(identity: string): PageComparison | undefined {
    if (!this.held.has(identity)) return undefined;
    for (const file of this.files.values()) {
      const found = file.comparedWithPage.find((c) => c.identity === identity);
      if (found) return found;
    }
    return undefined;
  }

  addAlsoRead(shortName: string, link: AlsoReadLink): Promise<Change> {
    const reason = checkReason(link.reason);
    if (reason) return Promise.resolve(reason);
    if (link.from.identity === link.to.identity) return Promise.resolve(refused(400, "A provision cannot be linked to itself. Nothing was changed."));
    return this.change(shortName, (file) => {
      if (file.alsoRead.some(sameLink(link.from.identity, link.to.identity))) {
        return refused(409, `There is already an also-read link from ${link.from.addressAtTheTime} to ${link.to.addressAtTheTime}. Edit its reason instead. Nothing was changed.`);
      }
      file.alsoRead.push({ ...link, reason: link.reason.trim() });
      return undefined;
    });
  }

  editAlsoRead(shortName: string, from: string, to: string, reason: string): Promise<Change> {
    const wrong = checkReason(reason);
    if (wrong) return Promise.resolve(wrong);
    return this.change(shortName, (file) => {
      const link = file.alsoRead.find(sameLink(from, to));
      if (!link) return refused(404, "That also-read link is not in the additions file. Nothing was changed.");
      link.reason = reason.trim();
      return undefined;
    });
  }

  removeAlsoRead(shortName: string, from: string, to: string): Promise<Change> {
    return this.change(shortName, (file) => {
      const at = file.alsoRead.findIndex(sameLink(from, to));
      if (at < 0) return refused(404, "That also-read link is not in the additions file. Nothing was changed.");
      file.alsoRead.splice(at, 1);
      return undefined;
    });
  }

  addNote(shortName: string, note: Note): Promise<Change> {
    const text = noteText(note.text);
    if (typeof text !== "string") return Promise.resolve(text);
    return this.change(shortName, (file) => {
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
    return this.change(shortName, (file) => {
      const note = file.notes.find((n) => n.identity === identity);
      if (!note) return refused(404, "That note is not in the additions file. Nothing was changed.");
      if (noteFingerprintOf(note.text) !== seen) return NOTE_CHANGED;
      note.text = text;
      return undefined;
    });
  }

  /** Removes a note, only if it is still the note the page showed (`seen`, as for editNote). */
  removeNote(shortName: string, identity: string, seen: string): Promise<Change> {
    return this.change(shortName, (file) => {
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
    return this.change(shortName, (file) => {
      if (file.pinnedCases.some(samePinnedCase(pinned.identity, pinned.citation))) {
        return refused(409, `${pinned.citation} is already pinned to ${pinned.addressAtTheTime}. Nothing was changed.`);
      }
      file.pinnedCases.push(pinned);
      return undefined;
    });
  }

  /** Records that the lawyer compared a provision with its page on the given day. A later record replaces an earlier one; git keeps the history. */
  recordComparison(shortName: string, comparison: PageComparison): Promise<Change> {
    return this.change(shortName, (file) => {
      file.comparedWithPage = [...file.comparedWithPage.filter((c) => c.identity !== comparison.identity), comparison];
      return undefined;
    });
  }

  /**
   * Makes one change to a body of law's file. The file is read again first,
   * so a change made to it by hand since is kept, and one that cannot be read
   * is refused rather than overwritten.
   */
  private change(shortName: string, apply: (file: AdditionsFile) => Change | undefined): Promise<Change> {
    const run = async (): Promise<Change> => {
      await mkdir(join(this.libraryDir, ADDITIONS_FOLDER), { recursive: true });
      const release = await lock(this.pathOf(shortName));
      if (!release) {
        return refused(503, `Another copy of the tool has been changing the additions file for ${shortName} for too long. Try again. Nothing was changed.`);
      }
      try {
        return await this.changeLocked(shortName, apply);
      } finally {
        await release();
      }
    };
    const result = this.writing.then(run, run);
    this.writing = result.catch(() => undefined);
    return result;
  }

  /** The change itself, made while this copy holds the file's lock. */
  private async changeLocked(shortName: string, apply: (file: AdditionsFile) => Change | undefined): Promise<Change> {
    const read = await this.readFile(shortName);
    if (typeof read === "string") {
      // What was held from it before is no longer what the file says, so it is no longer shown.
      this.files.delete(shortName);
      this.problemsOf.set(shortName, { shortName, unreadable: read, problems: [] });
      this.version++;
      return refused(409, `The additions file for ${shortName} could not be read: ${read} It is left as it is, and nothing was changed. Correct it, or restore it from git.`);
    }
    const refusal = apply(read);
    if (refusal) {
      // A change refuses before it alters anything, so `read` is still the file as it is. This copy
      // shows it from now on: a change another copy made since appears once the lawyer reads the
      // page again, and the same refusal is not repeated against an old view.
      this.files.set(shortName, read);
      this.problemsOf.set(shortName, { shortName, problems: this.unheld(read) });
      this.version++;
      return refusal;
    }
    const path = this.pathOf(shortName);
    // Written whole and then moved into place, so the file is never left half written.
    const temporary = `${path}.${process.pid}.writing`;
    await writeFile(temporary, laidOut(read));
    await rename(temporary, path);
    this.files.set(shortName, read);
    this.problemsOf.set(shortName, { shortName, problems: this.unheld(read) });
    this.version++;
    return { kind: "made" };
  }

  private pathOf(shortName: string): string {
    return join(this.libraryDir, ADDITIONS_FOLDER, `${shortName}.json`);
  }

  /** The file's contents, or what is wrong with them. A missing file holds nothing. */
  private async readFile(shortName: string): Promise<AdditionsFile | string> {
    let text: string;
    try {
      text = await readFile(this.pathOf(shortName), "utf8");
    } catch (error) {
      if (isObject(error) && error.code === "ENOENT") return { alsoRead: [], notes: [], pinnedCases: [], comparedWithPage: [] };
      return `${error instanceof Error ? error.message : error}.`;
    }
    return parseAdditionsFile(text);
  }

  /** An entry that names a provision the Library does not hold, as a problem. */
  private unheld(file: AdditionsFile): string[] {
    const problems: string[] = [];
    for (const link of file.alsoRead) {
      for (const end of [link.from, link.to]) {
        if (!this.held.has(end.identity)) {
          problems.push(`The also-read link from ${link.from.addressAtTheTime} to ${link.to.addressAtTheTime} names ${end.identity}, which is not in the Library.`);
        }
      }
    }
    for (const note of file.notes) {
      if (!this.held.has(note.identity)) problems.push(`The note on ${note.addressAtTheTime} names ${note.identity}, which is not in the Library.`);
    }
    for (const pinned of file.pinnedCases) {
      if (!this.held.has(pinned.identity)) problems.push(`The pinned case ${pinned.citation} names ${pinned.identity}, which is not in the Library.`);
    }
    for (const comparison of file.comparedWithPage) {
      if (!this.held.has(comparison.identity)) problems.push(`The comparison recorded on ${comparison.on} names ${comparison.identity}, which is not in the Library.`);
    }
    return problems;
  }
}

// How long a change waits for another copy of the tool to finish its own.
const LONGEST_WAIT_FOR_LOCK_MS = 10_000;

/**
 * Takes a file's lock: <file>.lock, created only if no other copy of the tool
 * holds it, naming this process. Returns what releases it, or undefined when
 * another copy held it for too long. A lock left by a process that has ended
 * is taken over; it is first moved aside and checked, so a lock another copy
 * has just taken is never removed.
 */
async function lock(path: string): Promise<(() => Promise<void>) | undefined> {
  const lockPath = `${path}.lock`;
  const deadline = Date.now() + LONGEST_WAIT_FOR_LOCK_MS;
  while (Date.now() < deadline) {
    try {
      const handle = await open(lockPath, "wx");
      await handle.writeFile(String(process.pid));
      await handle.close();
      return () => rm(lockPath, { force: true });
    } catch (error) {
      if (!isObject(error) || error.code !== "EEXIST") throw error;
    }
    const holder = await readFile(lockPath, "utf8").catch(() => "");
    if (/^\d+$/.test(holder) && !isRunning(Number(holder))) {
      const aside = `${lockPath}.${process.pid}.ended`;
      try {
        await rename(lockPath, aside);
        // Another copy may have taken the lock between reading it and moving it: if so, it goes back.
        if ((await readFile(aside, "utf8")) === holder) await rm(aside, { force: true });
        else await rename(aside, lockPath);
      } catch {
        // Another copy moved it first; try again.
      }
      continue;
    }
    await wait(5 + Math.floor(Math.random() * 20));
  }
  return undefined;
}

/** Whether a process on this computer is still running. */
function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return isObject(error) && error.code === "EPERM";
  }
}

/** Whether a link is the one from one provision to another. There is at most one each way. */
function sameLink(from: string, to: string): (link: AlsoReadLink) => boolean {
  return (link) => link.from.identity === from && link.to.identity === to;
}

/** Whether a pinned case is the one with this citation on this provision. */
export function samePinnedCase(identity: string, citation: string): (pinned: PinnedCase) => boolean {
  return (pinned) => pinned.identity === identity && pinned.citation.trim().toLowerCase() === citation.trim().toLowerCase();
}

/**
 * The case the lawyer typed, or a pinned case as its file holds it, checked;
 * or what is wrong with it, for the caller to say. `field` gives each field
 * as it was sent or written. A link is kept only if it is on its own site,
 * so the tool never fetches from anywhere else.
 */
export function caseDetailsOf(field: (name: keyof CaseDetails) => unknown): CaseDetails | string {
  const text = (name: keyof CaseDetails) => {
    const value = field(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const [name, citation, court, decided, holds, courtListener, judiciary] = (["name", "citation", "court", "decided", "holds", "courtListener", "judiciary"] as const).map(text);
  if (!isLine(name, CASE_LIMITS.name)) return "A pinned case needs the case's name, on one line.";
  if (!isLine(citation, CASE_LIMITS.citation)) return "A pinned case needs its citation, on one line, such as 2026 TSPR 41.";
  if (!isLine(court, CASE_LIMITS.court)) return "A pinned case needs the court that decided it, on one line.";
  if (!isCalendarDate(decided)) return "A pinned case needs the date of the decision, written as 2026-03-12.";
  if (!isLine(holds, CASE_LIMITS.holds)) return `A pinned case needs a note of one line, up to ${CASE_LIMITS.holds} characters, on what it holds.`;
  if (courtListener === "" && judiciary === "") return "A pinned case needs a link to its CourtListener page or to the Judiciary's copy.";
  if (courtListener !== "" && !isLinkTo(courtListener, "courtListener")) {
    return "The CourtListener link must be an https address on courtlistener.com. The tool fetches from nowhere else, so nothing was fetched.";
  }
  if (judiciary !== "" && !isLinkTo(judiciary, "judiciary")) {
    return "The Judiciary's link must be an https address on poderjudicial.pr. The tool fetches from nowhere else, so nothing was fetched.";
  }
  return {
    name,
    citation,
    court,
    decided,
    ...(courtListener !== "" ? { courtListener } : {}),
    ...(judiciary !== "" ? { judiciary } : {}),
    holds,
  };
}

function isLinkTo(value: unknown, site: OpinionSite): value is string {
  return isLine(value, CASE_LIMITS.link) && siteOf(value) === site;
}

function refused(status: number, reason: string): Change {
  return { kind: "refused", status, reason };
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
  const unknown = unknownFieldOf(value, ["about", "alsoRead", "notes", "pinnedCases", "comparedWithPage"]);
  if (unknown !== undefined) return `it has a field the tool does not know: "${unknown}".`;
  const links: unknown = value.alsoRead ?? [];
  const notes: unknown = value.notes ?? [];
  const comparisons: unknown = value.comparedWithPage ?? [];
  const pinnedCases: unknown = value.pinnedCases ?? [];
  if (!Array.isArray(links)) return `"alsoRead" is not a list.`;
  if (!Array.isArray(notes)) return `"notes" is not a list.`;
  if (!Array.isArray(pinnedCases)) return `"pinnedCases" is not a list.`;
  if (!Array.isArray(comparisons)) return `"comparedWithPage" is not a list.`;

  const file: AdditionsFile = { alsoRead: [], notes: [], pinnedCases: [], comparedWithPage: [] };
  for (const [i, link] of links.entries()) {
    const from = isObject(link) ? attachedOf(link.from) : undefined;
    const to = isObject(link) ? attachedOf(link.to) : undefined;
    if (!isObject(link) || !from || !to || typeof link.reason !== "string" || !isLine(link.reason, LONGEST_REASON)) {
      return `link ${i + 1} in "alsoRead" does not have a "from" and a "to", each with an "identity" and an "addressAtTheTime", and a "reason" of one line.`;
    }
    const unknown = unknownFieldOf(link, ["from", "to", "reason"]) ?? unknownFieldOf(link.from, ["identity", "addressAtTheTime"]) ?? unknownFieldOf(link.to, ["identity", "addressAtTheTime"]);
    if (unknown !== undefined) return `link ${i + 1} in "alsoRead" has a field the tool does not know: "${unknown}".`;
    file.alsoRead.push({ from, to, reason: link.reason });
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
  return file;
}

const PINNED_CASE_FIELDS = ["identity", "addressAtTheTime", "name", "citation", "court", "decided", "courtListener", "judiciary", "holds", "pinnedOn", "keptCopy", "noCopyBecause"];

/** A pinned case as the file holds it, or what is wrong with it, said after "case 1 in "pinnedCases"". */
function pinnedCaseOf(value: unknown): PinnedCase | string {
  const attached = attachedOf(value);
  if (!isObject(value) || !attached) return `does not have an "identity" and an "addressAtTheTime".`;
  const unknown = unknownFieldOf(value, PINNED_CASE_FIELDS) ?? (isObject(value.keptCopy) ? unknownFieldOf(value.keptCopy, ["from", "fetchedOn", "sha256"]) : undefined);
  if (unknown !== undefined) return `has a field the tool does not know: "${unknown}".`;
  const linksAsWritten = (value.courtListener === undefined || typeof value.courtListener === "string") && (value.judiciary === undefined || typeof value.judiciary === "string");
  if (!linksAsWritten) return `has a link that is not text.`;
  const details = caseDetailsOf((name) => value[name]);
  if (typeof details === "string") return `cannot be read: ${details}`;
  if (!isCalendarDate(value.pinnedOn)) return `does not have the date it was pinned, "pinnedOn", written as 2026-11-28.`;
  const kept = value.keptCopy;
  if (kept === null) {
    if (value.noCopyBecause !== undefined && !isLine(value.noCopyBecause, 500)) return `has a "noCopyBecause" that is not one line.`;
    return { ...attached, ...details, pinnedOn: value.pinnedOn, keptCopy: null, ...(typeof value.noCopyBecause === "string" ? { noCopyBecause: value.noCopyBecause } : {}) };
  }
  if (!isObject(kept) || !isLine(kept.from, CASE_LIMITS.link) || siteOf(kept.from) === undefined || !isCalendarDate(kept.fetchedOn) || !isFingerprint(kept.sha256)) {
    return `has a "keptCopy" that is neither null nor the address on the Judiciary's site or CourtListener it was fetched "from", the date "fetchedOn" and its "sha256".`;
  }
  if (value.noCopyBecause !== undefined) return `has a "keptCopy" and says why there is none.`;
  return { ...attached, ...details, pinnedOn: value.pinnedOn, keptCopy: { from: kept.from, fetchedOn: kept.fetchedOn, sha256: kept.sha256 } };
}

/** The first field of an object that is not one of those named, if there is one. */
function unknownFieldOf(value: unknown, known: string[]): string | undefined {
  return isObject(value) ? Object.keys(value).find((key) => !known.includes(key)) : undefined;
}

function attachedOf(value: unknown): Attached | undefined {
  if (!isObject(value) || !isLine(value.identity, 120) || !isLine(value.addressAtTheTime, 60)) return undefined;
  return { identity: value.identity, addressAtTheTime: value.addressAtTheTime };
}

/** One line of text: not empty, not too long, and with no line breaks or characters that hide what is written. */
function isLine(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= max && !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value);
}
