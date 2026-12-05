// What the build read for a body of law (issue #191), on its own. This test
// reaches inside the build, which CODING_STANDARDS.md allows only when neither
// agreed place can observe the behaviour: a file that changes and changes back
// while the build reads it cannot be timed from a request to the running tool.
// Here the register reads one way to the build's reader and another way to
// everything else, as a file changed from A to B and back to A during the
// build would.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";

import { buildLibrary } from "../../src/library/build.ts";
import { bodyAsServed } from "../../src/library/inbox.ts";
import { copyOfFixture } from "../fixtures/copy.ts";

test("a register the build read as other bytes than are on disk now leaves its body of law not current, even when the file reads as it did before the build", async () => {
  const library = await copyOfFixture();
  const register = join(library, "registers", "huertos.json");
  const original = fs.promises.readFile;
  // The build's register reader is given the file as it stood for a moment mid-build: the same register, laid out otherwise.
  fs.promises.readFile = (async (path: fs.PathLike | fs.promises.FileHandle, options?: unknown) => {
    const bytes = await original(path as fs.PathLike, options as undefined);
    if (String(path) !== register || !new Error().stack?.includes("readRegisterFile")) return bytes;
    const changed = Buffer.from(`${JSON.stringify(JSON.parse(bytes.toString("utf8")))}\n`);
    return typeof options === "string" || (typeof options === "object" && options !== null) ? changed.toString("utf8") : changed;
  }) as typeof fs.promises.readFile;
  syncBuiltinESMExports();
  let build;
  try {
    build = await buildLibrary(library);
  } finally {
    fs.promises.readFile = original;
    syncBuiltinESMExports();
  }

  assert.equal(build.library.bodiesOfLaw.some((b) => b.shortName === "huertos"), true, "the register it read verifies, so huertos is served");
  assert.equal((await bodyAsServed(library, build, "huertos")).current, false);
  assert.equal((await bodyAsServed(library, build, "riego")).current, true, "riego read as it is");
});
