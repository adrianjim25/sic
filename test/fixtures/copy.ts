// Tests never touch the fixture folder itself: the tool writes its Library
// record into the library folder it is given, so each test works on a copy.

import { cp, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURE_LIBRARY = fileURLToPath(new URL("./library", import.meta.url));

/** A fresh copy of the fixture library folder, in its own temporary folder. */
export async function copyOfFixture(): Promise<string> {
  const dir = join(await mkdtemp(join(tmpdir(), "lex-workbench-")), "library");
  await cp(FIXTURE_LIBRARY, dir, { recursive: true });
  return dir;
}
