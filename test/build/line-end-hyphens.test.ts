// Test place one: words broken across two lines with a hyphen (issue #195,
// slice E, ADR 0011). Where the definition declares lineEndHyphens, a word a
// line ends with a letter and a hyphen, which the same paragraph or heading
// name goes on with a letter, is joined: as the definition declares, or else as
// the text prints it whole elsewhere. Nothing else settles it, and the build
// fails. Without the rule, a line break is a space, as before.
//
// The body of law is plazas, invented: its base text a PDF drawn from the
// pages a test gives, so the mechanical check reads it a second time.

import { test } from "node:test";
import assert from "node:assert/strict";
import { trialBuild } from "../../src/library/trial.ts";
import { copyWithUnregisteredPlazas, trialOfPlazasText as plazasText } from "../fixtures/trial.ts";

type Change = (definition: Record<string, unknown>) => void;

const hyphens =
  (keep: string[] = [], drop: string[] = [], more?: Change): Change =>
  (definition) => {
    definition.lineEndHyphens = { keep, drop };
    more?.(definition);
  };

const plazas = async (pages: string[][], definition?: Change) => trialBuild(await copyWithUnregisteredPlazas(pages, { definition }), "plazas");

const textOf = (trial: Awaited<ReturnType<typeof trialBuild>>) => trial.body?.provisions.map((p) => [p.address.number, p.text.map((t) => t.words)]);

test("a break the text settles drops the hyphen where the word is printed whole, keeps it where the compound is, and the mechanical check passes", async () => {
  const trial = await plazas(
    [
      [
        "Artículo 1. Alcance.",
        "El proce-",
        "dimiento de la plaza es teórico-",
        "práctico.",
        "",
        "Este procedimiento es teórico-práctico.",
      ],
    ],
    hyphens(),
  );

  assert.deepEqual(trial.failures, []);
  assert.equal(trial.passed, true, "the mechanical check matches each joined word with the two pieces of the second reading");
  assert.deepEqual(textOf(trial), [["1", ["El procedimiento de la plaza es teórico-práctico.", "Este procedimiento es teórico-práctico."]]]);
  assert.deepEqual(trial.report?.lineEndHyphens, {
    declared: [],
    settled: [
      { before: "proce", after: "dimiento", served: "procedimiento" },
      { before: "teórico", after: "práctico", served: "teórico-práctico" },
    ],
  });
});

test("a break whose two forms are both printed, or neither, is not settled: the build fails and lists every such pair at once", async () => {
  const trial = await plazas(
    [
      [
        "Artículo 1. Alcance.",
        "La co-",
        "propiedad y la auto-",
        "gestión rigen.",
        "",
        "La copropiedad no es co-propiedad.",
      ],
    ],
    hyphens(),
  );

  assert.equal(trial.passed, false);
  assert.equal(trial.failures.length, 1);
  const problem = trial.failures[0].problem;
  assert.match(problem, /2 words broken at a line's end are not settled by the text, all listed here/);
  assert.match(problem, /"co-" \/ "propiedad" \(in the paragraph or heading name from plazas, texto\.pdf page 1 line 2\): both "copropiedad" and "co-propiedad" are printed whole elsewhere\./);
  assert.match(problem, /"auto-" \/ "gestión" \(in the paragraph or heading name from plazas, texto\.pdf page 1 line 2\): neither "autogestión" nor "auto-gestión" is printed whole elsewhere\./);
});

test("declared pairs join as declared, over what the text prints, and a declared pair the text never breaks fails the build", async () => {
  const pages = [["Artículo 1. Alcance.", "La co-", "propiedad y la auto-", "gestión rigen.", "", "La copropiedad no es co-propiedad."]];
  const trial = await plazas(pages, hyphens(["co-propiedad"], ["AUTO-gestión"]));

  assert.deepEqual(trial.failures, []);
  assert.equal(trial.passed, true);
  assert.deepEqual(textOf(trial), [["1", ["La co-propiedad y la autogestión rigen.", "La copropiedad no es co-propiedad."]]]);
  assert.deepEqual(trial.report?.lineEndHyphens?.declared, [
    { before: "co", after: "propiedad", served: "co-propiedad" },
    { before: "auto", after: "gestión", served: "autogestión" },
  ]);

  const unused = await plazas(pages, hyphens(["co-propiedad", "medio-ambiente"], ["auto-gestión"]));
  assert.equal(unused.passed, false);
  assert.match(unused.failures[0].problem, /"medio-ambiente" is declared under lineEndHyphens, and no line of a paragraph or a heading's name breaks there\./);
});

test("a word broken at the foot of one page and finished at the top of the next is joined", async () => {
  const trial = await plazas([["Artículo 1. Alcance.", "El proce-"], ["dimiento de la plaza.", "", "Otro procedimiento."]], hyphens());

  assert.deepEqual(trial.failures, []);
  assert.equal(trial.passed, true);
  assert.deepEqual(textOf(trial), [["1", ["El procedimiento de la plaza.", "Otro procedimiento."]]]);
});

test("a line that ends in a dash that is not a hyphen, or a hyphen after no letter, is left as printed", async () => {
  // The drawn PDF's font has no dashes, so the base text here is a text file.
  const trial = await plazasText(["Artículo 1. Alcance.", "", "El plazo—", "salvo otro–rige. Y el 2-", "a rige."], hyphens());

  assert.deepEqual(trial.failures, []);
  assert.deepEqual(textOf(trial), [["1", ["El plazo— salvo otro–rige. Y el 2- a rige."]]]);
  assert.deepEqual(trial.report?.lineEndHyphens, { declared: [], settled: [] });
});

test("a heading's name in capitals, broken across its lines, is joined by the word the text prints in small letters", async () => {
  const trial = await plazas(
    [["Artículo 1. De la ADMINIS-", "TRACIÓN.", "", "La administración de la plaza."]],
    hyphens([], [], (definition) => (definition.paragraphs = { startsAt: "blank line", headingNamesRunOn: true })),
  );

  assert.deepEqual(trial.failures, []);
  assert.equal(trial.passed, true, "the heading's joined word matches its two pieces in the second reading");
  assert.equal(trial.body?.provisions[0].title, "De la ADMINISTRACIÓN.");
});

test("without lineEndHyphens, a line break is a space, as before", async () => {
  const trial = await plazas([["Artículo 1. Alcance.", "El proce-", "dimiento rige.", "", "Este procedimiento."]]);

  assert.deepEqual(trial.failures, []);
  assert.equal(trial.passed, true);
  assert.deepEqual(textOf(trial), [["1", ["El proce- dimiento rige.", "Este procedimiento."]]]);
  assert.equal(trial.report?.lineEndHyphens, undefined);
});
