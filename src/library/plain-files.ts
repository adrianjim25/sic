// The plain files the tool writes beside the Library, apart from its text:
// one file to each body of law, <library>/<folder>/<short name>.json, laid out to be read
// without the tool and kept in the Library's own history (ADR 0010). The additions
// keep theirs in this way (additions.ts); a second kind of file, such as the
// agents' suggestions (#4), keeps its own the same way, in a folder of its own.
//
// Like everything else the tool reads, such a file may have been written by
// anything on this computer (ADR 0004): its shape is checked before use, a
// file that cannot be read is reported and set aside, and it is never
// overwritten until it can be read again: rewriting it would drop what the
// tool did not understand.
//
// More than one copy of the tool may serve the same Library. Each change
// therefore holds the file's lock, <short name>.json.lock, from reading the
// file to writing it, so no copy writes over a change another has made. A
// kind whose files another copy may write while this one shows them, such as
// the suggestions agents leave through either copy, is read again with
// refresh() before it is shown.
//
// A change to one kind's file may make a change to another kind's while it
// holds its own lock (a suggestion accepted as an addition, #72 and #73). The
// suggestions file's lock is then always taken before the additions file's,
// and an additions change never takes the suggestions file's lock, so two
// such changes never wait on each other.

import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { link, mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { join } from "node:path";

import { ownerFrom, ownerState, thisProcess } from "../process-owner.ts";
import { isObject } from "./record.ts";

/**
 * The most a plain file of the tool may hold: 8 MiB. One body of law's
 * additions or suggestions are far smaller. Even every provision of the Rules
 * carrying a note of the longest kind, 5,000 characters, comes to some 4 MB
 * with accented letters taking two bytes, so this leaves room twice over. A
 * larger file is no file the tool wrote: it is reported as unreadable and not
 * read, since every page of the Reader and every agent request reads these
 * files again (#77), and an oversized one must not exhaust the memory of the
 * one process that serves every body of law.
 */
export const LARGEST_PLAIN_FILE = 8 * 1024 * 1024;

/** The outcome of a change asked for: made, or refused with the reason. */
export type Change = { kind: "made" } | { kind: "refused"; status: number; reason: string };

export function refused(status: number, reason: string): Change {
  return { kind: "refused", status, reason };
}

/** What is wrong with one body of law's file, for the lawyer to see. */
export interface FileProblems {
  shortName: string;
  /** Why the file could not be read at all, when it could not; nothing in it is then used. */
  unreadable?: string;
  /** Entries in a readable file that are not shown. */
  problems: string[];
}

/** One kind of plain file: where it is kept, what it is called, and how it is read and written. */
export interface PlainFileKind<T> {
  /** The folder of the Library that holds the files, such as "additions". */
  folder: string;
  /** What one of the files is called in a message to the lawyer, such as "additions file". */
  calledInMessages: string;
  /** What a body of law with no file holds. */
  empty(): T;
  /** The file's contents, or what is wrong with them. */
  parse(text: string): T | string;
  /** The file as it is written. */
  layOut(file: T): string;
  /** Entries in a readable file that are not shown, as problems. `shortName` names the body of law whose file it is. */
  problemsIn(file: T, shortName: string): string[];
}

/**
 * Every body of law's file of one kind, as last read or written. Each change
 * holds the file's lock, reads the file again first, refuses rather than
 * overwrites a file it cannot read, and writes the file whole before moving
 * it into place.
 */
export class PlainFiles<T> {
  private readonly dir: string;
  private readonly kind: PlainFileKind<T>;
  private readonly files = new Map<string, T>();
  private readonly problemsOf = new Map<string, FileProblems>();
  /** What each file said when it was last read or written: its text, that it was missing, or why it could not be read. */
  private readonly seen = new Map<string, string>();
  /** Writes, and reads again, one at a time within this copy of the tool; the file's lock keeps out the others. */
  private writing: Promise<unknown> = Promise.resolve();
  /** Rises at every change, so a page rendered before it can be rendered again. */
  version = 0;

  constructor(libraryDir: string, kind: PlainFileKind<T>) {
    this.dir = join(libraryDir, kind.folder);
    this.kind = kind;
  }

  /** Reads the file of each body of law named. A missing file is a body of law with an empty one. */
  async read(shortNames: string[]): Promise<void> {
    for (const shortName of shortNames) this.take(shortName, await this.readFile(shortName));
  }

  /**
   * Reads the file of each body of law named again, as another copy of the
   * tool or a hand edit may have changed it since. A file that says what it
   * said before is left as it was held; one that has changed is held as it is
   * now, and one that can no longer be read is reported and nothing from it is
   * shown. Either change raises the version.
   */
  refresh(shortNames: string[]): Promise<void> {
    return this.oneAtATime(async () => {
      for (const shortName of shortNames) {
        // Compared before it is parsed: a file that says what it said before is not parsed again.
        const text = await this.readText(shortName);
        if (this.seen.get(shortName) === text.seen) continue;
        this.take(shortName, this.parsed(text));
        this.version++;
      }
    });
  }

  /** What could not be used in each body of law's file. */
  problems(): FileProblems[] {
    return [...this.problemsOf.values()];
  }

  /** Every file that could be read, as last read or written. */
  readable(): T[] {
    return [...this.files.values()];
  }

  /** One body of law's file, as last read or written, if it could be read. */
  readableFor(shortName: string): T | undefined {
    return this.files.get(shortName);
  }

  /**
   * Makes one change to a body of law's file. The file is read again first,
   * so a change made to it by hand since is kept, and one that cannot be read
   * is refused rather than overwritten. `apply` either changes the file it is
   * given and returns nothing, refuses before it alters anything, or returns
   * that the change is made with nothing to write, and the file is left as it
   * is. It may wait on a change to another kind's file, with this file's lock
   * held throughout. So may `afterwards`, which runs once the change is
   * written, or found to need no writing, with the lock still held, and whose
   * outcome is the change's: what this file now records is on the disk before
   * it runs.
   */
  change(shortName: string, apply: (file: T) => Change | undefined | Promise<Change | undefined>, afterwards?: () => Promise<Change>): Promise<Change> {
    return this.oneAtATime(async (): Promise<Change> => {
      await mkdir(this.dir, { recursive: true });
      const release = await lock(this.pathOf(shortName));
      if (!release) {
        // A lock whose owner cannot be checked, such as one an older version left as a bare pid, is never taken over, so the lawyer is told how to clear it.
        return refused(
          503,
          `Another copy of the tool has been changing the ${this.kind.calledInMessages} for ${shortName} for too long. Try again. Nothing was changed. If no other copy of the tool is running, the lock was left by one that stopped: delete ${this.pathOf(shortName)}.lock and try again.`,
        );
      }
      try {
        const made = await this.changeLocked(shortName, apply);
        return made.kind === "made" && afterwards ? await afterwards() : made;
      } finally {
        await release();
      }
    });
  }

  /** Runs `run` once every write or read again this copy started before it has ended. */
  private oneAtATime<R>(run: () => Promise<R>): Promise<R> {
    const result = this.writing.then(run, run);
    this.writing = result.catch(() => undefined);
    return result;
  }

  /** The change itself, made while this copy holds the file's lock. */
  private async changeLocked(shortName: string, apply: (file: T) => Change | undefined | Promise<Change | undefined>): Promise<Change> {
    const read = await this.readFile(shortName);
    const file = read.file;
    if (typeof file === "string") {
      // What was held from it before is no longer what the file says, so it is no longer shown.
      this.take(shortName, read);
      this.version++;
      return refused(409, `The ${this.kind.calledInMessages} for ${shortName} could not be read: ${file} It is left as it is, and nothing was changed. Correct it, or restore it from git.`);
    }
    const outcome = await apply(file);
    if (outcome) {
      // A change refuses, or finds nothing to write, before it alters anything, so `file` is still the
      // file as it is. This copy shows it from now on: a change another copy made since appears once
      // the lawyer reads the page again, and the same refusal is not repeated against an old view.
      this.take(shortName, read);
      this.version++;
      return outcome;
    }
    const path = this.pathOf(shortName);
    // Written whole and then moved into place, so the file is never left half written.
    const temporary = `${path}.${process.pid}.writing`;
    const text = this.kind.layOut(file);
    const tooLarge = this.tooLarge(shortName, text);
    if (tooLarge) return tooLarge;
    await writeFile(temporary, text);
    await rename(temporary, path);
    // Held only once it is written, so a change that fails to be written is never shown.
    this.take(shortName, { file, seen: textSeen(text) });
    this.version++;
    return { kind: "made" };
  }

  /**
   * The refusal of a file over the limit, which would be refused when read
   * back (readText), so it is never written; undefined when it fits. A change
   * that writes another file before this one (a suggestion accepted as an
   * addition) asks first, with the file as it will be, so it never writes
   * the other and then finds this one cannot be written.
   */
  tooLarge(shortName: string, file: T | string): Change | undefined {
    const text = typeof file === "string" ? file : this.kind.layOut(file);
    if (Buffer.byteLength(text) <= LARGEST_PLAIN_FILE) return undefined;
    return refused(413, `The ${this.kind.calledInMessages} for ${shortName} would grow larger than ${LARGEST_PLAIN_FILE / 1024 / 1024} MB, the most a plain file of the tool may hold. Nothing was changed.`);
  }

  /** Holds a file as it was read: its contents, or, when it could not be read, why, with nothing from it held. */
  private take(shortName: string, { file, seen }: { file: T | string; seen: string }): void {
    this.seen.set(shortName, seen);
    if (typeof file === "string") {
      this.files.delete(shortName);
      this.problemsOf.set(shortName, { shortName, unreadable: file, problems: [] });
    } else {
      this.files.set(shortName, file);
      this.problemsOf.set(shortName, { shortName, problems: this.kind.problemsIn(file, shortName) });
    }
  }

  private pathOf(shortName: string): string {
    return join(this.dir, `${shortName}.json`);
  }

  /** The file's contents, or what is wrong with them, and what it said, to tell whether it has changed when it is read again. */
  private async readFile(shortName: string): Promise<{ file: T | string; seen: string }> {
    return this.parsed(await this.readText(shortName));
  }

  /**
   * What the file says: its text, that it is missing, or why it could not be
   * read; and that, as remembered. Only a plain file is read. It is opened
   * without waiting and what was opened is checked, so a special file put in
   * its place, such as a named pipe, is reported as unreadable at once and
   * never holds up the reads and changes queued behind it (#77), as the kept
   * copies already guard against (kept-copies.ts).
   */
  private async readText(shortName: string): Promise<FileText> {
    let file;
    try {
      file = await open(this.pathOf(shortName), constants.O_RDONLY | constants.O_NONBLOCK);
    } catch (error) {
      return isObject(error) && error.code === "ENOENT" ? { kind: "missing", seen: "missing" } : notRead(error);
    }
    try {
      // What was opened is checked, not the name, so the file cannot be swapped between the check and the read.
      const opened = await file.stat();
      if (!opened.isFile()) return notRead("it is not a plain file, so it was not read");
      if (opened.size > LARGEST_PLAIN_FILE) return notRead(TOO_LARGE);
      // Read in pieces, and no further than one byte past the limit, so a file that grows after the check cannot
      // pass it either, and a small file takes no more memory than it needs.
      const pieces: Buffer[] = [];
      let length = 0;
      while (length <= LARGEST_PLAIN_FILE) {
        const piece = Buffer.alloc(Math.min(READ_PIECE, LARGEST_PLAIN_FILE + 1 - length));
        const { bytesRead } = await file.read(piece, 0, piece.length, length);
        if (bytesRead === 0) break;
        pieces.push(piece.subarray(0, bytesRead));
        length += bytesRead;
      }
      if (length > LARGEST_PLAIN_FILE) return notRead(TOO_LARGE);
      const text = Buffer.concat(pieces, length).toString("utf8");
      return { kind: "text", text, seen: textSeen(text) };
    } catch (error) {
      return notRead(error);
    } finally {
      await file.close();
    }
  }

  /** A file's contents, or what is wrong with them. A missing file holds nothing. */
  private parsed(text: FileText): { file: T | string; seen: string } {
    switch (text.kind) {
      case "missing":
        return { file: this.kind.empty(), seen: text.seen };
      case "not read":
        return { file: text.reason, seen: text.seen };
      case "text":
        return { file: this.kind.parse(text.text), seen: text.seen };
    }
  }
}

/** What a file says, read from the disk and not yet parsed. */
type FileText = { seen: string } & ({ kind: "text"; text: string } | { kind: "missing" } | { kind: "not read"; reason: string });

/** How much of a plain file is read at a time. */
const READ_PIECE = 64 * 1024;

/** Why a file over the limit is not read. */
const TOO_LARGE = `it is larger than ${LARGEST_PLAIN_FILE / 1024 / 1024} MB, the most a plain file of the tool may hold, so it was not read`;

/** A file that could not be read, with why: an error's message, or the tool's own words. */
function notRead(why: unknown): FileText {
  const reason = `${why instanceof Error ? why.message : why}.`;
  return { kind: "not read", reason, seen: `not read: ${reason}` };
}

/** What a file that holds `text` said, as PlainFiles remembers it. */
function textSeen(text: string): string {
  return `text: ${text}`;
}

// How long a change waits for another copy of the tool to finish its own.
const LONGEST_WAIT_FOR_LOCK_MS = 10_000;

/**
 * Takes a file's lock: <file>.lock, created only if no other copy of the tool
 * holds it, naming this process (process-owner.ts). Returns what releases it,
 * or undefined when another copy held it for too long. The lock is written
 * whole beside it and then linked into place, which fails if one is there, so
 * it never exists without its owner even if this stops between the two. A
 * lock whose owner has provably ended is taken over; it is first moved aside
 * and checked, so a lock another copy has just taken is never removed. One
 * whose owner cannot be told, such as one from another pid namespace, is
 * waited on, never taken.
 */
async function lock(path: string): Promise<(() => Promise<void>) | undefined> {
  const lockPath = `${path}.lock`;
  const owner = JSON.stringify(await thisProcess());
  // Named afresh each time, as a copy in another pid namespace may have this pid, and made new, so a link is never followed.
  const written = `${lockPath}.${randomUUID()}.taking`;
  await writeFile(written, owner, { flag: "wx" });
  try {
    const deadline = Date.now() + LONGEST_WAIT_FOR_LOCK_MS;
    while (Date.now() < deadline) {
      try {
        await link(written, lockPath);
        return () => rm(lockPath, { force: true });
      } catch (error) {
        if (!isObject(error) || error.code !== "EEXIST") throw error;
      }
      const holder = await readFile(lockPath, "utf8").catch(() => "");
      const held = ownerFrom(parsedOrNothing(holder));
      if (held && (await ownerState(held)) === "ended") {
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
  } finally {
    await rm(written, { force: true });
  }
}

function parsedOrNothing(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
