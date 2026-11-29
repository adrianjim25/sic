// The shared plain-file store (src/library/plain-files.ts) on its own. This
// test reaches inside the module, which CODING_STANDARDS.md allows only when
// neither agreed place can observe the behaviour: here, that the Reader's
// reading the suggestions files again before every page (#69), and the
// additions files before every page and every agent answer (#77), parses a
// file only when its text has changed. Over HTTP an unchanged file looks the same
// whether it was parsed again or not, and how long a page takes is no
// deterministic test. So this counts the parses of a kind made for the test.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { PlainFiles, type PlainFileKind } from "../../src/library/plain-files.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";

interface Entries {
  entries: string[];
}

/** A kind of plain file whose entries are lines of text, and which counts how often a file is parsed. */
function countingKind(): PlainFileKind<Entries> & { parses: number } {
  const kind = {
    parses: 0,
    folder: "counted",
    calledInMessages: "counted file",
    empty: (): Entries => ({ entries: [] }),
    parse(text: string): Entries | string {
      kind.parses++;
      const value: unknown = JSON.parse(text);
      return Array.isArray(value) && value.every((v) => typeof v === "string") ? { entries: value } : "it is not a list of lines.";
    },
    layOut: (file: Entries) => `${JSON.stringify(file.entries, null, 2)}\n`,
    problemsIn: () => [],
  };
  return kind;
}

/** Ten thousand entries: a file far larger than one body of law's suggestions will be. */
const LARGE = Array.from({ length: 10_000 }, (_, i) => `entry ${i + 1}`);

test("reading a file again parses it only when its text has changed, and raises the version only then", async () => {
  const library = await temporaryFolder();
  await mkdir(join(library, "counted"));
  const path = join(library, "counted", "riego.json");
  await writeFile(path, JSON.stringify(LARGE));
  const kind = countingKind();
  const files = new PlainFiles(library, kind);

  await files.read(["riego"]);
  assert.equal(kind.parses, 1);
  const version = files.version;

  for (let i = 0; i < 5; i++) await files.refresh(["riego"]);
  assert.equal(kind.parses, 1, "an unchanged file is not parsed again");
  assert.equal(files.version, version, "nor is the page rendered again");
  assert.equal(files.readableFor("riego")?.entries.length, 10_000);

  await writeFile(path, JSON.stringify([...LARGE, "entry 10001"]));
  await files.refresh(["riego"]);
  assert.equal(kind.parses, 2, "a changed file is parsed again");
  assert.equal(files.version, version + 1);
  assert.equal(files.readableFor("riego")?.entries.at(-1), "entry 10001");

  await files.refresh(["riego"]);
  assert.equal(kind.parses, 2, "once");
});

test("a file written through the store is not parsed again when it is read again", async () => {
  const library = await temporaryFolder();
  const kind = countingKind();
  const files = new PlainFiles(library, kind);
  await files.read(["riego"]);
  assert.equal(kind.parses, 0, "a missing file is not parsed");

  assert.deepEqual(
    await files.change("riego", (file) => {
      file.entries.push("entry 1");
      return undefined;
    }),
    { kind: "made" },
  );
  assert.equal(kind.parses, 0, "the change reads a missing file, which has nothing to parse");
  const version = files.version;
  await files.refresh(["riego"]);
  assert.equal(kind.parses, 0, "what was written is what is held");
  assert.equal(files.version, version);
});
