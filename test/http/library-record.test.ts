// Test place two: the stored Library is a record for git, and what is served
// comes from the build run at start, never from that record (ADR 0004).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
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
  assert.ok(provision.text[0].startsWith(QUORUM));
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
