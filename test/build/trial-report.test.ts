// Test place one: the trial build's report goes only into the library
// folder's trial/ folder (issue #87). Its file is named by the body of law's
// short name, so a short name that is a path is refused before anything is
// written, through the module the review page will use as through the command.
// A link left in trial/, or a trial/ that is a link, never carries the report
// anywhere else: files on this computer are not the tool's own (ADR 0004).

import { test } from "node:test";
import assert from "node:assert/strict";
import { lstat, mkdir, readdir, readFile, symlink } from "node:fs/promises";
import { join } from "node:path";

import { trialBuild, writeTrialReport } from "../../src/library/trial.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";

test("a short name that is a path is refused, and no report is written outside trial/", async () => {
  const library = await copyOfFixture();
  const checkReport = await readFile(join(library, "check-report.md"), "utf8");
  const before = (await readdir(library)).sort();

  // "ley_38" and "LPAU" are not paths, but a review page's address could not name them, so the trial refuses them too.
  for (const name of ["../check-report", "../../escape", "bodies/huertos", ".", "", "ley_38", "LPAU"]) {
    const trial = await trialBuild(library, name);
    assert.equal(trial.passed, false, name);
    assert.match(trial.failures[0]?.problem ?? "", /is not a body of law's short name/, name);
    await assert.rejects(writeTrialReport(library, trial), /is not a body of law's short name/, name);
  }

  assert.equal(await readFile(join(library, "check-report.md"), "utf8"), checkReport);
  assert.deepEqual((await readdir(library)).sort(), before);
});

test("a report or .gitignore in trial/ that is a link to another file is replaced, and that file is left as it was", async () => {
  const library = await copyOfFixture();
  const checkReport = await readFile(join(library, "check-report.md"), "utf8");
  const libraryRecord = await readFile(join(library, "library.json"), "utf8");
  await mkdir(join(library, "trial"));
  await symlink(join("..", "check-report.md"), join(library, "trial", "huertos.md"));
  await symlink(join("..", "library.json"), join(library, "trial", ".gitignore"));

  const path = await writeTrialReport(library, await trialBuild(library, "huertos"));

  assert.equal(path, join(library, "trial", "huertos.md"));
  assert.equal(await readFile(join(library, "check-report.md"), "utf8"), checkReport);
  assert.equal(await readFile(join(library, "library.json"), "utf8"), libraryRecord);
  assert.ok((await lstat(path)).isFile(), "the report is a file of its own");
  assert.match(await readFile(path, "utf8"), /^# Trial build of huertos\n/);
  assert.equal(await readFile(join(library, "trial", ".gitignore"), "utf8"), "*\n");
});

test("a trial/ that is a link to another folder is refused, and nothing is written there", async () => {
  const library = await copyOfFixture();
  const elsewhere = await temporaryFolder();
  await symlink(elsewhere, join(library, "trial"));

  await assert.rejects(writeTrialReport(library, await trialBuild(library, "huertos")), /trial is not a folder of its own/);

  assert.deepEqual(await readdir(elsewhere), []);
});
