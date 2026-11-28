// The mechanical check, called directly (issue #8).
//
// This is the one test file that reaches inside a module, as
// CODING_STANDARDS.md allows when the PR says why. Neither agreed place can
// observe these cases: from correct inputs the build always gives words that
// match the base text, and catching it when it does not is the whole point of
// the check. So each test takes the fixture's Library as the build makes it,
// changes it by hand the way a faulty split would, and gives it to the check
// with the fixture's own text. The build and the running tool are tested at
// their own places: the Rules' PDF passes (test/build/rules-split.test.ts), and
// a failed check leaves no Library and says why (test/build/, test/http/).

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary } from "../../src/library/build.ts";
import type { BuiltBodyOfLaw, Paragraph } from "../../src/library/build.ts";
import { checkWords } from "../../src/library/check.ts";
import definition from "../fixtures/library/bodies/huertos/definition.ts";
import { FIXTURE_LIBRARY } from "../fixtures/copy.ts";

const text = await readFile(join(FIXTURE_LIBRARY, "bodies", "huertos", "texto.txt"), "utf8");

/** The fixture's body of law as the build makes it, a fresh copy for each test to change. */
async function huertos(): Promise<BuiltBodyOfLaw> {
  const body = (await buildLibrary(FIXTURE_LIBRARY)).library.bodiesOfLaw.find((b) => b.shortName === "huertos");
  assert.ok(body, "the fixture Library holds huertos");
  return structuredClone(body);
}

function paragraphsOf(body: BuiltBodyOfLaw, number: string): Paragraph[] {
  const provision = body.provisions.find((p) => p.address.number === number);
  assert.ok(provision, `huertos has a provision ${number}`);
  return provision.text;
}

test("the check passes when every word of the base text is in the Library once, in order", async () => {
  assert.deepEqual(checkWords(definition, await huertos(), text), { passed: true });
});

test("changing one word of a provision makes the check fail, and says where", async () => {
  const body = await huertos();
  const quorum = paragraphsOf(body, "4-A");
  quorum[0] = { ...quorum[0], words: quorum[0].words.replace("Tres miembros", "Dos miembros") };

  const outcome = checkWords(definition, body, text);

  assert.equal(outcome.passed, false);
  assert.match(outcome.passed ? "" : outcome.difference, /huertos 4-A/);
  assert.match(outcome.passed ? "" : outcome.difference, /Dos/);
  assert.match(outcome.passed ? "" : outcome.difference, /Tres/);
});

test("a gap closed inside a word, or a space put inside one, makes the check fail", async () => {
  const joined = await huertos();
  const permit = paragraphsOf(joined, "5");
  permit[0] = { ...permit[0], words: permit[0].words.replace("un permiso", "unpermiso") };
  assert.equal(checkWords(definition, joined, text).passed, false);

  const split = await huertos();
  const revoked = paragraphsOf(split, "6");
  revoked[0] = { ...revoked[0], words: revoked[0].words.replace("revocar", "revo car") };
  assert.equal(checkWords(definition, split, text).passed, false);
});

test("dropping a passage makes the check fail", async () => {
  const body = await huertos();
  // Artículo 2's second paragraph: "Se reconoce el derecho de los vecinos…"
  paragraphsOf(body, "2").pop();
  assert.equal(checkWords(definition, body, text).passed, false);
});

test("duplicating a passage makes the check fail", async () => {
  const body = await huertos();
  const purpose = paragraphsOf(body, "2");
  purpose.push({ ...purpose[1] });
  assert.equal(checkWords(definition, body, text).passed, false);
});

test("reordering passages makes the check fail, though every word is still there once", async () => {
  const paragraphs = await huertos();
  paragraphsOf(paragraphs, "2").reverse();
  assert.equal(checkWords(definition, paragraphs, text).passed, false);

  const provisions = await huertos();
  const [five, six] = [provisions.provisions.length - 2, provisions.provisions.length - 1];
  [provisions.provisions[five], provisions.provisions[six]] = [provisions.provisions[six], provisions.provisions[five]];
  assert.equal(checkWords(definition, provisions, text).passed, false);
});

test("a provision's heading is checked as well as its words", async () => {
  const body = await huertos();
  const quorum = body.provisions.find((p) => p.address.number === "4-A");
  assert.ok(quorum);
  quorum.title = "Quórum de la Junta.";
  assert.equal(checkWords(definition, body, text).passed, false);
});
