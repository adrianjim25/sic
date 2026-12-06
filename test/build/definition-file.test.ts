// Test place one: a body of law's definition is data, read through one reader
// and checked against a fixed schema (issue #85, ADR 0007).

import { test } from "node:test";
import assert from "node:assert/strict";
import { access, mkdir, readdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary, readBodyOfLawForRegister, serializeLibrary } from "../../src/library/build.ts";
import type { LibraryBuild } from "../../src/library/build.ts";
import { CHECK_REPORT_FILE, PROVISION_LISTS_FOLDER, writeBuildFiles } from "../../src/library/outputs.ts";
import { FIXTURE_LIBRARY, copyOfFixture } from "../fixtures/copy.ts";
import { DEFINITION_TS_SET_ASIDE, ONLY_DEFINITION_TS, RAN_MARKER, changeDefinition, definitionPath, leaveDefinitionTs, listIn, objectIn, rewriteDefinition } from "../fixtures/definition-file.ts";
import type { Json, JsonObject } from "../fixtures/definition-file.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";

// The day the fixture's committed check report was written, which dates its mechanical checks.
const REPORT_DAY = new Date(2026, 10, 28, 12);

/** The files a build writes, as the tool writes them at start: library.json, the check report and each list of provisions. */
async function filesWritten(build: LibraryBuild): Promise<Map<string, string>> {
  const out = await temporaryFolder();
  await writeBuildFiles(out, build);
  const files = new Map([["library.json", serializeLibrary(build.library)], [CHECK_REPORT_FILE, await readFile(join(out, CHECK_REPORT_FILE), "utf8")]]);
  for (const list of (await readdir(join(out, PROVISION_LISTS_FOLDER))).sort()) {
    files.set(join(PROVISION_LISTS_FOLDER, list), await readFile(join(out, PROVISION_LISTS_FOLDER, list), "utf8"));
  }
  return files;
}

test("the fixture Library built from its JSON definitions gives the same library.json, check report and list of provisions as before, byte for byte", async () => {
  for (const shortName of ["huertos", "riego"]) {
    await access(join(FIXTURE_LIBRARY, "bodies", shortName, "definition.json"));
    await assert.rejects(access(join(FIXTURE_LIBRARY, "bodies", shortName, "definition.ts")), `${shortName} has no definition.ts`);
  }
  // The committed files are what the build wrote from the definitions as they were before, as TypeScript.
  const written = await filesWritten(await buildLibrary(await copyOfFixture(), { now: REPORT_DAY }));
  assert.deepEqual([...written.keys()], ["library.json", CHECK_REPORT_FILE, join(PROVISION_LISTS_FOLDER, "huertos.txt"), join(PROVISION_LISTS_FOLDER, "riego.txt")]);
  for (const [file, contents] of written) {
    const before = await readFile(join(FIXTURE_LIBRARY, file));
    assert.equal(Buffer.compare(Buffer.from(contents), before), 0, `${file} is the same, byte for byte`);
  }
});

/** Builds a copy of the fixture library with huertos' definition changed, and checks that only riego is served. */
async function withHuertosRefused(change: (definition: JsonObject) => void): Promise<string> {
  const library = await copyOfFixture();
  await changeDefinition(library, "huertos", change);
  return problemOfRefused(library);
}

async function problemOfRefused(library: string): Promise<string> {
  const { library: built, checkReport } = await buildLibrary(library);
  assert.deepEqual(built.bodiesOfLaw.map((body) => body.shortName), ["riego"], "riego is still served, and no text of huertos is");
  const riego = checkReport.bodiesOfLaw.find((r) => r.shortName === "riego");
  assert.equal(riego?.problem, undefined);
  const problem = checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem ?? "";
  assert.match(problem, /^definition\.json is refused: /u);
  return problem;
}

const provisionOf = (d: JsonObject) => objectIn(d.provision, "provision");
const patternsOf = (d: JsonObject) => listIn(objectIn(d.crossReferences, "crossReferences").patterns, "patterns").map((p, i) => objectIn(p, `pattern ${i}`));

test("a definition with a field the schema does not know is refused, with the field named; the other body of law is still served", async () => {
  assert.match(await withHuertosRefused((d) => (provisionOf(d).colour = "verde")), /"provision\.colour" is a field the schema does not know\./u);
  assert.match(
    await withHuertosRefused((d) => (patternsOf(d)[0].groups = ["numbers"])),
    /"crossReferences\.patterns\[0\]\.groups" is a field the schema does not know\./u,
  );
  // A field that belongs to one kind of pattern is unknown on another.
  assert.match(await withHuertosRefused((d) => (patternsOf(d)[0].level = 1)), /"crossReferences\.patterns\[0\]\.level" is a field the schema does not know\./u);
});

test("a definition with a value of the wrong kind is refused, with the field named", async () => {
  assert.match(
    await withHuertosRefused((d) => (objectIn(listIn(d.structure, "structure")[1], "a level").number = 7)),
    /"structure\[1\]\.number" must be text, but it is the number 7\./u,
  );
  assert.match(await withHuertosRefused((d) => (d.citedAs = "Ley de Huertos Comunitarios")), /"citedAs" must be a list/u);
  assert.match(await withHuertosRefused((d) => (d.paragraphs = { startsAt: "sangría" })), /"paragraphs\.startsAt" must be one of "blank line", "indent"/u);
  assert.match(
    await withHuertosRefused((d) => (d.paragraphs = { startsAt: "blank line", headingNamesRunOn: "sí" })),
    /"paragraphs\.headingNamesRunOn" must be true or false, but it is the text "sí"\./u,
  );
  assert.match(await withHuertosRefused((d) => delete d.sentenceEnd), /"sentenceEnd" is missing\./u);
  // The build divides an indent by the indent step, so a step of 0 is refused.
  assert.match(
    await withHuertosRefused((d) => (d.paragraphs = { startsAt: "indent", headingNameIndent: 0, paragraphIndent: 10, indentStep: 0, indentTolerance: 1 })),
    /"paragraphs\.indentStep" must be a whole number above 0, but it is the number 0\./u,
  );
  // A base text is in the language its body of law is officially enacted in: Spanish or English (issue #152).
  assert.match(await withHuertosRefused((d) => (objectIn(d.baseText, "baseText").language = "fr")), /"baseText\.language" must be one of "es", "en", but it is the text "fr"\./u);
});

test("the heading forms' new fields and declarations are refused, with the field named, when unknown or of the wrong kind (issue #195)", async () => {
  const level = (d: JsonObject) => objectIn(listIn(d.structure, "structure")[1], "a level");
  assert.match(await withHuertosRefused((d) => (provisionOf(d).spaceBeforeName = "sometimes")), /"provision\.spaceBeforeName" must be one of "required", "optional", but it is the text "sometimes"\./u);
  assert.match(await withHuertosRefused((d) => (provisionOf(d).word = [])), /"provision\.word" is an empty list/u);
  assert.match(await withHuertosRefused((d) => (provisionOf(d).word = 7)), /"provision\.word" must be text or a list of texts/u);
  assert.match(await withHuertosRefused((d) => (provisionOf(d).separator = ["", "."])), /"provision\.separator" lists an empty separator/u);
  assert.match(await withHuertosRefused((d) => (provisionOf(d).separator = [".", 1])), /"provision\.separator\[1\]" must be text/u);
  assert.match(await withHuertosRefused((d) => (provisionOf(d).mayStandAlone = true)), /"provision\.mayStandAlone" is a field the schema does not know\./u);
  assert.match(await withHuertosRefused((d) => (level(d).unnumbered = "TÍTULO PRELIMINAR")), /"structure\[1\]\.unnumbered" must be a list/u);
  assert.match(await withHuertosRefused((d) => (level(d).mayStandAlone = "sí")), /"structure\[1\]\.mayStandAlone" must be true or false/u);
  assert.match(await withHuertosRefused((d) => (level(d).nameRunsOn = { lines: 0 })), /"structure\[1\]\.nameRunsOn\.lines" must be at least 1\./u);
  assert.match(await withHuertosRefused((d) => (level(d).nameRunsOn = { lines: 2, upTo: 3 })), /"structure\[1\]\.nameRunsOn\.upTo" is a field the schema does not know\./u);
  assert.match(await withHuertosRefused((d) => (d.notHeadings = [{ page: 1 }])), /"notHeadings\[0\]\.printed" is missing\./u);
  assert.match(await withHuertosRefused((d) => (d.notHeadings = [{ page: 1, printed: "x", line: 3 }])), /"notHeadings\[0\]\.line" is a field the schema does not know\./u);
  assert.match(await withHuertosRefused((d) => (d.emptyUnits = [{ level: "Capítulo", number: 2 }])), /"emptyUnits\[0\]\.number" must be text/u);
  assert.match(await withHuertosRefused((d) => (d.notHeadings = [{ page: 1, printed: "" }])), /"notHeadings\[0\]\.printed" is empty/u);
  // The same for every declaration found by its words on a page.
  assert.match(await withHuertosRefused((d) => (d.spacingFixes = [{ page: 1, printed: "", reads: "" }])), /"spacingFixes\[0\]\.printed" is empty/u);
  assert.match(await withHuertosRefused((d) => (d.footnoteMarkers = [{ page: 1, printed: "", marker: "1" }])), /"footnoteMarkers\[0\]\.printed" is empty/u);
});

test("a set-aside rule's \"until\" is refused, with the field named, when of the wrong kind, with \"line\", or with neither \"from\" nor \"pages\" (issue #195)", async () => {
  assert.match(await withHuertosRefused((d) => (d.exclusions = [{ name: "Notas", from: "^Nota$", until: 7 }])), /"exclusions\[0\]\.until" must be text, but it is the number 7\./u);
  assert.match(await withHuertosRefused((d) => (d.exclusions = [{ name: "Notas", line: "^Nota$", until: "^Fin$" }])), /"exclusions\[0\]\.until" ends a range, which starts at "from" or at the first line of "pages"; give it with one of those and never with "line"\./u);
  assert.match(await withHuertosRefused((d) => (d.compilersNotes = [{ name: "Notas", until: "^Fin$" }])), /"compilersNotes\[0\]\.until" ends a range/u);
  assert.match(await withHuertosRefused((d) => (d.frontMatter = [{ name: "Notas", from: "^Nota$", untill: "^Fin$" }])), /"frontMatter\[0\]\.untill" is a field the schema does not know\./u);
});

test("lineEndHyphens refuses unknown fields, values of the wrong kind and a pair declared twice, with the field named (issue #195)", async () => {
  assert.match(await withHuertosRefused((d) => (d.lineEndHyphens = { keep: [], join: [] })), /"lineEndHyphens\.join" is a field the schema does not know\./u);
  assert.match(await withHuertosRefused((d) => (d.lineEndHyphens = ["pro-ceedings"])), /"lineEndHyphens" must be an object, but it is a list\./u);
  assert.match(await withHuertosRefused((d) => (d.lineEndHyphens = { drop: "pro-ceedings" })), /"lineEndHyphens\.drop" must be a list/u);
  assert.match(await withHuertosRefused((d) => (d.lineEndHyphens = { drop: [7] })), /"lineEndHyphens\.drop\[0\]" must be text, but it is the number 7\./u);
  assert.match(
    await withHuertosRefused((d) => (d.lineEndHyphens = { keep: ["proceedings"] })),
    /"lineEndHyphens\.keep\[0\]" must be two words joined by a hyphen, as "pro-ceedings", but it is the text "proceedings"\./u,
  );
  assert.match(await withHuertosRefused((d) => (d.lineEndHyphens = { keep: ["pro-"] })), /"lineEndHyphens\.keep\[0\]" must be two words joined by a hyphen/u);
  assert.match(
    await withHuertosRefused((d) => (d.lineEndHyphens = { keep: ["Third-party"], drop: ["third-party"] })),
    /"lineEndHyphens\.drop" declares "third-party" a second time; declare each pair once, under "keep" or "drop"\./u,
  );
});

test("paragraphs that start at a position refuse unknown fields and values of the wrong kind, with the field named (issue #195)", async () => {
  const position = { startsAt: "position", leftEdge: 150, tolerance: 2, headingNameIndent: 100, paragraphIndent: 10, indentStep: 20, laterLines: "at the left edge" };
  assert.match(await withHuertosRefused((d) => (d.paragraphs = { ...position, indentTolerance: 1 })), /"paragraphs\.indentTolerance" is a field the schema does not know\./u);
  assert.match(await withHuertosRefused((d) => (d.paragraphs = { ...position, leftEdge: "150" })), /"paragraphs\.leftEdge" must be a whole number/u);
  assert.match(await withHuertosRefused((d) => {
      const { laterLines: _, ...withoutLaterLines } = position;
      d.paragraphs = withoutLaterLines;
    }), /"paragraphs\.laterLines" is missing\./u);
  assert.match(await withHuertosRefused((d) => (d.paragraphs = { ...position, laterLines: "cut in" })), /"paragraphs\.laterLines" must be "at the left edge" or an object with "leftOfFirstLineBy"/u);
  assert.match(await withHuertosRefused((d) => (d.paragraphs = { ...position, laterLines: { leftOfFirstLineBy: 10, by: 2 } })), /"paragraphs\.laterLines\.by" is a field the schema does not know\./u);
  assert.match(await withHuertosRefused((d) => (d.paragraphs = { ...position, laterLines: { leftOfFirstLineBy: -1 } })), /"paragraphs\.laterLines\.leftOfFirstLineBy" must be a whole number/u);
  assert.match(
    await withHuertosRefused((d) => (d.paragraphs = { ...position, laterLines: { leftOfFirstLineBy: 10 }, hangingIncisos: { hang: 20 } })),
    /"paragraphs\.hangingIncisos" must be absent when "laterLines" is "leftOfFirstLineBy"/u,
  );
});

test("a definition with a pattern that does not compile is refused, with the field named", async () => {
  assert.match(
    await withHuertosRefused((d) => (patternsOf(d)[0].pattern = "\\bArtículos?\\s+(?<numbers>\\d+")),
    /"crossReferences\.patterns\[0\]\.pattern" is a pattern that does not compile: /u,
  );
  // Compiled with the build's flags, an escape that is no escape does not compile.
  assert.match(await withHuertosRefused((d) => (provisionOf(d).number = "\\d+\\-[A-Z]")), /"provision\.number" is a pattern that does not compile: /u);
});

test("a definition that uses a pattern piece it does not name is refused, with the field named", async () => {
  assert.match(
    await withHuertosRefused((d) => (provisionOf(d).number = "{{NUMERO}}")),
    /"provision\.number" uses the pattern piece "\{\{NUMERO\}\}", which patternPieces does not name\./u,
  );
  assert.match(
    await withHuertosRefused((d) => {
      d.patternPieces = { A: "{{B}}", B: "{{A}}" };
      provisionOf(d).number = "{{A}}";
    }),
    /"provision\.number" uses the pattern piece "\{\{A\}\}", which uses itself/u,
  );
});

test("a definition that gives a field twice is refused, with the field named: a reader of the file would see one value and the build use another", async () => {
  const library = await copyOfFixture();
  await rewriteDefinition(library, "huertos", (text) => text.replace('"citedAs":', '"title": "Otra ley",\n  "citedAs":'));
  assert.match(await problemOfRefused(library), /"title" is given twice\./u);
});

test("a definition that is not JSON is refused", async () => {
  const library = await copyOfFixture();
  await rewriteDefinition(library, "huertos", (text) => text.replace(/\}\s*$/u, ""));
  assert.match(await problemOfRefused(library), /it is not JSON/u);
});

test("a definition cannot set a pattern's flags: not after slashes, not inside the pattern, not in a field of its own", async () => {
  assert.match(
    await withHuertosRefused((d) => (objectIn(listIn(d.frontMatter, "frontMatter")[0], "the rule").from = "/^EXPOSICIÓN DE MOTIVOS$/iu")),
    /"frontMatter\[0\]\.from" is written between slashes[^]*The build sets the flags\./u,
  );
  assert.match(
    await withHuertosRefused((d) => (patternsOf(d)[0].pattern = "\\b(?i:artículos?)\\s+(?<numbers>\\d+(?:-[A-Z])?)")),
    /"crossReferences\.patterns\[0\]\.pattern" sets flags inside the pattern, with "\(\?i:"/u,
  );
  assert.match(await withHuertosRefused((d) => (objectIn(d.secondCite, "secondCite").flags = "i")), /"secondCite\.flags" is a field the schema does not know\./u);
});

test("a piece named once and used in two patterns is put into both, and may use another piece: the Library is the same as with the pattern written out", async () => {
  const library = await copyOfFixture();
  await changeDefinition(library, "huertos", (d) => {
    d.patternPieces = { DIGITS: "\\d+", NUMBER: { pattern: "{{DIGITS}}(?:-[A-Z])?", note: "An article's number: 4, 4-A." } };
    assert.equal(provisionOf(d).number, "\\d+(?:-[A-Z])?");
    provisionOf(d).number = "{{NUMBER}}";
    const pattern = patternsOf(d)[0];
    const written = String(pattern.pattern);
    pattern.pattern = written.replaceAll("\\d+(?:-[A-Z])?", "{{NUMBER}}");
    assert.equal(written.split("\\d+(?:-[A-Z])?").length, 3, "the pattern writes the number twice");
  });
  assert.deepEqual(await filesWritten(await buildLibrary(library, { now: REPORT_DAY })), await filesWritten(await buildLibrary(FIXTURE_LIBRARY, { now: REPORT_DAY })));
});

test("a note field changes nothing the build does", async () => {
  const library = await copyOfFixture();
  // A note on every object of both definitions, one of them a list of lines, and some that look like patterns or pieces.
  const noted = (value: Json, depth: number): void => {
    if (Array.isArray(value)) value.forEach((v) => noted(v, depth + 1));
    else if (typeof value === "object" && value !== null) {
      for (const v of Object.values(value)) noted(v, depth + 1);
      value.note = depth % 2 === 0 ? "Una nota: {{ITEM}} (?i:x) /^\\d+$/u" : ["Una nota", "de dos líneas."];
    }
  };
  for (const shortName of ["huertos", "riego"]) await changeDefinition(library, shortName, (d) => noted(d, 0));
  assert.deepEqual(await filesWritten(await buildLibrary(library, { now: REPORT_DAY })), await filesWritten(await buildLibrary(FIXTURE_LIBRARY, { now: REPORT_DAY })));
});

test("a body of law's folder with no definition serves nothing and says so; every other body of law is still built", async () => {
  const library = await copyOfFixture();
  await mkdir(join(library, "bodies", "vacio"));
  const { library: built, checkReport } = await buildLibrary(library);
  assert.deepEqual(built.bodiesOfLaw.map((body) => body.shortName), ["huertos", "riego"]);
  assert.equal(checkReport.bodiesOfLaw.find((r) => r.shortName === "vacio")?.problem, "There is no definition.json in its folder.");
});

test("a definition the schema takes but the build's own checks do not is refused as one the schema refuses: no text of it, and the other body of law still served", async () => {
  // Codex review of #85, round 1: a second cite's pattern with neither of its parts, and a list of written styles left
  // empty, passed the schema and then stopped the whole build, the other body of law and the Rules with it.
  assert.match(await withHuertosRefused((d) => (objectIn(d.secondCite, "secondCite").pattern = "[0-9]+")), /declares a second cite whose pattern names no part "title"/u);
  assert.match(await withHuertosRefused((d) => (objectIn(d.secondCite, "secondCite").styles = [])), /declares a second cite with no written style/u);
  assert.match(await withHuertosRefused((d) => (d.shortName = "otra")), /names the body of law "otra"; its folder must have the same name/u);
});

test("a pattern that compiles alone but not where the build puts it is refused, with the field named; the other body of law is still served", async () => {
  // Codex review of #85, round 2: a number pattern naming its own "number" group compiled alone, then stopped the
  // whole build where the build wraps it in a group of that name.
  assert.match(
    await withHuertosRefused((d) => (provisionOf(d).number = "(?<number>\\d+(?:-[A-Z])?)")),
    /"provision\.number" is a pattern that does not compile where the build puts it: /u,
  );
  assert.match(
    await withHuertosRefused((d) => (objectIn(listIn(d.structure, "structure")[0], "a level").number = "(?<name>[IVXLC]+)")),
    /"structure\[0\]\.number" is a pattern that does not compile where the build puts it: /u,
  );
});

// Issue #86: no definition is ever run (ADR 0007).
const SET_ASIDE = DEFINITION_TS_SET_ASIDE;

/** The fixture's definition of a body of law, parsed. */
async function fixtureDefinition(shortName: string): Promise<JsonObject> {
  return objectIn(JSON.parse(await readFile(definitionPath(FIXTURE_LIBRARY, shortName), "utf8")), "the definition");
}

test("a definition.ts beside a definition.json is never loaded: the body of law is built from its definition.json, and the check report says the definition.ts was set aside", async () => {
  const library = await copyOfFixture();
  await leaveDefinitionTs(library, "huertos", await fixtureDefinition("huertos"));
  const build = await buildLibrary(library, { now: REPORT_DAY });
  await assert.rejects(access(join(library, "bodies", "huertos", RAN_MARKER)), "nothing ran the definition.ts");

  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos");
  assert.equal(report?.problem, undefined, "huertos is built");
  assert.equal(report?.definitionSetAside, SET_ASIDE);
  assert.equal(build.checkReport.bodiesOfLaw.find((r) => r.shortName === "riego")?.definitionSetAside, undefined, "riego has no definition.ts");

  // The Library is the one its definition.json gives; the check report says, under huertos, what was set aside.
  const written = await filesWritten(build);
  const without = await filesWritten(await buildLibrary(FIXTURE_LIBRARY, { now: REPORT_DAY }));
  assert.deepEqual([...written.keys()], [...without.keys()]);
  for (const [file, contents] of without) {
    if (file === CHECK_REPORT_FILE) {
      const heading = "## huertos: texto.txt\n\n";
      assert.ok(contents.includes(heading));
      assert.equal(written.get(file), contents.replace(heading, `${heading}${SET_ASIDE}\n\n`));
    } else {
      assert.equal(written.get(file), contents, `${file} is the one huertos' definition.json gives`);
    }
  }
});

test("a body of law with only a definition.ts serves no text, says why and that the definition.ts was set aside, and never loads it; every other body of law is still served", async () => {
  const library = await copyOfFixture();
  const definition = await fixtureDefinition("huertos");
  await rm(definitionPath(library, "huertos"));
  await leaveDefinitionTs(library, "huertos", definition);

  const { library: built, checkReport } = await buildLibrary(library);
  assert.deepEqual(built.bodiesOfLaw.map((body) => body.shortName), ["riego"], "no text of huertos is served, and riego still is");
  const report = checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos");
  assert.equal(report?.problem, ONLY_DEFINITION_TS);
  assert.equal(report?.definitionSetAside, SET_ASIDE);

  // Nor does the register command load it.
  const forRegister = await readBodyOfLawForRegister(library, "huertos");
  assert.equal(forRegister.kind, "problem");
  assert.ok((forRegister.kind === "problem" ? forRegister.problem : "").endsWith(ONLY_DEFINITION_TS), forRegister.kind === "problem" ? forRegister.problem : "");
  await assert.rejects(access(join(library, "bodies", "huertos", RAN_MARKER)), "nothing ran the definition.ts");
});
