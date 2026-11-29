// Test place one: the trial build's report goes only into the library
// folder's trial/ folder (issue #87). Its file is named by the body of law's
// short name, so a short name that is a path is refused before anything is
// written, through the module the review page will use as through the command.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { trialBuild, writeTrialReport } from "../../src/library/trial.ts";
import { copyOfFixture } from "../fixtures/copy.ts";

test("a short name that is a path is refused, and no report is written outside trial/", async () => {
  const library = await copyOfFixture();
  const checkReport = await readFile(join(library, "check-report.md"), "utf8");
  const before = (await readdir(library)).sort();

  for (const name of ["../check-report", "../../escape", "bodies/huertos", ".", ""]) {
    const trial = await trialBuild(library, name);
    assert.equal(trial.passed, false, name);
    assert.match(trial.failures[0]?.problem ?? "", /is not a body of law's short name/, name);
    await assert.rejects(writeTrialReport(library, trial), /is not a body of law's short name/, name);
  }

  assert.equal(await readFile(join(library, "check-report.md"), "utf8"), checkReport);
  assert.deepEqual((await readdir(library)).sort(), before);
});
