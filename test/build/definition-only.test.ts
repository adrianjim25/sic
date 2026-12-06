// Test place one: nothing in the build or the Reader knows the shape of any
// one body of law (issue #1, "A body of law's definition"). Every heading word
// and level name a definition declares belongs to that definition alone, so
// none of them may appear anywhere under src/.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { BODIES_FOLDER } from "../../src/library/build.ts";
import { readDefinition } from "../../src/library/definition-file.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SRC = join(ROOT, "src");
// The fixture libraries: the user's own Library is not the repository's to read (issue #192).
const LIBRARIES = [join(ROOT, "test", "fixtures", "library"), join(ROOT, "test", "fixtures", "layout-library")];

test("no heading word or level name from any definition appears in the tool's code", async () => {
  const words = await definitionWords();
  assert.ok(words.size > 0, "found at least one definition to check against");

  const found: string[] = [];
  for (const file of await filesUnder(SRC)) {
    const lines = (await readFile(file, "utf8")).split("\n");
    for (const [word, definedIn] of words) {
      const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(word)}(?![\\p{L}\\p{N}])`, "iu");
      for (const [i, line] of lines.entries()) {
        if (pattern.test(line)) {
          found.push(`${relative(ROOT, file)}:${i + 1} has "${word}" (from ${definedIn}): ${line.trim()}`);
        }
      }
    }
  }
  assert.deepEqual(found, [], `these belong in a body of law's definition only:\n${found.join("\n")}`);
});

test("the build and the amendment watch load definitions only through the one reader", async () => {
  const reader = join(SRC, "library", "definition-file.ts");
  const found: string[] = [];
  for (const file of (await filesUnder(SRC)).filter((f) => f.endsWith(".ts") && f !== reader)) {
    for (const [i, line] of (await readFile(file, "utf8")).split("\n").entries()) {
      // A definition's file named anywhere else, or a module loaded at run time, as a definition written as a program was.
      if (/["'`]definition\.(?:json|ts)["'`]|\bimport\s*\(/u.test(line)) found.push(`${relative(ROOT, file)}:${i + 1}: ${line.trim()}`);
    }
  }
  assert.deepEqual(found, [], `only ${relative(ROOT, reader)} may read a definition:\n${found.join("\n")}`);
  for (const user of ["build.ts", "amendment-watch.ts"]) {
    assert.match(await readFile(join(SRC, "library", user), "utf8"), /import \{[^}]*\breadDefinition\b[^}]*\} from "\.\/definition-file\.ts";/u, `${user} reads definitions through the reader`);
  }
});

/** Each heading word and level name, with the definition that declares it. */
async function definitionWords(): Promise<Map<string, string>> {
  const words = new Map<string, string>();
  for (const library of LIBRARIES) {
    const bodies = join(library, BODIES_FOLDER);
    let folders: string[] = [];
    try {
      folders = (await readdir(bodies, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    for (const folder of folders) {
      const read = await readDefinition(join(bodies, folder));
      assert.ok(read.kind === "read", `the definition in ${relative(ROOT, join(bodies, folder))} is read`);
      const { definition } = read;
      const where = relative(ROOT, join(bodies, folder));
      for (const word of [
        ...definition.provision.words,
        ...definition.structure.flatMap((level) => [...level.words, level.name, ...(level.unnumbered ?? [])]),
      ]) {
        // One entry per word, whatever its capitals: the search ignores case.
        if (![...words.keys()].some((known) => known.toLocaleLowerCase() === word.toLocaleLowerCase())) {
          words.set(word, where);
        }
      }
    }
  }
  return words;
}

async function filesUnder(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
  return entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
