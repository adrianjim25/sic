// Test place one: concepts and implied meanings in the agent's reading (issue
// #163). The build keeps an item only when every provision it names is held
// and every quote is in that provision's served words; any other is left out
// and reported with the reason. Expected values are written by hand from the
// fixture's text: Artículo 5 says "Todo grupo de vecinos podrá solicitar a la
// Junta un permiso", Artículo 6 "La Junta podrá revocar un permiso por voto
// unánime de sus miembros".

import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { buildLibrary } from "../../src/library/build.ts";
import type { LibraryBuild } from "../../src/library/build.ts";
import { formatBaseTextReport } from "../../src/library/outputs.ts";
import { approveLaw3, enterLaw3Of2026 } from "../fixtures/amendments.ts";
import { copyOfFixture } from "../fixtures/copy.ts";

const SOURCE = "compilacion-2025";
const PERMISOS = {
  name: "Permisos de cultivo",
  description: "Cómo se obtiene y se pierde el permiso para cultivar un huerto.",
  provisions: [
    { provision: "5", quote: "podrá solicitar a la Junta un permiso" },
    { provision: "6", quote: "podrá revocar un permiso por voto unánime" },
  ],
};
const UNANIME = {
  words: "voto unánime",
  meaning: "El voto de los cinco miembros de la Junta, no solo de los presentes.",
  provision: "6",
  quote: "por voto unánime de sus miembros",
  appliesIn: "its provision",
};

const reading = (fields: object) => ({ writtenBy: "an agent", writtenOn: "2026-12-02", definedTerms: [], notDefinitions: [], ...fields });

async function built(fields: object, change?: (library: string) => Promise<unknown>): Promise<LibraryBuild> {
  const library = await copyOfFixture();
  await change?.(library);
  await writeFile(join(library, "bodies", "huertos", "reading.json"), JSON.stringify(reading(fields)));
  return buildLibrary(library);
}

function huertos(build: LibraryBuild) {
  const body = build.library.bodiesOfLaw.find((b) => b.shortName === "huertos");
  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos");
  assert.ok(body && report, "huertos is served");
  return { body, report };
}

test("a concept and an implied meaning whose quotes are in the text are kept, each provision by its identity", async () => {
  const { body, report } = huertos(await built({ concepts: [PERMISOS], impliedMeanings: [UNANIME] }));
  assert.deepEqual(
    body.concepts.map(({ name, description, provisions }) => ({ name, description, provisions })),
    [
      {
        name: PERMISOS.name,
        description: PERMISOS.description,
        provisions: [
          { identity: { bodyOfLaw: "huertos", numberOnEntry: "5", source: SOURCE }, quote: "podrá solicitar a la Junta un permiso" },
          { identity: { bodyOfLaw: "huertos", numberOnEntry: "6", source: SOURCE }, quote: "podrá revocar un permiso por voto unánime" },
        ],
      },
    ],
  );
  assert.deepEqual(body.impliedMeanings.map((m) => m.words), ["voto unánime"]);
  assert.deepEqual(report.reading?.inferredLeftOut, []);
  assert.match(formatBaseTextReport(report).join("\n"), /Concepts kept: 1\. Implied meanings kept: 1\./);
});

test("a concept or implied meaning with one changed word in a quote, or naming a provision that does not exist, is left out with the reason", async () => {
  const changedWord = { ...PERMISOS, provisions: [PERMISOS.provisions[0], { provision: "6", quote: "podrá revocar un permiso por voto mayoritario" }] };
  const noProvision = { ...PERMISOS, name: "Sin artículo", provisions: [{ provision: "99", quote: "un permiso" }] };
  const meaningChanged = { ...UNANIME, quote: "por voto unánime de los miembros" };
  const { body, report } = huertos(await built({ concepts: [changedWord, noProvision], impliedMeanings: [meaningChanged] }));
  assert.deepEqual(body.concepts, []);
  assert.deepEqual(body.impliedMeanings, []);
  assert.deepEqual(report.reading?.inferredLeftOut, [
    'The concept "Permisos de cultivo" is left out: the words of huertos 6 do not read “podrá revocar un permiso por voto mayoritario”.',
    'The concept "Sin artículo" is left out: no provision entered the Library as huertos 99 from compilacion-2025.',
    'The implied meaning of "voto unánime" is left out: the words of huertos 6 do not read “por voto unánime de los miembros”.',
  ]);
  assert.match(formatBaseTextReport(report).join("\n"), /\*\*Concepts and implied meanings left out\.\*\*/);
});

test("an implied meaning of words its provision does not use is left out", async () => {
  const { report } = huertos(await built({ impliedMeanings: [{ ...UNANIME, words: "mayoría absoluta" }] }));
  assert.deepEqual(report.reading?.inferredLeftOut, ['The implied meaning of "mayoría absoluta" is left out: the words of huertos 6 do not read “mayoría absoluta”.']);
});

test("after an approved amendment changes a provision's words, an item quoting the old words is left out", async () => {
  const { body, report } = huertos(await built({ concepts: [PERMISOS], impliedMeanings: [UNANIME] }, approveLaw3));
  assert.deepEqual(body.concepts, []);
  assert.deepEqual(report.reading?.inferredLeftOut, [
    'The concept "Permisos de cultivo" is left out: the words of huertos 6 do not read “podrá revocar un permiso por voto unánime”.',
    'The implied meaning of "voto unánime" is left out: the words of huertos 6 do not read “por voto unánime de sus miembros”.',
  ]);
});

test("an item resting on superseded words, which a law amends without an approved wording, is left out", async () => {
  const { body, report } = huertos(await built({ impliedMeanings: [UNANIME] }, enterLaw3Of2026));
  assert.deepEqual(body.impliedMeanings, []);
  assert.deepEqual(report.reading?.inferredLeftOut, [
    'The implied meaning of "voto unánime" is left out: the words of huertos 6 it quotes are superseded: a law amends them, and its wording is not approved.',
  ]);
});

test("the same item written again has the same fingerprint, and a changed one another", async () => {
  const first = huertos(await built({ concepts: [PERMISOS] })).body.concepts[0].fingerprint;
  const again = huertos(await built({ concepts: [{ ...PERMISOS, note: "Written again." }] })).body.concepts[0].fingerprint;
  const changed = huertos(await built({ concepts: [{ ...PERMISOS, description: "Otra descripción." }] })).body.concepts[0].fingerprint;
  assert.equal(again, first);
  assert.notEqual(changed, first);
});

test("a concept or implied meaning the schema does not accept refuses the reading, and its body of law is still served", async () => {
  for (const [fields, refused] of [
    [{ concepts: [{ ...PERMISOS, description: "d".repeat(301) }] }, /"concepts\[0\]\.description" must be one line of up to 300 characters\./],
    [{ concepts: [{ ...PERMISOS, provisions: [] }] }, /"concepts\[0\]\.provisions" must name at least one provision\./],
    [{ concepts: [{ ...PERMISOS, links: [] }] }, /"concepts\[0\]\.links" is a field the schema does not know\./],
    [{ impliedMeanings: [{ ...UNANIME, appliesIn: "everywhere" }] }, /"impliedMeanings\[0\]\.appliesIn"/],
  ] as const) {
    const { body, report } = huertos(await built(fields));
    assert.match(report.reading?.refused ?? "", refused);
    assert.equal(body.provisions.length, 7);
  }
});
