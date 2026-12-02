// Test place two: the lawyer signs the PDF only (ADR 0009). The amendment
// register's signature no longer covers the definition, so a body of law is
// served whether or not its definition.json has the fingerprint the register
// records. Expected values are written by hand from the fixtures' text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { signWithoutDefinition } from "../fixtures/passphrase.ts";
import { visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

// The fixture's huertos 1, as its texto.txt has it.
const HUERTOS_1 = "Esta Ley se conocerá como la Ley de Huertos Comunitarios de Villa Inventada.";

/** Huertos's section of the Reader, as its own page shows it. */
async function huertosSection(tool: RunningTool): Promise<string> {
  const page = await (await fetch(new URL("/?body=huertos", tool.url))).text();
  return /<section\b[^>]*data-body-of-law="huertos"[^>]*>([\s\S]*?)<\/section>/.exec(page)?.[1] ?? "";
}

test("a definition edited after the register was signed is still served, with no new signature", async (t) => {
  const library = await copyOfFixture();
  const path = join(library, "bodies", "huertos", "definition.json");
  await writeFile(path, (await readFile(path, "utf8")).replace(/\n$/, "\n\n"));
  const register = await readFile(join(library, "registers", "huertos.json"), "utf8");

  const tool = await startTool(library);
  t.after(() => tool.stop());

  assert.doesNotMatch(tool.output(), /No text of huertos is served/);
  assert.ok(visibleText(await huertosSection(tool)).includes(HUERTOS_1), "huertos is served");
  assert.equal(await readFile(join(library, "registers", "huertos.json"), "utf8"), register);
});

test("a register that names no definition still serves its body of law", async (t) => {
  // As a register signed before registers named a definition: the same register, signed without one.
  const library = await copyOfFixture();
  await signWithoutDefinition(library, "huertos");

  const tool = await startTool(library);
  t.after(() => tool.stop());

  assert.doesNotMatch(tool.output(), /No text of huertos is served/);
  assert.ok(visibleText(await huertosSection(tool)).includes(HUERTOS_1), "huertos is served");
});
