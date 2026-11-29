// Test place one: references that name another body of law (issue #60), in the
// fixture variant of test/fixtures/references-across-bodies.ts. Expected values
// are written by hand from that fixture's Artículo 7.

import { test } from "node:test";
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";
import { join } from "node:path";

import { formatAddress } from "../../src/library/address.ts";
import { buildLibrary } from "../../src/library/build.ts";
import { copyOfFixtureWithReferencesAcrossBodies } from "../fixtures/references-across-bodies.ts";
import { changeDefinition, listIn, objectIn } from "../fixtures/definition-file.ts";

test("when the Library does not hold the body an example names, the example is not read with the referring body's numbering: the build completes and the references are outside", async () => {
  // huertos's example "Norma 2.12 del Reglamento de Riego" reads ["2.12"] only with riego's numbering;
  // huertos's own numbering would read ["2", "12"]. Without riego, nothing can say how riego numbers.
  const library = await copyOfFixtureWithReferencesAcrossBodies();
  await rm(join(library, "bodies", "riego"), { recursive: true });
  await rm(join(library, "registers", "riego.json"));

  const built = await buildLibrary(library);

  assert.deepEqual(built.library.bodiesOfLaw.map((b) => b.shortName), ["huertos"]);
  const report = built.checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos");
  assert.equal(report?.problem, undefined, "huertos is still served");
  const huertos = built.library.bodiesOfLaw[0];
  assert.ok(huertos.provisions.some((p) => formatAddress(p.address) === "huertos 1"), "huertos's other provisions are still served");

  const seven = huertos.provisions.find((p) => formatAddress(p.address) === "huertos 7");
  assert.deepEqual(
    seven?.crossReferences?.map((r) => ({ words: r.words, kind: r.kind, body: r.kind === "outside" ? r.body : undefined })),
    [
      { words: "Norma 2 del Reglamento de Riego", kind: "outside", body: "Reglamento de Riego" },
      { words: "inciso (b) de la Norma 3 del Reglamento de Riego", kind: "outside", body: "Reglamento de Riego" },
      { words: "Norma 2.12 del Reglamento de Riego", kind: "outside", body: "Reglamento de Riego" },
      { words: "Reglamento de Riego", kind: "outside", body: "Reglamento de Riego" },
      { words: "Norma 4 del Reglamento de Pesca", kind: "outside", body: "Reglamento de Pesca" },
    ],
  );
  assert.deepEqual(report?.crossReferences?.missingTargets, [], "nothing named in riego is a missing target");
  assert.deepEqual(
    report?.crossReferences?.outside?.filter((o) => o.from === "huertos 7").map((o) => [o.words, o.body]),
    [
      ["Norma 2 del Reglamento de Riego", "Reglamento de Riego"],
      ["inciso (b) de la Norma 3 del Reglamento de Riego", "Reglamento de Riego"],
      ["Norma 2.12 del Reglamento de Riego", "Reglamento de Riego"],
      ["Reglamento de Riego", "Reglamento de Riego"],
      ["Norma 4 del Reglamento de Pesca", "Reglamento de Pesca"],
    ],
    "the check report lists each as an outside reference",
  );
});

test("an example that does not read as it says with the numbering of the body it names sets aside both bodies, and the build completes (issue #119)", async () => {
  // Read with riego's numbering, "Norma 2.12 del Reglamento de Riego" names ["2.12"]; the example now says ["2", "12"].
  // One of the two definitions is wrong, and nothing can say which.
  const library = await copyOfFixtureWithReferencesAcrossBodies();
  await changeDefinition(library, "huertos", (definition) => {
    for (const pattern of listIn(objectIn(definition.crossReferences, "crossReferences").patterns, "patterns")) {
      for (const example of listIn(objectIn(pattern, "a pattern").examples, "examples")) {
        const e = objectIn(example, "an example");
        if (e.phrase === "Norma 2.12 del Reglamento de Riego") e.names = ["2", "12"];
      }
    }
  });

  const built = await buildLibrary(library);

  assert.deepEqual(built.library.bodiesOfLaw.map((b) => b.shortName), []);
  for (const shortName of ["huertos", "riego"]) {
    const report = built.checkReport.bodiesOfLaw.find((r) => r.shortName === shortName);
    assert.match(report?.problem ?? "", /The definition of huertos: the cross-reference pattern "A norma of another body of law" reads its example "Norma 2\.12 del Reglamento de Riego"/, `${shortName} says why`);
  }
});
