// Runs the tests (`npm test`) so that no temporary folder outlives the run,
// however the run ends (#51). Each test file cleans up its own folders
// (test/fixtures/temporary-folder.ts), but a test process that is killed
// outright, by SIGKILL or for running out of memory, cleans up nothing. So this
// gives the whole run one lex-workbench-run-* folder as its temporary
// directory: every test process, and every program a test starts, makes its
// temporary folders inside it, and this removes it once `node --test` has
// ended, whatever way it ended.
//
// If this itself is killed outright, its folder stays behind. So it first
// removes every lex-workbench-run-* folder of this user's that nothing has
// written to for STALE_AFTER_MS. A run's folder is written to each time a test
// file starts, and the whole suite takes minutes, so a folder that old belongs
// to no run still going.
//
//   node scripts/run-tests.ts [node --test options, as --name=value] [test files]

import { spawn } from "node:child_process";
import { lstat, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const RUN_FOLDER_PREFIX = "lex-workbench-run-";
// mkdtemp adds six letters or digits to the prefix.
const RUN_FOLDER_NAME = /^lex-workbench-run-[A-Za-z0-9]{6}$/;
const STALE_AFTER_MS = 6 * 60 * 60 * 1000;
const ALL_TESTS = "test/**/*.test.ts";

const systemTemporaryDirectory = tmpdir();
await removeStaleRunFolders(systemTemporaryDirectory);
const runFolder = await mkdtemp(join(systemTemporaryDirectory, RUN_FOLDER_PREFIX));

// Test files named on the command line replace the default of all of them.
const args = process.argv.slice(2);
const filesNamed = args.some((arg) => !arg.startsWith("-"));
const child = spawn(process.execPath, ["--test", ...args, ...(filesNamed ? [] : [ALL_TESTS])], {
  stdio: "inherit",
  env: { ...process.env, TMPDIR: runFolder, TEMP: runFolder, TMP: runFolder },
});

// Ctrl-C reaches the test processes by itself. A stop sent to this process
// alone is passed on. Either way this waits for the tests to end, then cleans up.
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(signal, () => child.kill(signal));
}

// A run ended by a signal has no exit code, and counts as failed.
const code = await new Promise<number>((resolve) => {
  child.once("exit", (exitCode) => resolve(exitCode ?? 1));
  child.once("error", (error) => {
    console.error(`could not start the tests: ${error.message}`);
    resolve(1);
  });
});
let removed = true;
try {
  await rm(runFolder, { recursive: true, force: true });
} catch (error) {
  // A folder left behind fails the run, so the leak is seen, not silent.
  console.error(`could not remove the test run's temporary folder ${runFolder}: ${String(error)}`);
  removed = false;
}
process.exitCode = removed ? code : 1;

/** Removes this user's lex-workbench-run-* folders that no run has written to for STALE_AFTER_MS. */
async function removeStaleRunFolders(dir: string): Promise<void> {
  const now = Date.now();
  const me = process.getuid?.();
  for (const name of await readdir(dir)) {
    if (!RUN_FOLDER_NAME.test(name)) continue;
    const path = join(dir, name);
    try {
      const info = await lstat(path);
      const mine = me === undefined || info.uid === me;
      if (info.isDirectory() && mine && now - info.mtimeMs > STALE_AFTER_MS) {
        await rm(path, { recursive: true, force: true });
      }
    } catch (error) {
      // Another run may have removed it first. Any other failure is reported,
      // and the tests still run.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        console.error(`could not remove the stale test folder ${path}: ${String(error)}`);
      }
    }
  }
}
