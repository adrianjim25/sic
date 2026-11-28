// The kept copies of opinions (issue #24): each pinned case's PDF as it was
// fetched, the copy the lawyer saw. They are files beside the additions,
// <library>/additions/opinions/<fingerprint>.pdf, committed to the repository
// with them, and are not part of the rebuild (issue #1, "Shape").
//
// The fingerprint is recorded when the copy is fetched. Like everything the
// tool reads, a kept copy may have been changed by anything on this computer
// (ADR 0004), so the tool checks it again before showing it, and the Reader
// says so when it no longer matches. Nothing here vouches for the opinion
// itself: a copy that matches is the copy the lawyer saw, nothing more.

import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { isObject } from "./record.ts";
import { sha256Of } from "./signed-base-text.ts";

/** The folder of kept copies, inside the additions folder. */
export const KEPT_COPIES_FOLDER = "opinions";

/** Whether a kept copy is still the one fetched. */
export type KeptCopyState = "matches" | "changed" | "missing";

/** A fingerprint as the kept copies are named by: 64 lowercase hexadecimal digits. */
export function isFingerprint(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

export class KeptCopies {
  private readonly folder: string;
  /** What each copy was last found to be, with the size and time of the file it was found in, so an unchanged file is not read again. */
  private readonly checked = new Map<string, { size: number; modified: number; state: KeptCopyState }>();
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

  /** The copy's bytes, only if they still have the fingerprint they were kept under. */
  async read(sha256: string): Promise<{ state: "matches"; bytes: Buffer } | { state: "changed" | "missing" }> {
    let bytes: Buffer;
    try {
      bytes = await readFile(this.pathOf(sha256));
    } catch (error) {
      if (isObject(error) && error.code === "ENOENT") return { state: "missing" };
      throw error;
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
      let file: { size: number; mtimeMs: number };
      try {
        file = await stat(this.pathOf(sha256));
      } catch {
        this.found(sha256, undefined, { state: "missing" });
        continue;
      }
      const last = this.checked.get(sha256);
      if (last && last.size === file.size && last.modified === file.mtimeMs) continue;
      this.found(sha256, file, await this.read(sha256));
    }
  }

  private found<T extends { state: KeptCopyState }>(sha256: string, file: { size: number; mtimeMs: number } | undefined, result: T): T {
    if (this.checked.get(sha256)?.state !== result.state) this.version++;
    this.checked.set(sha256, { size: file?.size ?? -1, modified: file?.mtimeMs ?? -1, state: result.state });
    return result;
  }

  private pathOf(sha256: string): string {
    return join(this.folder, `${sha256}.pdf`);
  }
}
