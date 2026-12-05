// Test place two: the stored Library is a record for git, and what is served
// comes from the build run at start, never from that record (ADR 0004).

import { test } from "node:test";
import assert from "node:assert/strict";
import { lstat, mkdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";
import { startTool } from "./tool.ts";

const QUORUM = "Tres miembros constituirán quórum.";
const EDITED = "Dos miembros constituirán quórum.";

test("starting the tool writes the built Library as a record file", async (t) => {
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const record = JSON.parse(await readFile(join(library, "library.json"), "utf8"));
  const provision = record.bodiesOfLaw[0].provisions.find(
    (p: { address: { number: string } }) => p.address.number === "4-A",
  );
  assert.deepEqual(provision.address, { bodyOfLaw: "huertos", number: "4-A" });
  assert.deepEqual(provision.identity, {
    bodyOfLaw: "huertos",
    numberOnEntry: "4-A",
    source: "compilacion-2025",
  });
  assert.ok(provision.text[0].words.startsWith(QUORUM));
});

test("started on a Library folder that does not exist yet, the tool makes it, writes its record and serves an empty Reader (issue #192)", async (t) => {
  const library = join(await temporaryFolder(), "not-yet", "library");
  const tool = await startTool(library);
  t.after(() => tool.stop());

  assert.match(await (await fetch(tool.url)).text(), /The Library holds no body of law yet\./);
  assert.doesNotMatch(tool.output(), /could not/, tool.output());
  assert.deepEqual(JSON.parse(await readFile(join(library, "library.json"), "utf8")).bodiesOfLaw, []);
});

test("an edited record changes nothing that is served, is reported, and is rewritten from the build", async (t) => {
  const library = await copyOfFixture();
  const recordPath = join(library, "library.json");

  const first = await startTool(library);
  await first.stop();
  const built = await readFile(recordPath, "utf8");

  // Someone, or some program, edits a provision's words in the stored record.
  const edited = built.replace(QUORUM, EDITED);
  assert.notEqual(edited, built);
  await writeFile(recordPath, edited);

  const tool = await startTool(library);
  t.after(() => tool.stop());

  const page = await (await fetch(tool.url)).text();
  assert.ok(page.includes(QUORUM), "the Reader serves the words from the build");
  assert.ok(!page.includes(EDITED), "the Reader never serves the edited words");

  assert.match(tool.output(), /record differed from the rebuild[^\n]*huertos 4-A/i);
  assert.doesNotMatch(tool.output(), /differed[^\n]*huertos 4\b(?!-)/, "only the edited provision is reported");
  assert.equal(await readFile(recordPath, "utf8"), built, "the record is rewritten from the build");
});

test("a stored record that is not a Library record does not stop the tool, and is reported and rewritten", async (t) => {
  const library = await copyOfFixture();
  const recordPath = join(library, "library.json");

  const first = await startTool(library);
  await first.stop();
  const built = await readFile(recordPath, "utf8");

  // Right at the top, wrong inside: provisions is not a list.
  await writeFile(recordPath, '{"bodiesOfLaw":[{"provisions":{}}]}\n');

  const tool = await startTool(library);
  t.after(() => tool.stop());

  const page = await (await fetch(tool.url)).text();
  assert.ok(page.includes(QUORUM), "the Reader serves the rebuild");
  assert.match(tool.output(), /record could not be read as a Library/i);
  assert.equal(await readFile(recordPath, "utf8"), built, "the record is rewritten from the build");
});

test("a record that cannot be read does not stop the tool: it is reported and the Reader is served", async (t) => {
  const library = await copyOfFixture();
  // A folder where the record should be: it can be neither read nor written over.
  await rm(join(library, "library.json"), { force: true });
  await mkdir(join(library, "library.json"));
  const tool = await startTool(library);
  t.after(() => tool.stop());

  assert.match(tool.output(), /The Library record, library\.json, could not be checked or written: .* The Reader is served all the same\./);
  assert.equal((await fetch(tool.url)).status, 200);
});

test("a link put where the record is is replaced, and what it points to is left as it was", async (t) => {
  const library = await copyOfFixture();
  const elsewhere = join(library, "not-the-record.txt");
  await writeFile(elsewhere, "Not the tool's.\n");
  await rm(join(library, "library.json"), { force: true });
  await symlink(elsewhere, join(library, "library.json"));
  const tool = await startTool(library);
  t.after(() => tool.stop());

  assert.equal(await readFile(elsewhere, "utf8"), "Not the tool's.\n");
  assert.ok((await lstat(join(library, "library.json"))).isFile(), "the record is a file of its own");
});
