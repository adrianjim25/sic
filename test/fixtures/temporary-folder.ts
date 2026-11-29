// Every temporary folder a test makes comes from here, and none outlives the
// test file that made it, whether its tests passed or failed. Node runs each
// test file in its own process: the first folder a process asks for makes one
// lex-workbench-* folder in the system's temporary directory, every folder it
// asks for is a fresh one inside that, and the whole lot is removed when the
// process exits or is stopped. Folders made at the top of a file, in a hook or
// inside a test are all removed the same way, so no caller has to clean up.
//
// Without this, each run left its copies behind, and on 2026-11-28 about
// 15,000 of them filled the temporary directory (#51). scripts/check-code.ts
// fails if a test makes a temporary folder any other way. Under `npm test`,
// scripts/run-tests.ts gives the whole run one temporary directory and removes
// it at the end, so a test process killed outright leaves nothing either.

import { mkdtempSync, rmSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

let parent: string | undefined;

/** A new, empty folder of the caller's own, removed when the test file's process exits. */
export async function temporaryFolder(): Promise<string> {
  return mkdtemp(join(parentFolder(), "folder-"));
}

/** This process's one folder in the system's temporary directory, made on first use. */
function parentFolder(): string {
  if (parent === undefined) {
    const made = mkdtempSync(join(tmpdir(), "lex-workbench-"));
    const remove = (): void => {
      try {
        rmSync(made, { recursive: true, force: true });
      } catch (error) {
        // A folder left behind fails the run, so the leak is seen, not silent.
        console.error(`could not remove the tests' temporary folder ${made}: ${String(error)}`);
        process.exitCode = 1;
      }
    };
    process.once("exit", remove);
    // Ctrl-C, or a stop from outside, ends the process without its exit step,
    // so each stop removes the folder first and then stops the process as it
    // would have. Only SIGKILL, which nothing can catch, still leaves it; then
    // scripts/run-tests.ts removes it with the rest of the run's folder.
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
      process.once(signal, () => {
        remove();
        process.kill(process.pid, signal);
      });
    }
    parent = made;
  }
  return parent;
}
