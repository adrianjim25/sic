// `npm test` (scripts/run-tests.ts) leaves no temporary folder behind, even
// when a test process is killed outright and cannot clean up itself (#51).
//
// The launcher is part of how the tests run, not of the tool, so neither
// agreed place (the Library build, the running tool) can observe it. These
// tests run it the way `npm test` does, on an example test file, with a
// temporary directory of their own standing in for the system's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { access, mkdir, readdir, readFile, readlink, utimes, writeFile } from "node:fs/promises";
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
import { readFile, writeFile } from "node:fs/promises";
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

// Whether a run's owner is still going is read from /proc, which only Linux has.
const NO_PROC = (await exists("/proc/self/stat")) ? false : "needs /proc (Linux)";
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A process's start time: field 22 of /proc/<pid>/stat, counting from the pid, after its name in brackets. */
async function startTimeOf(pid: number): Promise<string> {
  const stat = await readFile(`/proc/${pid}/stat`, "utf8");
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
  const startTime = fields[22 - 3];
  assert.ok(startTime, `/proc/${pid}/stat has a start time`);
  return startTime;
}

/** The pid, start time and pid namespace of a process that has since ended. */
async function endedProcess() {
  const child = spawn(process.execPath, ["-e", "setTimeout(() => {}, 60000)"]);
  const pid = child.pid;
  assert.ok(pid, "the short-lived process started");
  const startTime = await startTimeOf(pid);
  const ended = new Promise((resolve) => child.once("exit", resolve));
  child.kill("SIGKILL");
  await ended;
  return { pid, startTime, pidNamespace: await readlink("/proc/self/ns/pid") };
}

/** Makes a run folder as a run would leave it, with an owner record if given, last written to `age` ago. */
async function leftRunFolder(dir: string, name: string, owner: string | object | undefined, age: number) {
  const folder = join(dir, name);
  await mkdir(join(folder, "lex-workbench-abc123"), { recursive: true });
  if (owner !== undefined) {
    await writeFile(join(folder, "owner.json"), typeof owner === "string" ? owner : JSON.stringify(owner));
  }
  const when = new Date(Date.now() - age);
  await utimes(folder, when, when);
}

test("a run records which process owns its folder", { skip: NO_PROC }, async () => {
  const temporaryDirectory = await temporaryFolder();
  const witness = join(await temporaryFolder(), "owner.json");
  const copyOwner = `if (process.env.TMPDIR) await writeFile(${JSON.stringify(witness)}, await readFile(join(process.env.TMPDIR, "owner.json"), "utf8"));`;

  const { code, output } = await runTests(await exampleTest(copyOwner), temporaryDirectory);

  assert.equal(code, 0, output);
  const owner: unknown = JSON.parse(await readFile(witness, "utf8"));
  assert.ok(typeof owner === "object" && owner !== null, `the owner record is an object: ${JSON.stringify(owner)}`);
  assert.ok("pid" in owner && Number.isInteger(owner.pid) && owner.pid !== process.pid, "it names the launcher's pid");
  assert.ok("startTime" in owner && typeof owner.startTime === "string" && /^\d+$/.test(owner.startTime), "and its start time");
  assert.ok("pidNamespace" in owner && owner.pidNamespace === (await readlink("/proc/self/ns/pid")), "and its pid namespace");
});

test("a run removes another run's folder only when that run's process is gone, or the folder has no owner and is a week old", { skip: NO_PROC }, async () => {
  const temporaryDirectory = await temporaryFolder();
  const me = { pid: process.pid, startTime: await startTimeOf(process.pid), pidNamespace: await readlink("/proc/self/ns/pid") };
  const ended = await endedProcess();

  // Kept: this test process is alive, however long ago its folder was written to.
  await leftRunFolder(temporaryDirectory, "lex-workbench-run-Alive1", me, 8 * DAY);
  // Removed: its process has ended.
  await leftRunFolder(temporaryDirectory, "lex-workbench-run-Ended1", ended, MINUTE);
  // Removed: a live process has its pid, but started at another time, so it is not the owner.
  await leftRunFolder(temporaryDirectory, "lex-workbench-run-Reuse1", { ...me, startTime: "1" }, MINUTE);
  // Kept: its owner ran in another pid namespace, such as another sandbox, where this run cannot see it.
  await leftRunFolder(temporaryDirectory, "lex-workbench-run-Other1", { ...ended, pidNamespace: "pid:[1]" }, 7 * HOUR);
  // Kept, then removed: no owner record, or one that cannot be read, waits a week.
  await leftRunFolder(temporaryDirectory, "lex-workbench-run-NoOwn1", undefined, 6 * DAY);
  await leftRunFolder(temporaryDirectory, "lex-workbench-run-NoOwn2", undefined, 8 * DAY);
  await leftRunFolder(temporaryDirectory, "lex-workbench-run-Junk01", "not a record", 6 * DAY);
  await leftRunFolder(temporaryDirectory, "lex-workbench-run-Junk02", { pid: -1 }, 8 * DAY);
  // Kept: not a run folder.
  await leftRunFolder(temporaryDirectory, "lex-workbench-kept99", undefined, 8 * DAY);

  const { code, output } = await runTests(await exampleTest(""), temporaryDirectory);

  assert.equal(code, 0, output);
  assert.match(output, /^ℹ pass 1$/m, "the example test ran");
  assert.deepEqual((await readdir(temporaryDirectory)).sort(), [
    "lex-workbench-kept99",
    "lex-workbench-run-Alive1",
    "lex-workbench-run-Junk01",
    "lex-workbench-run-NoOwn1",
    "lex-workbench-run-Other1",
  ]);
});
