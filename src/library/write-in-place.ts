// Writing a file whole or not at all: it is written beside its place, then
// moved into place, so a write that stops half way (the tool stopped, the disk
// full) leaves the earlier file as it was, readable.

import { rename, rm, writeFile } from "node:fs/promises";

/**
 * Writes a file whole beside its place, then moves it into place. A link left
 * at that place is replaced, never followed, so whatever it points to is left
 * as it was.
 */
export async function writeInPlace(path: string, contents: string): Promise<void> {
  const temporary = `${path}.${process.pid}.writing`;
  await rm(temporary, { force: true });
  // "wx" makes a new file, and fails rather than follow a link someone put at that name since.
  await writeFile(temporary, contents, { flag: "wx" });
  await rename(temporary, path);
}
