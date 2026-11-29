// Test place one: a definition's cross-reference patterns that read a second
// cite are tested against the written styles that definition declares
// (issue #116). A pattern is refused, with the phrase it fails on named, when
// it misses a declared style or a spacing the cite matcher forgives, when it
// takes a cite out of a number that runs on at either end, or when what it
// takes is not the cite written there. The stand-in patterns are given to
// huertos, which declares the L.P.R.A. cite in three written styles. Riego,
// whose pattern names huertos' cites, declares no second cite of its own: its
// pattern is tested against huertos' styles (test place two, issue #122).

import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFile } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary } from "../../src/library/build.ts";
import { assertRefused, changeDefinition, listIn, objectIn } from "../fixtures/definition-file.ts";
import { copyOfFixtureWithCiteReference, copyOfFixtureWithCites } from "../fixtures/huertos-cites.ts";

const NAME = "An article of this Ley by its L.P.R.A. cite";

// The pieces of the stand-in patterns, as a definition writes them.
/** Nothing that runs into a title: no letter or digit, and no "." or "-" joined to one. */
const START = String.raw`(?<![\p{L}\p{N}]|[\p{L}\p{N}][.-])`;
/** Nothing that runs on from a section: no letter or digit, and no "." or "-" joined to one. */
const END = String.raw`(?![\p{L}\p{N}]|[.-][\p{L}\p{N}])`;
/** The words of each written style huertos declares, with any spacing between their characters. */
const EACH_STYLE = String.raw`(?:L\s*\.\s*P\s*\.\s*R\s*\.\s*A\s*\.\s*(?:§|s\s*e\s*c\s*\.)|L\s*P\s*R\s*A\s*s\s*e\s*c\s*\.)`;

/** A pattern that reads a cite in each written style huertos declares, guarded at both ends. */
const SOUND = `${START}(?<cite>\\d+\\s*${EACH_STYLE}\\s*\\d+[a-z]?)${END}`;

/** Examples in each written style huertos declares. */
const IN_EACH_STYLE = ["99 L.P.R.A. § 103", "99 L.P.R.A. sec. 103", "99 LPRA sec. 103"];

/** A copy of the fixture with huertos' cites, whose huertos definition adds a pattern that reads a second cite, with these examples. */
async function huertosReading(pattern: string, examples: (string | { phrase: string; cite: string })[] = IN_EACH_STYLE, change?: (text: string) => string): Promise<string> {
  const library = await copyOfFixtureWithCites(change);
  await changeDefinition(library, "huertos", (definition) => {
    const patterns = listIn(objectIn(definition.crossReferences, "crossReferences").patterns, "patterns");
    const written = examples.map((e) => (typeof e === "string" ? { phrase: e, names: [e] } : { phrase: e.phrase, names: [e.cite] }));
    patterns.push({ name: NAME, reads: "second cite", pattern, examples: written });
  });
  return library;
}

/** The words of the problem as the check report gives it, for a pattern of huertos. */
function refusedFor(problem: string): RegExp {
  return new RegExp(`The definition of huertos: the cross-reference pattern "${NAME}" ${problem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u");
}

test("a pattern that reads only some of the written styles its definition declares is refused, naming the pattern and the first style it misses", async () => {
  const onlyTheCompilations = `${START}(?<cite>\\d+\\s*L\\s*\\.\\s*P\\s*\\.\\s*R\\s*\\.\\s*A\\s*\\.\\s*§\\s*\\d+[a-z]?)${END}`;
  assertRefused(
    await buildLibrary(await huertosReading(onlyTheCompilations, ["99 L.P.R.A. § 103"])),
    "huertos",
    refusedFor(`does not read "99 L.P.R.A. sec. 103" as a whole cite: it is its example's cite, "99 L.P.R.A. § 103", in the written style "{title} L.P.R.A. sec. {section}".`),
  );
  const withoutTheJudiciarys = `${START}(?<cite>\\d+\\s*L\\s*\\.\\s*P\\s*\\.\\s*R\\s*\\.\\s*A\\s*\\.\\s*(?:§|s\\s*e\\s*c\\s*\\.)\\s*\\d+[a-z]?)${END}`;
  assertRefused(
    await buildLibrary(await huertosReading(withoutTheJudiciarys, ["99 L.P.R.A. § 103", "99 L.P.R.A. sec. 103"])),
    "huertos",
    refusedFor(`does not read "99 LPRA sec. 103" as a whole cite: it is its example's cite, "99 L.P.R.A. § 103", in the written style "{title} LPRA sec. {section}".`),
  );
});

test("a pattern that misses a spacing the cite matcher forgives is refused, naming the phrase", async () => {
  // Single spaces only, where the declared styles put them: "99L.P.R.A.§103" is missed.
  const singleSpaces = String.raw`${START}(?<cite>\d+ (?:L\.P\.R\.A\. (?:§|sec\.)|LPRA sec\.) \d+[a-z]?)${END}`;
  assertRefused(
    await buildLibrary(await huertosReading(singleSpaces)),
    "huertos",
    refusedFor(`does not read "99L.P.R.A.§103" as a whole cite: it is its example's cite, "99 L.P.R.A. § 103", in the written style "{title} L.P.R.A. § {section}" with other spacing, which the cite matcher forgives.`),
  );
  // Spaces between any two characters, but no other kind of space: a tab, a no-break space or a line break is missed.
  const spacesOnly = SOUND.replaceAll(String.raw`\s*`, " *");
  assertRefused(
    await buildLibrary(await huertosReading(spacesOnly)),
    "huertos",
    refusedFor(`does not read "99 \\t\\u00a0\\nL \\t\\u00a0\\n. \\t\\u00a0\\nP \\t\\u00a0\\n. \\t\\u00a0\\nR \\t\\u00a0\\n. \\t\\u00a0\\nA \\t\\u00a0\\n. \\t\\u00a0\\n§ \\t\\u00a0\\n103" as a whole cite`),
  );
  // Spaces, tabs and no-break spaces, but no line break: a line break is missed.
  const noLineBreak = SOUND.replaceAll(String.raw`\s*`, "[ \\t\\u00a0]*");
  assertRefused(await buildLibrary(await huertosReading(noLineBreak)), "huertos", refusedFor(`does not read "99 \\t\\u00a0\\nL`));
  // The same spacing on both sides of "§" or "sec.": a space taken out on one side only is missed.
  const sameOnBothSides = String.raw`${START}(?<cite>\d+\s*(?:L\s*\.\s*P\s*\.\s*R\s*\.\s*A\s*\.(?<gap>\s*)(?:§|s\s*e\s*c\s*\.)\k<gap>|L\s*P\s*R\s*A\s*s\s*e\s*c\s*\.\s*)\d+[a-z]?)${END}`;
  assertRefused(
    await buildLibrary(await huertosReading(sameOnBothSides)),
    "huertos",
    refusedFor(`does not read "99 L.P.R.A.§ 103" as a whole cite: it is its example's cite, "99 L.P.R.A. § 103", in the written style "{title} L.P.R.A. § {section}" with other spacing, which the cite matcher forgives.`),
  );
  // At most one space in each place: a run of spaces is missed.
  const oneSpaceAtMost = SOUND.replaceAll(String.raw`\s*`, String.raw`\s?`);
  assertRefused(await buildLibrary(await huertosReading(oneSpaceAtMost)), "huertos", refusedFor(`does not read "99 \\t\\u00a0\\nL`));
});

test("a pattern that takes a cite from a title that runs on, as 1.99, is refused, naming the phrase", async () => {
  // As riego's pattern was before issue #122: a word boundary lets "99" of "1.99" start a cite.
  const boundaryOnly = `\\b(?<cite>\\d+\\s*${EACH_STYLE}\\s*\\d+[a-z]?)${END}`;
  assertRefused(
    await buildLibrary(await huertosReading(boundaryOnly)),
    "huertos",
    refusedFor(`takes "99 L.P.R.A. § 103" as a cite from "1.99 L.P.R.A. § 103", where it stops short of a number: a pattern that reads a number checks both of its ends.`),
  );
  // Guarded against a letter or digit only: "1-99" is still taken.
  const lettersAndDigitsOnly = `(?<![\\p{L}\\p{N}]|[\\p{L}\\p{N}]\\.)(?<cite>\\d+\\s*${EACH_STYLE}\\s*\\d+[a-z]?)${END}`;
  assertRefused(await buildLibrary(await huertosReading(lettersAndDigitsOnly)), "huertos", refusedFor(`takes "99 L.P.R.A. § 103" as a cite from "1-99 L.P.R.A. § 103", where`));
  // Guarded against capital letters only: "a99" is still taken.
  const capitalsOnly = `(?<![A-Z0-9]|[\\p{L}\\p{N}][.-])(?<cite>\\d+\\s*${EACH_STYLE}\\s*\\d+[a-z]?)${END}`;
  assertRefused(await buildLibrary(await huertosReading(capitalsOnly)), "huertos", refusedFor(`takes "99 L.P.R.A. § 103" as a cite from "a99 L.P.R.A. § 103", where`));
});

test("a pattern that takes a cite from a section that runs on, as 103A, 103.1 or 103-1, is refused, naming the phrase", async () => {
  const ending = (end: string) => `${START}(?<cite>\\d+\\s*${EACH_STYLE}\\s*\\d+[a-z]?)${end}`;
  for (const [end, phrase] of [
    ["", "99 L.P.R.A. § 103A"],
    [String.raw`(?![\p{L}\p{N}])`, "99 L.P.R.A. § 103.1"],
    [String.raw`(?![\p{L}\p{N}]|\.[\p{L}\p{N}])`, "99 L.P.R.A. § 103-1"],
  ]) {
    assertRefused(
      await buildLibrary(await huertosReading(ending(end))),
      "huertos",
      refusedFor(`takes "99 L.P.R.A. § 103" as a cite from "${phrase}", where it stops short of a number: a pattern that reads a number checks both of its ends.`),
    );
  }
});

test("a number joined to a lowercase letter by a dot or a hyphen runs on too, at either end", async () => {
  const guardedAgainstCapitals = `${START}(?<cite>\\d+\\s*${EACH_STYLE}\\s*\\d+[a-z]?)(?![\\p{L}\\p{N}]|[.-][A-Z0-9])`;
  assertRefused(await buildLibrary(await huertosReading(guardedAgainstCapitals)), "huertos", refusedFor(`takes "99 L.P.R.A. § 103" as a cite from "99 L.P.R.A. § 103.a", where`));
  const startGuardedAgainstCapitals = `(?<![\\p{L}\\p{N}]|[A-Z0-9][.-])(?<cite>\\d+\\s*${EACH_STYLE}\\s*\\d+[a-z]?)${END}`;
  assertRefused(await buildLibrary(await huertosReading(startGuardedAgainstCapitals)), "huertos", refusedFor(`takes "99 L.P.R.A. § 103" as a cite from "a.99 L.P.R.A. § 103", where`));
});

test("a sound pattern for a long written style passes: no spacing is tried that makes the cite longer than the cite matcher reads", async () => {
  const style = "{title} Leyes de Puerto Rico Anotadas, edición revisada {section}";
  const words = "Leyes de Puerto Rico Anotadas, edición revisada";
  const wordsPattern = [...words.replace(/\s+/gu, "")].join(String.raw`\s*`);
  const library = await huertosReading(`${START}(?<cite>\\d+\\s*${wordsPattern}\\s*\\d+[a-z]?)${END}`, [`99 ${words} 103`]);
  await changeDefinition(library, "huertos", (definition) => {
    objectIn(definition.secondCite, "secondCite").styles = [style];
  });
  const { checkReport } = await buildLibrary(library);
  assert.equal(checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem, undefined);
});

test("near the length the cite matcher reads, a pattern for plain spaces only is still refused: a tab put for one space is tried", async () => {
  // As the style writes it, the cite is 199 characters long; any run of four spaces in it would make it too long to read.
  const words = "A".repeat(192);
  // Plain spaces, any number of them, between any two characters.
  const library = await huertosReading(`${START}(?<cite>\\d+ *${[...words].join(" *")} *\\d+[a-z]?)${END}`, [`99 ${words} 103`]);
  await changeDefinition(library, "huertos", (definition) => {
    objectIn(definition.secondCite, "secondCite").styles = [`{title} ${words} {section}`];
  });
  assertRefused(await buildLibrary(library), "huertos", new RegExp(`does not read "99\\\\t${words} 103" as a whole cite`, "u"));
});

test("a pattern that takes more than the cite, as a sentence's period, is refused: the cite matcher does not read what it takes as the cite written there", async () => {
  const withThePeriod = `${START}(?<cite>\\d+\\s*${EACH_STYLE}\\s*\\d+[a-z]?\\.?)${END}`;
  assertRefused(
    await buildLibrary(await huertosReading(withThePeriod)),
    "huertos",
    refusedFor(`takes "99 L.P.R.A. § 103." as a cite from "99 L.P.R.A. § 103.", which the cite matcher does not read as title 99, section 103, the cite written there.`),
  );
});

test("a pattern that takes a sentence's period into the cite is refused, though its example has words after the cite", async () => {
  const withThePeriodAndWords = `${START}(?<cite>\\d+\\s*${EACH_STYLE}\\s*\\d+[a-z]?\\.?)${END}(?:\\s+según\\s+la\\s+ley)?`;
  assertRefused(
    await buildLibrary(await huertosReading(withThePeriodAndWords, [{ phrase: "99 L.P.R.A. sec. 103 según la ley", cite: "99 L.P.R.A. sec. 103" }])),
    "huertos",
    refusedFor(`takes "99 L.P.R.A. § 103." as a cite from "99 L.P.R.A. § 103. según la ley", which the cite matcher does not read as title 99, section 103, the cite written there.`),
  );
});

test("a sound pattern that needs words after the cite passes, though those words do not follow a sentence's period", async () => {
  const withWordsAfter = `${START}(?<cite>\\d+\\s*${EACH_STYLE}\\s*\\d+[a-z]?)${END}\\s+según\\s+la\\s+ley`;
  const { checkReport } = await buildLibrary(await huertosReading(withWordsAfter, [{ phrase: "99 L.P.R.A. sec. 103 según la ley", cite: "99 L.P.R.A. sec. 103" }]));
  assert.equal(checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem, undefined);
});

test("a pattern whose example names a cite in no written style its definition declares is refused", async () => {
  const twoSections = `${START}(?<cite>\\d+\\s*L\\.P\\.R\\.A\\.\\s*§§\\s*\\d+)${END}`;
  assertRefused(
    await buildLibrary(await huertosReading(twoSections, ["99 L.P.R.A. §§ 103"])),
    "huertos",
    refusedFor(`names a provision by its second cite, but its example's cite, "99 L.P.R.A. §§ 103", is written in no style the definition declares.`),
  );
});

test("a sound pattern passes, and a cite at a sentence's end, before its period, still links", async () => {
  const library = await huertosReading(SOUND, IN_EACH_STYLE, (text) =>
    text.replace("cuando el huerto quede abandonado por más de seis meses.\n", "cuando el huerto quede abandonado por más de seis meses, según el 99 L.P.R.A. sec. 103.\n"),
  );
  const { library: built, checkReport } = await buildLibrary(library);
  assert.equal(checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem, undefined);
  const huertos6 = built.bodiesOfLaw.find((b) => b.shortName === "huertos")?.provisions.find((p) => p.address.number === "6");
  assert.deepEqual(
    huertos6?.crossReferences.map((r) => ({ words: r.words, kind: r.kind, targets: r.kind === "refers" ? r.targets.map((t) => t.address) : [] })),
    [{ words: "99 L.P.R.A. sec. 103", kind: "refers", targets: [{ bodyOfLaw: "huertos", number: "3" }] }],
  );
});

test("the fixture definitions as they stand pass: riego's pattern, which names huertos' cites, reads them as huertos' written styles do", async () => {
  const { library, checkReport } = await buildLibrary(await copyOfFixtureWithCiteReference());
  for (const shortName of ["huertos", "riego"]) {
    assert.equal(checkReport.bodiesOfLaw.find((r) => r.shortName === shortName)?.problem, undefined, shortName);
    assert.ok(library.bodiesOfLaw.some((b) => b.shortName === shortName), `${shortName} is served`);
  }
});

// Test place two: a pattern in a definition that declares no second cite of
// its own names another body's cites, as riego's names huertos' (issue #122).
// It is tested against the written styles of the body whose styles read its
// example's cite, once every definition is known; one that fails is refused,
// and riego alone is set aside.

const RIEGO_NAME = "An article of the Ley de Huertos by its L.P.R.A. cite";

/** A copy of the fixture with huertos' cites, whose riego definition reads huertos' cites with this pattern, and these examples where given. */
async function riegoReading(pattern: string, examples?: string[]): Promise<string> {
  const library = await copyOfFixtureWithCiteReference();
  await changeDefinition(library, "riego", (definition) => {
    const patterns = listIn(objectIn(definition.crossReferences, "crossReferences").patterns, "patterns");
    const reading = patterns.map((p) => objectIn(p, "pattern")).find((p) => p.name === RIEGO_NAME);
    assert.ok(reading, `riego has the pattern "${RIEGO_NAME}"`);
    reading.pattern = pattern;
    if (examples) reading.examples = examples.map((e) => ({ phrase: e, names: [e] }));
  });
  return library;
}

/** The words of the problem as the check report gives it, for riego's pattern. */
function riegoRefusedFor(problem: string): RegExp {
  return new RegExp(`The definition of riego: the cross-reference pattern "${RIEGO_NAME}" ${problem.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u");
}

test("a pattern that names another body's cites and takes a cite from a title that runs on, as 1.99, is refused, naming the phrase, and huertos is still served", async () => {
  // As riego's pattern was before issue #122: a word boundary lets "99" of "1.99" start a cite.
  const boundaryOnly = `\\b(?<cite>\\d+\\s*${EACH_STYLE}\\s*\\d+[a-z]?)${END}`;
  assertRefused(
    await buildLibrary(await riegoReading(boundaryOnly)),
    "riego",
    riegoRefusedFor(`takes "99 L.P.R.A. § 103" as a cite from "1.99 L.P.R.A. § 103", where it stops short of a number: a pattern that reads a number checks both of its ends.`),
  );
});

test("a pattern that names another body's cites and misses one of that body's written styles is refused, naming the style as huertos'", async () => {
  // Reads the compilation's and the Rules' styles, as huertos declares them, but not the Judiciary's.
  const withoutTheJudiciarys = `${START}(?<cite>\\d+\\s*L\\s*\\.\\s*P\\s*\\.\\s*R\\s*\\.\\s*A\\s*\\.\\s*(?:§|s\\s*e\\s*c\\s*\\.)\\s*\\d+[a-z]?)${END}`;
  assertRefused(
    await buildLibrary(await riegoReading(withoutTheJudiciarys, ["99 L.P.R.A. § 103"])),
    "riego",
    riegoRefusedFor(`does not read "99 LPRA sec. 103" as a whole cite: it is its example's cite, "99 L.P.R.A. § 103", in the written style "{title} LPRA sec. {section}" of huertos.`),
  );
});

test("a sound pattern that names another body's cites passes, and the cite it names links", async () => {
  const { library, checkReport } = await buildLibrary(await riegoReading(SOUND));
  for (const shortName of ["huertos", "riego"]) assert.equal(checkReport.bodiesOfLaw.find((r) => r.shortName === shortName)?.problem, undefined, shortName);
  const norma1 = library.bodiesOfLaw.find((b) => b.shortName === "riego")?.provisions.find((p) => p.address.number === "1");
  assert.deepEqual(
    norma1?.crossReferences.map((r) => ({ words: r.words, targets: r.kind === "refers" ? r.targets.map((t) => t.address) : [] })),
    [{ words: "99 L.P.R.A. sec. 103", targets: [{ bodyOfLaw: "huertos", number: "3" }] }],
  );
});

test("a riego whose base text does not verify and whose pattern fails is refused for both, and huertos is still served", async () => {
  // As riego's pattern was before issue #122, with riego's text changed after it was signed.
  const library = await riegoReading(`\\b(?<cite>\\d+\\s*${EACH_STYLE}\\s*\\d+[a-z]?)${END}`);
  await appendFile(join(library, "bodies", "riego", "texto.txt"), "Una línea añadida.\n");
  const { library: built, checkReport } = await buildLibrary(library);
  assert.deepEqual(built.bodiesOfLaw.map((b) => b.shortName), ["huertos"]);
  assert.match(checkReport.bodiesOfLaw.find((r) => r.shortName === "riego")?.problem ?? "", stripped(`definition.json is refused: The definition of riego: the cross-reference pattern "${RIEGO_NAME}" takes "99 L.P.R.A. § 103" as a cite from "1.99 L.P.R.A. § 103"`));
});

/** Words to be found as they are, in a problem. */
function stripped(words: string): RegExp {
  return new RegExp(words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "u");
}
