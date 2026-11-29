// Test place one: a pattern that runs very slowly on some text (catastrophic
// backtracking) sets aside only its own body of law, and the build completes
// (issue #119). "(?:\p{L}+\s?)+!" tries every way of splitting a run of words
// into pieces before it gives up on a line with no "!", as every line of the
// fixture is: without a time limit it would not finish.

import { test } from "node:test";
import assert from "node:assert/strict";

import { buildLibrary } from "../../src/library/build.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { changeDefinition, listIn, objectIn } from "../fixtures/definition-file.ts";

const SLOW = String.raw`(?:\p{L}+\s?)+!`;
// Long enough for the fixture's own steps on a slow machine, short enough for the test.
const TIME_LIMIT_MS = 2_000;

function assertSetAsideAsTooSlow(build: Awaited<ReturnType<typeof buildLibrary>>, step: RegExp): void {
  assert.deepEqual(build.library.bodiesOfLaw.map((b) => b.shortName), ["riego"], "riego is still served");
  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === "huertos");
  assert.match(report?.problem ?? "", /ran longer than 2 seconds/u);
  assert.match(report?.problem ?? "", step);
}

test("a line pattern that runs very slowly sets aside its body of law alone, and the build completes", async () => {
  const library = await copyOfFixture();
  await changeDefinition(library, "huertos", (definition) => {
    listIn(definition.exclusions, "exclusions").push({ name: "Lines that end in an exclamation", line: `^${SLOW}$` });
  });

  const build = await buildLibrary(library, { timeLimitMs: TIME_LIMIT_MS });

  assertSetAsideAsTooSlow(build, /^Splitting its base text ran longer/u);
});

test("a cross-reference pattern that runs very slowly sets aside its body of law alone, and the build completes", async () => {
  const library = await copyOfFixture();
  await changeDefinition(library, "huertos", (definition) => {
    listIn(objectIn(definition.crossReferences, "crossReferences").patterns, "patterns").push({
      name: "Words before an exclamation",
      reads: "points back",
      pattern: SLOW,
      examples: [{ phrase: "dicho!", names: [] }],
    });
  });

  const build = await buildLibrary(library, { timeLimitMs: TIME_LIMIT_MS });

  assertSetAsideAsTooSlow(build, /^Finding its cross-references ran longer/u);
});

test("a pattern that runs very slowly on its own example refuses its definition alone, and the build completes", async () => {
  const library = await copyOfFixture();
  await changeDefinition(library, "huertos", (definition) => {
    listIn(objectIn(definition.crossReferences, "crossReferences").patterns, "patterns").push({
      name: "Words before an exclamation",
      reads: "points back",
      pattern: SLOW,
      examples: [{ phrase: "dichos artículos anteriores de esta misma ley", names: [] }],
    });
  });

  const build = await buildLibrary(library, { timeLimitMs: TIME_LIMIT_MS });

  assertSetAsideAsTooSlow(build, /^definition\.json is refused: Checking its definition's examples ran longer/u);
});
