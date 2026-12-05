// Writing a file whole or not at all: it is written beside its place, under a
// name no other write uses, then moved into place, so a write that stops half
// way (the tool stopped, the disk full) leaves the earlier file as it was,
// readable, and two writes to one place at once each move only their own
// whole file into place.

import { randomUUID } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";

/**
 * Writes a file whole beside its place, then moves it into place. A link left
 * at that place is replaced, never followed, so whatever it points to is left
 * as it was. A write that fails removes its own unfinished file, and nothing else.
 */
export async function writeInPlace(path: string, contents: string): Promise<void> {
  const temporary = `${path}.${process.pid}.${randomUUID()}.writing`;
  try {
    // "wx" makes a new file, and fails rather than follow a link someone put at that name.
    await writeFile(temporary, contents, { flag: "wx" });
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined);
    throw error;
  }
}
