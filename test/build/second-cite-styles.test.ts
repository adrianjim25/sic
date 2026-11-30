// Test place one: a provision reached by its second cite (issue #61), in the
// Library build. A cross-reference pattern may name a provision of a held
// body of law by its cite; two provisions that would carry the same cite set
// their bodies of law aside. The cites expected are written by hand in
// huertos-cites.ts.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary } from "../../src/library/build.ts";
import { FIXTURE_LIBRARY, copyOfFixture } from "../fixtures/copy.ts";
import { assertRefused } from "../fixtures/definition-file.ts";
import { copyOfFixtureWithMercados } from "../fixtures/mercados-copy.ts";
import { signDefinitionWithTestPassphrase } from "../fixtures/passphrase.ts";
import { NAMED_IN_EACH_STYLE, NUMBERS_RUNNING_ON, TITLES_RUNNING_ON, copyOfFixtureWithCiteReference, copyOfFixtureWithCites, norma1Naming } from "../fixtures/huertos-cites.ts";

test("a cross-reference that names a provision of another body of law by its second cite resolves to it, on the cite's own words", async () => {
  const { library, checkReport } = await buildLibrary(await copyOfFixtureWithCiteReference());
  const riego1 = library.bodiesOfLaw.find((b) => b.shortName === "riego")?.provisions.find((p) => p.address.number === "1");
  // "Estas normas rigen el riego de las parcelas comunitarias, según el 99 L.P.R.A. sec. 103."
  const start = "Estas normas rigen el riego de las parcelas comunitarias, según el ".length;
  const at = { paragraph: 0, start, end: start + "99 L.P.R.A. sec. 103".length };
  assert.deepEqual(riego1?.crossReferences, [
    {
      words: "99 L.P.R.A. sec. 103",
      at,
      pattern: "An article of the Ley de Huertos by its L.P.R.A. cite",
      kind: "refers",
      targets: [{ address: { bodyOfLaw: "huertos", number: "3" }, status: "found", words: "99 L.P.R.A. sec. 103", at }],
    },
  ]);
  const report = checkReport.bodiesOfLaw.find((r) => r.shortName === "riego")?.crossReferences;
  // Norma 4's "Norma 9" was missing before; the cite adds nothing to the list.
  assert.deepEqual(report?.missingTargets, [{ from: "riego 4", words: "Norma 9", address: "riego 9" }]);
  assert.deepEqual(report?.citesNotHeld, []);
});

test("a cross-reference by a cite that no held provision carries is kept unlinked, and the check report lists it", async () => {
  const { library, checkReport } = await buildLibrary(
    await copyOfFixtureWithCiteReference("Estas normas rigen el riego de las parcelas comunitarias, según el 99 L.P.R.A. sec. 105.\n"),
  );
  const riego1 = library.bodiesOfLaw.find((b) => b.shortName === "riego")?.provisions.find((p) => p.address.number === "1");
  assert.deepEqual(
    riego1?.crossReferences.map((r) => ({ kind: r.kind, words: r.words, ...(r.kind === "cite not held" ? { cite: r.cite } : {}) })),
    [{ kind: "cite not held", words: "99 L.P.R.A. sec. 105", cite: "99 L.P.R.A. sec. 105" }],
  );
  assert.deepEqual(checkReport.bodiesOfLaw.find((r) => r.shortName === "riego")?.crossReferences?.citesNotHeld, [
    { from: "riego 1", words: "99 L.P.R.A. sec. 105" },
  ]);
});

test("a body of law whose patterns name no cite lists no cites not held", async () => {
  const { checkReport } = await buildLibrary(await copyOfFixtureWithCites());
  assert.equal("citesNotHeld" in (checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.crossReferences ?? {}), false);
});

test("two provisions of one body of law that would carry the same cite set it aside, naming both; the other body of law is served", async () => {
  // Artículo 2 prints Artículo 1's cite, broken across its heading's two lines.
  const { library, checkReport } = await buildLibrary(
    await copyOfFixtureWithCites((text) => text.replace("Artículo 2.- Propósito. (99 L.P.R.A. §\n102)\n", "Artículo 2.- Propósito. (99 L.P.R.A. §\n101)\n")),
  );
  assert.deepEqual(library.bodiesOfLaw.map((b) => b.shortName), ["riego"]);
  const problem = checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem ?? "";
  assert.match(problem, /huertos 1 and huertos 2 would carry the same L\.P\.R\.A\. cite, 99 L\.P\.R\.A\. § 101\./, problem);
});

test("cites that differ only in spacing are the same cite", async () => {
  // Artículo 4-A prints "(99  L.P.R.A.  §  104a)"; here it prints Artículo 4's number with that spacing.
  const { library, checkReport } = await buildLibrary(
    await copyOfFixtureWithCites((text) => text.replace("(99  L.P.R.A.  §  104a)", "(99  L.P.R.A.  §  104)")),
  );
  assert.equal(library.bodiesOfLaw.some((b) => b.shortName === "huertos"), false);
  assert.match(checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem ?? "", /huertos 4 and huertos 4-A would carry the same L\.P\.R\.A\. cite/);
});

test("two provisions of two bodies of law that would carry the same cite set both aside, each naming both", async () => {
  const { library, checkReport } = await buildLibrary(
    await copyOfFixtureWithMercados(["Sección 1.4.- Otra sección. (99 L.P.R.A. § 101)", "    Texto."], { into: await copyOfFixtureWithCites() }),
  );
  assert.deepEqual(library.bodiesOfLaw.map((b) => b.shortName), ["riego"]);
  for (const shortName of ["huertos", "mercados"]) {
    const problem = checkReport.bodiesOfLaw.find((r) => r.shortName === shortName)?.problem ?? "";
    assert.match(problem, /huertos 1 and mercados 1\.4 would carry the same L\.P\.R\.A\. cite, 99 L\.P\.R\.A\. § 101\./, `${shortName}: ${problem}`);
  }
});

test("a definition's written style must name the title and the section once each, apart, or that definition is refused and the other body of law is still served", async () => {
  for (const [style, problem] of [
    ["{title} L.P.R.A. §", /names no part "section"/],
    ["{title} L.P.R.A. § {section} {section}", /names the part "section" twice/],
    ["{title} {section}", /nothing but spaces between its parts/],
  ] as const) {
    const library = await copyOfFixture();
    const path = join(library, "bodies", "huertos", "definition.json");
    const definition = await readFile(path, "utf8");
    const changed = definition.replace('"{title} LPRA sec. {section}"', JSON.stringify(style));
    assert.notEqual(changed, definition);
    await writeFile(path, changed);
    assertRefused(await buildLibrary(library), "huertos", problem);
  }
});

test("a definition that declares a second cite must declare at least one written style, or it is refused", async () => {
  const library = await copyOfFixture();
  const path = join(library, "bodies", "huertos", "definition.json");
  const definition = await readFile(path, "utf8");
  const changed = definition.replace(/"styles": \[[^\]]*\]/u, '"styles": []');
  assert.notEqual(changed, definition);
  await writeFile(path, changed);
  assertRefused(await buildLibrary(library), "huertos", /declares a second cite with no written style/);
});

test("the built body of law keeps the written styles its definition declares; one with no second cite has none", async () => {
  const { library } = await buildLibrary(FIXTURE_LIBRARY);
  assert.deepEqual(library.bodiesOfLaw.find((b) => b.shortName === "huertos")?.secondCiteStyles, [
    "{title} L.P.R.A. § {section}",
    "{title} L.P.R.A. sec. {section}",
    "{title} LPRA sec. {section}",
  ]);
  assert.equal("secondCiteStyles" in (library.bodiesOfLaw.find((b) => b.shortName === "riego") ?? {}), false);
});

test("two provisions of two bodies of law carrying the same cite clash though their bodies declare no written style in common", async () => {
  // Huertos accepts its cites only in the compilation's style; mercados only in the Judiciary's.
  const library = await copyOfFixtureWithMercados(["Sección 1.4.- Otra sección. (99 L.P.R.A. § 101)", "    Texto."], { into: await copyOfFixtureWithCites() });
  await keepOnlyStyle(library, "huertos", "{title} L.P.R.A. § {section}");
  await keepOnlyStyle(library, "mercados", "{title} LPRA sec. {section}");
  const { library: built, checkReport } = await buildLibrary(library);
  assert.deepEqual(built.bodiesOfLaw.map((b) => b.shortName), ["riego"]);
  for (const shortName of ["huertos", "mercados"]) {
    const problem = checkReport.bodiesOfLaw.find((r) => r.shortName === shortName)?.problem ?? "";
    assert.match(problem, /huertos 1 and mercados 1\.4 would carry the same L\.P\.R\.A\. cite, 99 L\.P\.R\.A\. § 101\./, `${shortName}: ${problem}`);
  }
});

/** Changes a fixture definition in a copy so that it declares one written style only. */
async function keepOnlyStyle(library: string, shortName: string, style: string): Promise<void> {
  const path = join(library, "bodies", shortName, "definition.json");
  const definition = await readFile(path, "utf8");
  const changed = definition.replace(/"styles": \[[^\]]*\]/u, `"styles": [${JSON.stringify(style)}]`);
  assert.notEqual(changed, definition);
  await writeFile(path, changed);
  await signDefinitionWithTestPassphrase(library, shortName);
}

/** Riego's Norma 1 as built, with its words naming `cite` and ending with `after`, perhaps under a changed definition. */
async function norma1(cite: string, after = ".", changeDefinition?: (definition: string) => string) {
  const { library, checkReport } = await buildLibrary(await copyOfFixtureWithCiteReference(norma1Naming(cite, after), changeDefinition));
  const riego = library.bodiesOfLaw.find((b) => b.shortName === "riego");
  const huertos3 = library.bodiesOfLaw.find((b) => b.shortName === "huertos")?.provisions.find((p) => p.address.number === "3");
  return { provision: riego?.provisions.find((p) => p.address.number === "1"), huertos3, report: checkReport.bodiesOfLaw.find((r) => r.shortName === "riego") };
}

/** Every address a provision's references link to. */
function linkedFrom(provision: { crossReferences: { kind: string; targets?: { address: { bodyOfLaw: string; number: string } }[] }[] } | undefined): string[] {
  return (provision?.crossReferences ?? []).flatMap((r) => (r.kind === "refers" ? (r.targets ?? []).map((t) => `${t.address.bodyOfLaw} ${t.address.number}`) : []));
}

test("a number that runs on past a held section, as 103A, 103.1 or 103-1, names no provision by cite", async () => {
  for (const cite of NUMBERS_RUNNING_ON) {
    const { provision } = await norma1(cite);
    assert.deepEqual(linkedFrom(provision), [], cite);
  }
});

test("a cite followed by a sentence's punctuation still names its provision", async () => {
  for (const after of [".", ",", ";", ")"]) {
    const { provision } = await norma1("99 L.P.R.A. sec. 103", `${after} y nada más.`);
    assert.deepEqual(linkedFrom(provision), ["huertos 3"], `followed by "${after}"`);
  }
});

test("a pattern that stops short of a number's end is refused before it can link anything, and huertos is still served (issue #122)", async () => {
  // The fixture's pattern refuses a number that runs on; this one, without its last guard, would take "103" of "103A".
  // It names huertos' cites, so it is tested against huertos' written styles, and riego is set aside; the link step's
  // own guard is never reached.
  const withoutGuard = (definition: string) => {
    const changed = definition.replace(/\(\?!\[\\\\p\{L\}\\\\p\{N\}\]\|\[\.-\]\[\\\\p\{L\}\\\\p\{N\}\]\)/u, "");
    assert.notEqual(changed, definition, "the fixture's pattern ends with its guard");
    return changed;
  };
  const { provision, huertos3, report } = await norma1("99 L.P.R.A. sec. 103A", ".", withoutGuard);
  assert.equal(provision, undefined, "no text of riego is served");
  assert.ok(huertos3, "huertos is still served");
  assert.match(
    report?.problem ?? "",
    /^definition\.json is refused: The definition of riego: the cross-reference pattern "An article of the Ley de Huertos by its L\.P\.R\.A\. cite" takes "99 L\.P\.R\.A\. § 103" as a cite from "99 L\.P\.R\.A\. § 103A", where it stops short of a number/u,
  );
});

test("the link step's own guard still holds under an unguarded pattern the build cannot test: a number that runs on at either end links nothing, and the check report lists it", async () => {
  // A stand-in for riego's pattern, guarded at neither end, whose example names a cite in a style no body of law
  // declares ("art."), so no written style tests it (issue #122). It still takes huertos' cites from the text.
  const unguarded = (definition: string) => {
    const parsed = JSON.parse(definition) as { crossReferences: { patterns: { reads: string; pattern: string; examples: unknown[] }[] } };
    const reading = parsed.crossReferences.patterns.find((p) => p.reads === "second cite");
    assert.ok(reading, "riego has a pattern that reads a second cite");
    reading.pattern = String.raw`\b(?<cite>\d+\s*(?:L\s*\.\s*P\s*\.\s*R\s*\.\s*A\s*\.\s*(?:§|s\s*e\s*c\s*\.|a\s*r\s*t\s*\.)|L\s*P\s*R\s*A\s*s\s*e\s*c\s*\.)\s*\d+[a-z]?)`;
    reading.examples = [{ phrase: "99 L.P.R.A. art. 103", names: ["99 L.P.R.A. art. 103"] }];
    return JSON.stringify(parsed);
  };
  for (const cite of [...TITLES_RUNNING_ON, ...NUMBERS_RUNNING_ON]) {
    const { provision, report } = await norma1(cite, ".", unguarded);
    assert.ok(provision, `riego is served (${cite})`);
    assert.deepEqual(linkedFrom(provision), [], cite);
    assert.deepEqual(report?.crossReferences?.citesNotHeld?.map((c) => c.from), ["riego 1"], cite);
  }
});

test("two provisions carrying the same numbers in a written style both bodies declare clash, though the bodies name the cite differently", async () => {
  const library = await copyOfFixtureWithMercados(["Sección 1.4.- Otra sección. (99 L.P.R.A. § 101)", "    Texto."], { into: await copyOfFixtureWithCites() });
  const path = join(library, "bodies", "mercados", "definition.json");
  const definition = await readFile(path, "utf8");
  const changed = definition.replace('"name": "L.P.R.A.",', '"name": "LPRA",');
  assert.notEqual(changed, definition);
  await writeFile(path, changed);
  await signDefinitionWithTestPassphrase(library, "mercados");
  const { library: built, checkReport } = await buildLibrary(library);
  assert.deepEqual(built.bodiesOfLaw.map((b) => b.shortName), ["riego"]);
  assert.match(checkReport.bodiesOfLaw.find((r) => r.shortName === "mercados")?.problem ?? "", /huertos 1 and mercados 1\.4 would carry the same L\.P\.R\.A\. cite/);
});

test("a title number that is the end of a longer number, as 1.99 or 1-99, names no provision by cite, and huertos 3 is referred to by nothing", async () => {
  for (const cite of TITLES_RUNNING_ON) {
    const { provision, huertos3, report } = await norma1(cite);
    assert.deepEqual(linkedFrom(provision), [], cite);
    // The fixture's pattern takes no cite out of the longer number (issue #122), so none is listed as not held either.
    assert.deepEqual(provision?.crossReferences, [], cite);
    assert.deepEqual(report?.crossReferences?.citesNotHeld, [], cite);
    assert.ok(huertos3, "huertos 3 is built");
  }
});

test("Norma 1 names Artículo 3 by its cite in each written style huertos declares, with the spacing it permits", async () => {
  for (const cite of NAMED_IN_EACH_STYLE) {
    const { provision } = await norma1(cite);
    assert.deepEqual(linkedFrom(provision), ["huertos 3"], cite);
    assert.deepEqual(
      provision?.crossReferences.map((r) => r.words),
      [cite],
      cite,
    );
  }
});

test("a written style declared twice, or once more with other spacing, keeps the body of law served; two provisions with one cite still clash, named once", async () => {
  const redundant = async (change: (text: string) => string = (text) => text) => {
    const library = await copyOfFixtureWithCites(change);
    const path = join(library, "bodies", "huertos", "definition.json");
    const definition = await readFile(path, "utf8");
    const changed = definition.replace('"styles": ["{title} L.P.R.A. § {section}",', '"styles": ["{title} L.P.R.A. § {section}", " {title} L.P.R.A. § {section} ", "{title}L.P.R.A.§{section}", "{title} L.P.R.A. § {section}",');
    assert.notEqual(changed, definition);
    await writeFile(path, changed);
    await signDefinitionWithTestPassphrase(library, "huertos");
    return buildLibrary(library);
  };
  const served = await redundant();
  assert.equal(served.checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem, undefined);
  assert.ok(served.library.bodiesOfLaw.some((b) => b.shortName === "huertos"));

  const clashing = await redundant((text) => text.replace("Artículo 2.- Propósito. (99 L.P.R.A. §\n102)\n", "Artículo 2.- Propósito. (99 L.P.R.A. §\n101)\n"));
  const problem = clashing.checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos")?.problem ?? "";
  assert.equal(problem, "huertos 1 and huertos 2 would carry the same L.P.R.A. cite, 99 L.P.R.A. § 101. A second cite must reach one provision; check both headings against the PDF.");
  assert.equal(clashing.library.bodiesOfLaw.some((b) => b.shortName === "huertos"), false);
});
