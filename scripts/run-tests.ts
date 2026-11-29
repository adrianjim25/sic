// Runs the tests (`npm test`) so that no temporary folder outlives the run,
// however the run ends (#51). Each test file cleans up its own folders
// (test/fixtures/temporary-folder.ts), but a test process that is killed
// outright, by SIGKILL or for running out of memory, cleans up nothing. So this
// gives the whole run one lex-workbench-run-* folder as its temporary
// directory: every test process, and every program a test starts, makes its
// temporary folders inside it, and this removes it once `node --test` has
// ended, whatever way it ended.
//
// If this itself is killed outright, its folder stays behind. So each run
// writes in its folder which process owns it (its pid, and when that process
// started), and first removes the run folders of this user's whose owner has
// provably ended: no process has that pid, or the one that has it started at
// another time. How long a folder has gone unwritten proves nothing, since a
// run can sit idle, suspended or in --watch for hours. A folder whose owner
// this cannot tell, because it has no readable record or ran in another pid
// namespace such as another sandbox, is removed only once it is a week old.
//
//   node scripts/run-tests.ts [node --test options, as --name=value] [test files]

import { spawn } from "node:child_process";
import { lstat, mkdtemp, readdir, readFile, readlink, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const RUN_FOLDER_PREFIX = "lex-workbench-run-";
// mkdtemp adds six letters or digits to the prefix.
const RUN_FOLDER_NAME = /^lex-workbench-run-[A-Za-z0-9]{6}$/;
const OWNER_RECORD = "owner.json";
const UNKNOWN_OWNER_WAIT_MS = 7 * 24 * 60 * 60 * 1000;
const ALL_TESTS = "test/**/*.test.ts";

/** The process that made a run folder. Start time and pid namespace are read from /proc, which only Linux has. */
interface Owner {
  pid: number;
  startTime?: string;
  pidNamespace?: string;
}

const systemTemporaryDirectory = tmpdir();
const me: Owner = {
  pid: process.pid,
  startTime: await startTimeOf(process.pid),
  pidNamespace: await readlink("/proc/self/ns/pid").catch(() => undefined),
};
await removeAbandonedRunFolders(systemTemporaryDirectory);
const runFolder = await mkdtemp(join(systemTemporaryDirectory, RUN_FOLDER_PREFIX));
await writeFile(join(runFolder, OWNER_RECORD), JSON.stringify(me));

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

/** Removes this user's lex-workbench-run-* folders whose run has ended (see the top of this file). */
async function removeAbandonedRunFolders(dir: string): Promise<void> {
  const uid = process.getuid?.();
  for (const name of await readdir(dir)) {
    if (!RUN_FOLDER_NAME.test(name)) continue;
    const path = join(dir, name);
    try {
      const info = await lstat(path);
      if (!info.isDirectory() || (uid !== undefined && info.uid !== uid)) continue;
      const owner = await readOwner(path);
      const state = owner ? await ownerState(owner) : "unknown";
      const abandoned = state === "ended" || (state === "unknown" && Date.now() - info.mtimeMs > UNKNOWN_OWNER_WAIT_MS);
      if (abandoned) await rm(path, { recursive: true, force: true });
    } catch (error) {
      // Another run may have removed it first. Any other failure is reported,
      // and the tests still run.
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        console.error(`could not remove the stale test folder ${path}: ${String(error)}`);
      }
    }
  }
}

/** A run folder's owner record, if it has one in the shape this writes. Another program may have written it. */
async function readOwner(folder: string): Promise<Owner | undefined> {
  let stored: unknown;
  try {
    stored = JSON.parse(await readFile(join(folder, OWNER_RECORD), "utf8"));
  } catch {
    return undefined;
  }
  if (typeof stored !== "object" || stored === null || !("pid" in stored)) return undefined;
  const { pid } = stored;
  const startTime = "startTime" in stored ? stored.startTime : undefined;
  const pidNamespace = "pidNamespace" in stored ? stored.pidNamespace : undefined;
  // A pid of 0 or below would signal a whole group of processes below.
  if (typeof pid !== "number" || !Number.isSafeInteger(pid) || pid <= 0) return undefined;
  if (startTime !== undefined && typeof startTime !== "string") return undefined;
  if (pidNamespace !== undefined && typeof pidNamespace !== "string") return undefined;
  return { pid, startTime, pidNamespace };
}

/** Whether a run folder's owner has provably ended, is provably still going, or this cannot tell. */
async function ownerState(owner: Owner): Promise<"ended" | "running" | "unknown"> {
  // In another pid namespace, the same pid is a different process.
  if (owner.pidNamespace !== me.pidNamespace) return "unknown";
  try {
    process.kill(owner.pid, 0);
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ESRCH" ? "ended" : "unknown";
  }
  // A process has that pid. It is the owner if it started when the owner did.
  const startTime = await startTimeOf(owner.pid);
  if (owner.startTime === undefined || startTime === undefined) return "unknown";
  return startTime === owner.startTime ? "running" : "ended";
}

/** When a process started, in clock ticks since boot: field 22 of /proc/<pid>/stat. Undefined without /proc. */
async function startTimeOf(pid: number): Promise<string | undefined> {
  try {
    const stat = await readFile(`/proc/${pid}/stat`, "utf8");
    // Field 2, the process's name, is in brackets and may hold spaces, so count from after it.
    return stat.slice(stat.lastIndexOf(")") + 2).split(" ")[22 - 3];
  } catch {
    return undefined;
  }
}
