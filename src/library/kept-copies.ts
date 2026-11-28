// The kept copies of opinions (issue #24): each pinned case's PDF as it was
// fetched, the copy the lawyer saw. They are files beside the additions,
// <library>/additions/opinions/<fingerprint>.pdf, committed to the repository
// with them, and are not part of the rebuild (issue #1, "Shape").
//
// The fingerprint is recorded when the copy is fetched. Like everything the
// tool reads, a kept copy may have been changed by anything on this computer
// (ADR 0004), so the tool checks it again before showing it, and the Reader
// says so when it no longer matches. A copy that matches is the one the
// additions file names. That file is under the same accepted limit as every
// addition (issue #1): a program that rewrote both it and the copy would pass
// this check, and only git history would show it. Nothing here vouches for
// the opinion itself.
//
// One copy that cannot be read is reported and set aside; it never stops the
// tool, the Reader or agent access.

import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { isObject } from "./record.ts";
import { sha256Of } from "./signed-base-text.ts";

/** The folder of kept copies, inside the additions folder. */
export const KEPT_COPIES_FOLDER = "opinions";

/** Whether a kept copy is still the one fetched. */
export type KeptCopyState = "matches" | "changed" | "missing" | "unreadable";

interface FileTimes {
  size: number;
  mtimeMs: number;
  ctimeMs: number;
}

/** A fingerprint as the kept copies are named by: 64 lowercase hexadecimal digits. */
export function isFingerprint(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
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
    const sha256 = sha256Of(bytes);
    await mkdir(this.folder, { recursive: true });
    const path = this.pathOf(sha256);
    // Written whole and then moved into place, so a copy is never left half written.
    const temporary = `${path}.${process.pid}.writing`;
    await writeFile(temporary, bytes);
    await rename(temporary, path);
    this.checked.delete(sha256);
    await this.check([sha256]);
    return sha256;
  }

  /** Removes a copy that was kept for a pin that was then refused, so nothing is left that no pinned case names. */
  async discard(sha256: string): Promise<void> {
    await rm(this.pathOf(sha256), { force: true });
    this.checked.delete(sha256);
  }

  /** The copy's bytes, only if they still have the fingerprint they were kept under. */
  async read(sha256: string): Promise<{ state: "matches"; bytes: Buffer } | { state: "changed" | "missing" | "unreadable" }> {
    let bytes: Buffer;
    try {
      bytes = await readFile(this.pathOf(sha256));
    } catch (error) {
      return { state: isObject(error) && error.code === "ENOENT" ? "missing" : "unreadable" };
    }
    return sha256Of(bytes) === sha256 ? { state: "matches", bytes } : { state: "changed" };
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
