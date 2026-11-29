// Tests never touch the fixture folder itself: the tool writes its Library
// record into the library folder it is given, so each test works on a copy.

import { cp } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { temporaryFolder } from "./temporary-folder.ts";

export const FIXTURE_LIBRARY = fileURLToPath(new URL("./library", import.meta.url));

/** A fresh copy of the fixture library folder, in its own temporary folder (see temporary-folder.ts). */
export async function copyOfFixture(): Promise<string> {
  const dir = join(await temporaryFolder(), "library");
  await cp(FIXTURE_LIBRARY, dir, { recursive: true });
  return dir;
}
