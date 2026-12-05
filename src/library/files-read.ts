// What the build read for one body of law (issue #191): the fingerprint of the
// exact bytes each of its readers consumed, "missing" for an input that was not
// there, and the names a folder listing returned. The build's readers read
// through `readFile` and `readdir` here; while the build reads a body of law,
// each read is recorded in that body's manifest. The Review pages set the
// manifest against the files on disk now: a body of law is current only when
// every input reads the same again. A linked file is read through its link, so
// a change to what it points to is a change. It is kept in memory only; nothing
// signed changes form.

import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { readdir as readFolder, readFile as readBytes } from "node:fs/promises";
import type { Dirent } from "node:fs";
import { resolve } from "node:path";

/** Each input by its absolute path (a folder's ending in "/"), with the fingerprint of what was read, or "missing" or "unreadable". */
export type FilesRead = ReadonlyMap<string, string>;

const reading = new AsyncLocalStorage<Map<string, string>>();

/** Runs a build's reading of one body of law, and gives what it read with its result. */
export async function recordingReads<T>(read: () => Promise<T>): Promise<{ result: T; read: FilesRead }> {
  const manifest = new Map<string, string>();
  const result = await reading.run(manifest, read);
  return { result, read: manifest };
}

function record(path: string, value: string): void {
  // The first read of an input is what the build went on.
  const manifest = reading.getStore();
  if (manifest && !manifest.has(path)) manifest.set(path, value);
}

function failure(error: unknown): string {
  return (error as NodeJS.ErrnoException).code === "ENOENT" ? "missing" : "unreadable";
}

const fingerprint = (bytes: Buffer | string) => createHash("sha256").update(bytes).digest("hex");

/** Reads a file, as fs/promises does, recording what was read when the build is reading a body of law. */
export async function readFile(path: string): Promise<Buffer>;
export async function readFile(path: string, encoding: "utf8"): Promise<string>;
export async function readFile(path: string, encoding?: "utf8"): Promise<Buffer | string> {
  const at = resolve(path);
  let bytes: Buffer;
  try {
    bytes = await readBytes(at);
  } catch (error) {
    record(at, failure(error));
    throw error;
  }
  record(at, fingerprint(bytes));
  return encoding === undefined ? bytes : bytes.toString(encoding);
}

/** Lists a folder, as fs/promises does with its entries' kinds, recording the names it gave when the build is reading a body of law. */
export async function readdir(path: string): Promise<Dirent[]> {
  const at = `${resolve(path)}/`;
  let entries: Dirent[];
  try {
    entries = await readFolder(at, { withFileTypes: true });
  } catch (error) {
    record(at, failure(error));
    throw error;
  }
  record(at, listingOf(entries));
  return entries;
}

function listingOf(entries: Dirent[]): string {
  return fingerprint(entries.map((e) => `${e.isFile() ? "f" : e.isDirectory() ? "d" : "o"} ${e.name}`).sort().join("\n"));
}

/** Whether every input in a manifest reads now exactly as the build read it. */
export async function stillAsRead(manifest: FilesRead): Promise<boolean> {
  for (const [path, was] of manifest) {
    let now: string;
    try {
      now = path.endsWith("/") ? listingOf(await readFolder(path, { withFileTypes: true })) : fingerprint(await readBytes(path));
    } catch (error) {
      now = failure(error);
    }
    if (now !== was) return false;
  }
  return true;
}
