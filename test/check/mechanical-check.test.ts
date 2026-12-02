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
import { readDefinition } from "../../src/library/definition-file.ts";
import { FIXTURE_LIBRARY } from "../fixtures/copy.ts";
import { copyOfFixtureWithNotes } from "../fixtures/huertos-notes.ts";
import { copyOfFixtureWithCites } from "../fixtures/huertos-cites.ts";

const text = await readFile(join(FIXTURE_LIBRARY, "bodies", "huertos", "texto.txt"), "utf8");
const read = await readDefinition(join(FIXTURE_LIBRARY, "bodies", "huertos"));
assert.ok(read.kind === "read", "the fixture's definition is read");
const { definition } = read;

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

test("a gap closed inside a word makes the check fail; a space put inside one does not, since the second reading may run words together (#137)", async () => {
  const joined = await huertos();
  const permit = paragraphsOf(joined, "5");
  permit[0] = { ...permit[0], words: permit[0].words.replace("un permiso", "unpermiso") };
  assert.equal(checkWords(definition, joined, text).passed, false);

  // The lawyer accepted this on #137: a second reading that prints "revocar"
  // cannot tell a word from words it ran together.
  const split = await huertos();
  const revoked = paragraphsOf(split, "6");
  revoked[0] = { ...revoked[0], words: revoked[0].words.replace("revocar", "revo car") };
  assert.equal(checkWords(definition, split, text).passed, true);
});

test("a second reading that runs words together matches them, but still catches any changed, added or missing letter (#137)", async () => {
  // As the Reglamento del Tribunal Supremo's Word PDF reads: "EsteoestaejerceráennombredelTribunal…".
  const runTogether = text.replace("Tres miembros constituirán quórum.", "Tresmiembrosconstituiránquórum.");
  assert.notEqual(runTogether, text);
  assert.deepEqual(checkWords(definition, await huertos(), runTogether), { passed: true });

  for (const [from, to] of [
    ["Tres miembros", "Tres miembres"],
    ["Tres miembros", "Tres nuevos miembros"],
    ["Tres miembros", "Tres"],
    ["quórum.", "quórum"],
  ]) {
    const body = await huertos();
    const quorum = paragraphsOf(body, "4-A");
    quorum[0] = { ...quorum[0], words: quorum[0].words.replace(from, to) };
    const outcome = checkWords(definition, body, runTogether);
    assert.equal(outcome.passed, false, `"${to}" for "${from}" is caught`);
    assert.match(outcome.passed ? "" : outcome.difference, /Tresmiembrosconstituiránquórum\./);
  }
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

// The main fixture with front matter and compiler's notes marked in its text (issue #57).
const withNotes = await copyOfFixtureWithNotes();
const textWithNotes = await readFile(join(withNotes, "bodies", "huertos", "texto.txt"), "utf8");

/** The fixture's body of law with notes, as the build makes it, a fresh copy for each test to change. */
async function huertosWithNotes(): Promise<BuiltBodyOfLaw> {
  const body = (await buildLibrary(withNotes)).library.bodiesOfLaw.find((b) => b.shortName === "huertos");
  assert.ok(body, "the Library with notes holds huertos");
  return structuredClone(body);
}

test("with front matter and compiler's notes, every word is accounted for: in a provision, the front matter or a note", async () => {
  assert.deepEqual(checkWords(definition, await huertosWithNotes(), textWithNotes), { passed: true });
});

test("changing one word of a note in the base text makes the check fail, and says it is in the compiler's notes", async () => {
  const changed = textWithNotes.replace("enmendado por la Ley 9-2024.]", "derogado por la Ley 9-2024.]");
  assert.notEqual(changed, textWithNotes);

  const outcome = checkWords(definition, await huertosWithNotes(), changed);

  assert.equal(outcome.passed, false);
  assert.match(outcome.passed ? "" : outcome.difference, /compiler's notes/);
  assert.match(outcome.passed ? "" : outcome.difference, /derogado/);
  assert.match(outcome.passed ? "" : outcome.difference, /enmendado/);
});

test("a note's words moved into a provision's title, or dropped from the note, make the check fail", async () => {
  const intoTitle = await huertosWithNotes();
  const solicitud = intoTitle.provisions.find((p) => p.address.number === "5");
  assert.ok(solicitud);
  solicitud.title = `${solicitud.title} [Nota: Este Artículo fue`;
  assert.equal(checkWords(definition, intoTitle, textWithNotes).passed, false);

  const dropped = await huertosWithNotes();
  const proposito = dropped.provisions.find((p) => p.address.number === "2");
  assert.ok(proposito);
  proposito.compilersNotes = [];
  assert.equal(checkWords(definition, dropped, textWithNotes).passed, false);
});

test("changing one word of the front matter makes the check fail", async () => {
  const changed = textWithNotes.replace("nadie usa", "nadie cuida");
  assert.notEqual(changed, textWithNotes);
  const outcome = checkWords(definition, await huertosWithNotes(), changed);
  assert.equal(outcome.passed, false);
  assert.match(outcome.passed ? "" : outcome.difference, /front matter/);
});

test("the check reads around a note on its own; a split that put a space where a note was cut out passes it, since the second reading may run words together (#137)", async () => {
  const library = await copyOfFixtureWithNotes((text) => text.replace("miembros nombrados por el Alcalde.", "miembros nom[Nota: dos]brados por el Alcalde[Nota: tres]."));
  const withCut = await readFile(join(library, "bodies", "huertos", "texto.txt"), "utf8");
  const body = (await buildLibrary(library)).library.bodiesOfLaw.find((b) => b.shortName === "huertos");
  assert.ok(body, "the Library holds huertos");
  assert.deepEqual(checkWords(definition, body, withCut), { passed: true });

  for (const [from, to] of [["nombrados", "nom brados"], ["el Alcalde.", "el Alcalde ."]]) {
    const faulty: BuiltBodyOfLaw = structuredClone(body);
    const creacion = paragraphsOf(faulty, "4");
    creacion[0] = { ...creacion[0], words: creacion[0].words.replace(from, to) };
    assert.notDeepEqual(creacion[0].words, paragraphsOf(body, "4")[0].words);
    // The lawyer accepted this on #137; a changed letter there still fails the check.
    assert.equal(checkWords(definition, faulty, withCut).passed, true, `"${to}" passes the check`);
    creacion[0] = { ...creacion[0], words: creacion[0].words.replace(to, to.replace("a", "o")) };
    assert.equal(checkWords(definition, faulty, withCut).passed, false, `"${to}" with a changed letter fails the check`);
  }
});

// The main fixture with a second cite in its headings (issue #59).
const withCites = await copyOfFixtureWithCites();
const textWithCites = await readFile(join(withCites, "bodies", "huertos", "texto.txt"), "utf8");

test("a second cite's words are accounted for: a cite changed, or dropped from its heading, makes the check fail", async () => {
  const body = (await buildLibrary(withCites)).library.bodiesOfLaw.find((b) => b.shortName === "huertos");
  assert.ok(body, "the Library with cites holds huertos");
  assert.deepEqual(checkWords(definition, body, textWithCites), { passed: true });

  const changed: BuiltBodyOfLaw = structuredClone(body);
  const titulo = changed.provisions.find((p) => p.address.number === "1");
  assert.ok(titulo?.secondCite);
  titulo.secondCite = { ...titulo.secondCite, printed: "(99 L.P.R.A. § 109)" };
  const outcome = checkWords(definition, changed, textWithCites);
  assert.equal(outcome.passed, false);
  assert.match(outcome.passed ? "" : outcome.difference, /the heading of huertos 1/);

  const dropped: BuiltBodyOfLaw = structuredClone(body);
  const proposito = dropped.provisions.find((p) => p.address.number === "2");
  assert.ok(proposito);
  delete proposito.secondCite;
  assert.equal(checkWords(definition, dropped, textWithCites).passed, false);
});
