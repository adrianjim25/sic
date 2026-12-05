// The kept copies of opinions (issue #24): each pinned case's PDF, and each
// opened suggested case's (issue #71), as it was fetched, the copy the lawyer
// saw. A copy is named by its fingerprint, so a pinned case and a suggestion
// of the same opinion share one file. They are files beside the additions,
// <library>/additions/opinions/<fingerprint>.pdf, kept in the Library's history
// with them, and are not part of the rebuild (issue #1, "Shape").
//
// The fingerprint is recorded when the copy is fetched. Like everything the
// tool reads, a kept copy may have been changed by anything on this computer
// (ADR 0004), so the tool checks it again before showing it, and the Reader
// says so when it no longer matches. A copy that matches is the one the
// additions file or the suggestions file names. Both files are under the
// same accepted limit as every addition (issue #1): a program that rewrote
// one of them and the copy would pass this check, and only git history would
// show it. Nothing here vouches for
// the opinion itself.
//
// One copy that cannot be read is reported and set aside; it never stops the
// tool, the Reader or agent access. Only a plain file is read, never one
// larger than any opinion the tool keeps, and it is opened so that a special
// file, such as a named pipe, cannot make the read wait.

import { randomUUID } from "node:crypto";
import { constants } from "node:fs";
import { mkdir, open, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { isLine } from "./attached.ts";
import { CASE_LIMITS } from "./case-details.ts";
import { LARGEST_OPINION, siteOf } from "./opinions.ts";
import { isObject } from "./record.ts";
import { sha256Of } from "./signed-base-text.ts";
import { isCalendarDate } from "./watch.ts";

/** The folder of kept copies, inside the additions folder. */
export const KEPT_COPIES_FOLDER = "opinions";

/** Whether a kept copy is still the one fetched. */
export type KeptCopyState = "matches" | "changed" | "missing" | "unreadable";

interface FileTimes {
  isFile(): boolean;
  size: number;
  mtimeMs: number;
  ctimeMs: number;
}

/** A fingerprint as the kept copies are named by: 64 lowercase hexadecimal digits. */
export function isFingerprint(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

/** Where and when an opinion's PDF was fetched, and the fingerprint of what was kept. A pinned case and an opened suggestion each record one. */
export interface KeptCopy {
  from: string;
  fetchedOn: string;
  sha256: string;
}

/** The fields a kept copy is written with, in a file the tool reads. */
export const KEPT_COPY_FIELDS = ["from", "fetchedOn", "sha256"];

/**
 * A kept copy as a file holds it, or undefined when it is not one: the
 * address on the Judiciary's site or CourtListener it was fetched from, the
 * date, and the fingerprint. The address is checked again here, since
 * anything on this computer can write the file (ADR 0004).
 */
export function keptCopyOf(value: unknown): KeptCopy | undefined {
  if (!isObject(value) || !isLine(value.from, CASE_LIMITS.link) || siteOf(value.from) === undefined || !isCalendarDate(value.fetchedOn) || !isFingerprint(value.sha256)) {
    return undefined;
  }
  return { from: value.from, fetchedOn: value.fetchedOn, sha256: value.sha256 };
}

/**
 * A fetched PDF written beside the kept copies but not yet kept: kept once
 * what names it has been recorded, or discarded. Discarding removes only
 * the staged file, never a copy already kept under the same fingerprint,
 * which a pinned case or another suggestion may name.
 */
export interface StagedCopy {
  sha256: string;
  keep(): Promise<void>;
  discard(): Promise<void>;
}

export class KeptCopies {
  private readonly folder: string;
  /**
   * What each copy was last found to be, with the size and times of the file
   * it was found in, so an unchanged file is not read again. The time of the
   * file's last change is kept as well as its modified time: a program can set
   * the modified time back, but not that one.
   */
  private readonly checked = new Map<string, { size: number; modified: number; changed: number; state: KeptCopyState }>();
  /** Rises whenever a copy is found to be in another state, so a page rendered before can be rendered again. */
  version = 0;

  constructor(additionsDir: string) {
    this.folder = join(additionsDir, KEPT_COPIES_FOLDER);
  }

  /** Keeps a fetched PDF, named by its fingerprint, and returns that fingerprint. */
  async keep(bytes: Buffer): Promise<string> {
    const staged = await this.stage(bytes);
    await staged.keep();
    return staged.sha256;
  }

  /**
   * Writes a fetched PDF whole beside the kept copies, under a name of its
   * own, to be kept once what names it is recorded (issue #71). Each write has
   * its own staged file: two fetches of the same opinion at once write the
   * same bytes, and neither may move the other's away.
   */
  async stage(bytes: Buffer): Promise<StagedCopy> {
    const sha256 = sha256Of(bytes);
    await mkdir(this.folder, { recursive: true });
    const path = this.pathOf(sha256);
    const staged = `${path}.${randomUUID()}.writing`;
    await writeFile(staged, bytes);
    return {
      sha256,
      // Moved into place whole, so a copy is never left half written.
      keep: async () => {
        await rename(staged, path);
        this.checked.delete(sha256);
        await this.check([sha256]);
      },
      discard: () => rm(staged, { force: true }),
    };
  }

  /** The copy's bytes, only if they still have the fingerprint they were kept under. */
  async read(sha256: string): Promise<{ state: "matches"; bytes: Buffer } | { state: "changed" | "missing" | "unreadable" }> {
    let file;
    try {
      // Opened without waiting: a named pipe would otherwise hold the open until something wrote to it.
      file = await open(this.pathOf(sha256), constants.O_RDONLY | constants.O_NONBLOCK);
    } catch (error) {
      return { state: isObject(error) && error.code === "ENOENT" ? "missing" : "unreadable" };
    }
    try {
      // What was opened is checked, not the name, so the file cannot be swapped between the check and the read.
      const opened = await file.stat();
      if (!opened.isFile()) return { state: "unreadable" };
      // No opinion larger than this was ever kept, so a larger file is not the one fetched, and is not read.
      if (opened.size > LARGEST_OPINION) return { state: "changed" };
      const bytes = Buffer.alloc(opened.size);
      let length = 0;
      while (length < bytes.length) {
        const { bytesRead } = await file.read(bytes, length, bytes.length - length, length);
        if (bytesRead === 0) break;
        length += bytesRead;
      }
      const read = bytes.subarray(0, length);
      return sha256Of(read) === sha256 ? { state: "matches", bytes: read } : { state: "changed" };
    } catch {
      return { state: "unreadable" };
    } finally {
      await file.close();
    }
  }

  /** What each copy was last found to be. A copy never checked is taken as missing until it is. */
  stateOf(sha256: string): KeptCopyState {
    return this.checked.get(sha256)?.state ?? "missing";
  }

  /**
   * Checks each copy named. A file whose size and time have not changed since
   * it was last checked is not read again.
   */
  async check(fingerprints: Iterable<string>): Promise<void> {
    for (const sha256 of new Set(fingerprints)) {
      let file: FileTimes;
      try {
        file = await stat(this.pathOf(sha256));
      } catch (error) {
        this.found(sha256, undefined, { state: isObject(error) && error.code === "ENOENT" ? "missing" : "unreadable" });
        continue;
      }
      // A special file is set aside without being opened.
      if (!file.isFile()) {
        this.found(sha256, file, { state: "unreadable" });
        continue;
      }
      const last = this.checked.get(sha256);
      if (last && last.size === file.size && last.modified === file.mtimeMs && last.changed === file.ctimeMs) continue;
      this.found(sha256, file, await this.read(sha256));
    }
  }

  private found(sha256: string, file: FileTimes | undefined, result: { state: KeptCopyState }): void {
    if (this.checked.get(sha256)?.state !== result.state) this.version++;
    this.checked.set(sha256, { size: file?.size ?? -1, modified: file?.mtimeMs ?? -1, changed: file?.ctimeMs ?? -1, state: result.state });
  }

  private pathOf(sha256: string): string {
    return join(this.folder, `${sha256}.pdf`);
  }
}
