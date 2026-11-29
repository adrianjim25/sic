// `npm test` (scripts/run-tests.ts) leaves no temporary folder behind, even
// when a test process is killed outright and cannot clean up itself (#51).
//
// The launcher is part of how the tests run, not of the tool, so neither
// agreed place (the Library build, the running tool) can observe it. These
// tests run it the way `npm test` does, on an example test file, with a
// temporary directory of their own standing in for the system's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { access, mkdir, readdir, readFile, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { temporaryFolder } from "../fixtures/temporary-folder.ts";
import { runScript } from "./script.ts";

const HELPER = new URL("../fixtures/temporary-folder.ts", import.meta.url).href;

/** Writes an example test file that gets a temporary folder, then runs `body`. */
async function exampleTest(body: string): Promise<string> {
  const file = join(await temporaryFolder(), "example.test.ts");
  await writeFile(
    file,
    `import { test } from "node:test";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { temporaryFolder } from ${JSON.stringify(HELPER)};

test("example", async () => {
  const folder = await temporaryFolder();
  await writeFile(join(folder, "copy.txt"), "a copy");
  if (process.env.WITNESS) await writeFile(process.env.WITNESS, folder);
  ${body}
});
`,
  );
  return file;
}

/** Runs the launcher on one test file, with `temporaryDirectory` as the system's temporary directory. */
async function runTests(testFile: string, temporaryDirectory: string, env: NodeJS.ProcessEnv = {}) {
  // Node marks the processes of a test run, and a run started inside one skips
  // its files. This run is a separate one, as `npm test` would start.
  const { NODE_TEST_CONTEXT: _insideThisRun, ...outside } = process.env;
  return runScript("run-tests.ts", [testFile], {
    ...outside,
    ...env,
    TMPDIR: temporaryDirectory,
    TEMP: temporaryDirectory,
    TMP: temporaryDirectory,
  });
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

test("a test process killed outright leaves no temporary folder behind", async () => {
  const temporaryDirectory = await temporaryFolder();
  const witness = join(await temporaryFolder(), "folder-path.txt");
  const killed = await exampleTest(`process.kill(process.pid, "SIGKILL");`);

  const { code, output } = await runTests(killed, temporaryDirectory, { WITNESS: witness });

  assert.notEqual(code, 0, `the killed test fails the run:\n${output}`);
  const folder = await readFile(witness, "utf8");
  assert.ok(folder.startsWith(temporaryDirectory), `the test's folder ${folder} was in the run's temporary directory`);
  assert.equal(await exists(folder), false, "the killed test's folder is gone");
  assert.deepEqual(await readdir(temporaryDirectory), [], "nothing is left in the temporary directory");
});

test("a run removes run folders left by a run killed hours ago, and nothing else", async () => {
  const temporaryDirectory = await temporaryFolder();
  const sevenHoursAgo = new Date(Date.now() - 7 * 60 * 60 * 1000);
  const stale = join(temporaryDirectory, "lex-workbench-run-Old123");
  const running = join(temporaryDirectory, "lex-workbench-run-New123");
  const someoneElses = join(temporaryDirectory, "lex-workbench-kept99");
  for (const folder of [stale, running, someoneElses]) {
    await mkdir(join(folder, "inside"), { recursive: true });
  }
  await utimes(stale, sevenHoursAgo, sevenHoursAgo);
  await utimes(someoneElses, sevenHoursAgo, sevenHoursAgo);

  const { code, output } = await runTests(await exampleTest(""), temporaryDirectory);

  assert.equal(code, 0, output);
  assert.match(output, /^ℹ pass 1$/m, "the example test ran");
  assert.deepEqual(
    (await readdir(temporaryDirectory)).sort(),
    ["lex-workbench-kept99", "lex-workbench-run-New123"],
    "the stale run folder is gone; a recent run's folder and other folders are kept",
  );
});
