// What the tool reads to serve the Library, in the order a start reads it: the
// Library build, the record and the build's files it writes, the watch, the
// lawyer's additions and the agents' suggestions. A start runs it once; the
// running tool runs it again after every signing in the browser (issue #191,
// 2a), so what it serves is always what a fresh start would serve (ADR 0004).
// It prints what it finds in the terminal, in the same words each time.

import { buildLibrary, type LibraryBuild } from "./library/build.ts";
import { startUpProblems } from "./library/inbox.ts";
import { CHECK_REPORT_FILE, PROVISION_LISTS_FOLDER, writeBuildFiles } from "./library/outputs.ts";
import { describeRecordReport, RECORD_FILE, reconcileRecord } from "./library/record.ts";
import { readWatch, type Watch } from "./library/watch.ts";
import { Additions } from "./library/additions.ts";
import { Suggestions } from "./library/suggestions.ts";
import type { FileProblems } from "./library/plain-files.ts";

/** Only tests set this: how long, in milliseconds, a load waits after reading the watch. */
export const PAUSE_AFTER_WATCH_READ_VARIABLE = "LEX_WORKBENCH_PAUSE_AFTER_WATCH_READ_MS";

export interface Loaded {
  build: LibraryBuild;
  watch: Watch;
  additions: Additions;
  suggestions: Suggestions;
}

export async function loadLibrary(libraryDir: string): Promise<Loaded> {
  const build = await buildLibrary(libraryDir);
  const { library } = build;
  const provisions = library.bodiesOfLaw.reduce((n, body) => n + body.provisions.length, 0);
  console.log(
    `Built the Library from ${libraryDir}: ${count(library.bodiesOfLaw.length, "body of law", "bodies of law")}, ${count(provisions, "provision", "provisions")}.`,
  );
  // The Review inbox lists these same lines under "Problem".
  for (const { line } of startUpProblems(build)) console.error(line);
  // Neither file is read to serve anything (ADR 0004), so one that cannot be read or written is reported and the Reader is still served.
  try {
    console.log(describeRecordReport(await reconcileRecord(libraryDir, library)));
  } catch (error) {
    console.error(`The Library record, ${RECORD_FILE}, could not be checked or written: ${messageOf(error)} The Reader is served all the same.`);
  }
  try {
    await writeBuildFiles(libraryDir, build);
    console.log(`The check report is in ${CHECK_REPORT_FILE}, and the list of provisions found is in ${PROVISION_LISTS_FOLDER}/.`);
  } catch (error) {
    console.error(`The check report, ${CHECK_REPORT_FILE}, or the lists in ${PROVISION_LISTS_FOLDER}/ could not be written: ${messageOf(error)} The Reader is served all the same.`);
  }

  const watch = await readWatch(libraryDir, library);
  for (const [shortName, body] of watch) {
    if (body.unreadable !== undefined) console.error(`The amendment watch's file for ${shortName} could not be read: ${body.unreadable}`);
    for (const problem of body.problems) console.error(`${shortName}: ${problem}`);
  }

  // Only tests set this: a pause after the watch is read, the moment a watch edit made meanwhile must not be lost (issue #191).
  const pause = Number(process.env[PAUSE_AFTER_WATCH_READ_VARIABLE] ?? 0);
  if (pause > 0) await new Promise((resolve) => setTimeout(resolve, pause));

  const additions = await Additions.read(libraryDir, library);
  reportFileProblems("additions file", additions.problems());

  // A suggestion whose case is pinned from it counts as accepted (issue #72).
  const suggestions = await Suggestions.read(libraryDir, library, additions);
  reportFileProblems("suggestions file", suggestions.problems());

  // The kept copies of opened suggestions are checked as the pinned cases' are (issue #71).
  await additions.keptCopies.check(suggestions.keptFingerprints());
  const keptProblems = { changed: "no longer matches its fingerprint", missing: "is missing", unreadable: "could not be read" };
  for (const sha256 of new Set([...additions.keptFingerprints(), ...suggestions.keptFingerprints()])) {
    const state = additions.keptCopies.stateOf(sha256);
    if (state !== "matches") console.error(`The kept copy of an opinion, ${sha256}.pdf, ${keptProblems[state]}.`);
  }
  return { build, watch, additions, suggestions };
}

/** What could not be used in each body of law's plain file of one kind, such as its "additions file". */
function reportFileProblems(file: string, problems: FileProblems[]): void {
  for (const body of problems) {
    if (body.unreadable !== undefined) console.error(`The ${file} for ${body.shortName} could not be read: ${body.unreadable}`);
    for (const problem of body.problems) console.error(`${body.shortName}: ${problem}`);
  }
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
