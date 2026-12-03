// A body of law whose official text is English (issue #152): its base text is
// English, its amendment register names that English text and nothing in
// Spanish, and the tool serves it as it serves a Spanish one. The body of law
// is the invented plazas, re-headed in English, its PDF drawn by the test.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary } from "../../src/library/build.ts";
import { signRegisterWithTestPassphrase } from "../fixtures/passphrase.ts";
import { changeDefinition, copyWithUnregisteredPlazas } from "../fixtures/trial.ts";
import { cardOf, visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

const PAGES = [
  ["Section 1. Scope.", "This Ordinance governs the squares of the Invented Town."],
  ["Section 2. Hours.", "The squares open at six, except as Section 3 provides."],
  ["Section 3. Holidays.", "On holidays the squares close at midnight."],
];

const english = (definition: Record<string, unknown>) => {
  Object.assign(definition, { title: "Ordinance of the Squares of the Invented Town", citedAs: ["Squares Ordinance"] });
  Object.assign(definition.baseText as Record<string, unknown>, { language: "en", compilation: "Squares Ordinance, 2026", upToDate: "In force on January 1, 2026" });
  Object.assign(definition, {
    provision: { word: "Section", number: "\\d+", separator: "." },
    crossReferences: { range: "^to$", patterns: [{ name: "A section by number", reads: "provisions", pattern: "\\bSections?\\s+(?<numbers>\\d+)", examples: [{ phrase: "Section 3", names: ["3"] }] }], notCrossReferences: [] },
  });
};

test("an English base text is signed into a register that names only the English text, and the Reader serves it", async (t) => {
  const library = await copyWithUnregisteredPlazas(PAGES, { definition: english });
  await signRegisterWithTestPassphrase(library, "plazas");

  const register = JSON.parse(await readFile(join(library, "registers", "plazas.json"), "utf8"));
  assert.deepEqual(Object.keys(register.baseTexts), ["en"]);
  assert.equal(register.baseTexts.en.file, "texto.pdf");

  const tool = await startTool(library);
  t.after(() => tool.stop());
  const page = await (await fetch(new URL("/?body=plazas", tool.url))).text();
  const text = visibleText(page);
  assert.match(text, /The squares open at six, except as Section 3 provides\./);
  assert.match(text, /Ordinance of the Squares of the Invented Town/);
  // The cross-reference written in English is found and linked.
  assert.match(cardOf(page, "plazas 2"), /<a class="xref" href="#plazas-3" title="Section 3, Ordinance of the Squares of the Invented Town">Section 3<\/a>/);
});

test("a register over the English base text does not speak for a Spanish one: a definition that says its text is Spanish is refused by the build", async () => {
  const library = await copyWithUnregisteredPlazas(PAGES, { definition: english });
  await signRegisterWithTestPassphrase(library, "plazas");
  await changeDefinition(join(library, "bodies", "plazas", "definition.json"), (d) => ((d.baseText as Record<string, unknown>).language = "es"));

  const build = await buildLibrary(library);
  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === "plazas");
  assert.match(report?.problem ?? "", /names no es base text, so it does not speak about texto\.pdf\./);
  assert.equal(build.library.bodiesOfLaw.some((b) => b.shortName === "plazas"), false);
});
