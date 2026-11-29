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
import { copyOfFixtureWithMercados } from "../fixtures/mercados-copy.ts";
import { copyOfFixtureWithCiteReference, copyOfFixtureWithCites } from "../fixtures/huertos-cites.ts";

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

test("a definition's written style must name the title and the section once each, apart, or the build stops", async () => {
  for (const [style, problem] of [
    ["{title} L.P.R.A. §", /names no part "section"/],
    ["{title} L.P.R.A. § {section} {section}", /names the part "section" twice/],
    ["{title} {section}", /nothing but spaces between its parts/],
  ] as const) {
    const library = await copyOfFixture();
    const path = join(library, "bodies", "huertos", "definition.ts");
    const definition = await readFile(path, "utf8");
    const changed = definition.replace('"{title} LPRA sec. {section}"', JSON.stringify(style));
    assert.notEqual(changed, definition);
    await writeFile(path, changed);
    await assert.rejects(buildLibrary(library), problem, style);
  }
});

test("a definition that declares a second cite must declare at least one written style", async () => {
  const library = await copyOfFixture();
  const path = join(library, "bodies", "huertos", "definition.ts");
  const definition = await readFile(path, "utf8");
  const changed = definition.replace(/styles: \[[^\]]*\]/u, "styles: []");
  assert.notEqual(changed, definition);
  await writeFile(path, changed);
  await assert.rejects(buildLibrary(library), /declares a second cite with no written style/);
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
