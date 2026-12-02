// The one command that starts the tool:
//
//   node src/main.ts [library folder] [--port N]
//
// It runs the Library build, then serves the result on the local machine only.
// The build runs at every start; nothing served is read back from a stored
// file (ADR 0004).

import { resolve } from "node:path";

import { buildLibrary } from "./library/build.ts";
import { CHECK_REPORT_FILE, PROVISION_LISTS_FOLDER, writeBuildFiles } from "./library/outputs.ts";
import { describeRecordReport, RECORD_FILE, reconcileRecord } from "./library/record.ts";
import { readWatch } from "./library/watch.ts";
import { AmendmentWatch } from "./library/amendment-watch.ts";
import { Legislature, LEGISLATURE_OFF, LEGISLATURE_STAND_IN_VARIABLE } from "./library/legislature.ts";
import { Additions } from "./library/additions.ts";
import { Suggestions } from "./library/suggestions.ts";
import type { FileProblems } from "./library/plain-files.ts";
import { STAND_IN_VARIABLE, standInOf } from "./library/opinions.ts";
import { serve } from "./server.ts";

const DEFAULT_LIBRARY = "library";
const DEFAULT_PORT = 4317;

async function main(args: string[]) {
  const { libraryDir, port } = parseArgs(args);

  const build = await buildLibrary(libraryDir);
  const { library } = build;
  const provisions = library.bodiesOfLaw.reduce((n, body) => n + body.provisions.length, 0);
  console.log(
    `Built the Library from ${libraryDir}: ${count(library.bodiesOfLaw.length, "body of law", "bodies of law")}, ${count(provisions, "provision", "provisions")}.`,
  );
  for (const report of build.checkReport.bodiesOfLaw) {
    if (report.definitionSetAside !== undefined) console.error(`${report.shortName}: ${report.definitionSetAside}`);
    if (report.problem !== undefined) console.error(`No text of ${report.shortName} is served: ${report.problem}`);
    for (const problem of report.amendments?.problems ?? []) console.error(`${report.shortName}: ${problem}`);
  }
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

  // Only tests set this: a stand-in on this machine answers for the Judiciary's site and CourtListener.
  const standInValue = process.env[STAND_IN_VARIABLE];
  const opinionStandIn = standInValue === undefined || standInValue === "" ? undefined : standInOf(standInValue);
  if (typeof opinionStandIn === "string") usage(opinionStandIn);
  if (opinionStandIn) console.log(`Opinions are fetched from the stand-in at ${opinionStandIn.origin}, not from the Judiciary's site or CourtListener.`);

  // Only tests set this too: a stand-in on this machine answers for the legislature's site, or "off" reads nothing.
  const legislatureValue = process.env[LEGISLATURE_STAND_IN_VARIABLE];
  const legislatureStandIn =
    legislatureValue === undefined || legislatureValue === "" ? undefined : legislatureValue === LEGISLATURE_OFF ? LEGISLATURE_OFF : standInOf(legislatureValue, LEGISLATURE_STAND_IN_VARIABLE);
  if (typeof legislatureStandIn === "string" && legislatureStandIn !== LEGISLATURE_OFF) usage(legislatureStandIn);
  if (legislatureStandIn === LEGISLATURE_OFF) console.log("The amendment watch reads nothing from the legislature's site in this run.");
  else if (legislatureStandIn) console.log(`The amendment watch reads the stand-in at ${legislatureStandIn.origin}, not the legislature's site.`);
  const amendmentWatch = new AmendmentWatch(libraryDir, library, watch, new Legislature(legislatureStandIn));

  const { server, url } = await serve(libraryDir, build, amendmentWatch, additions, suggestions, port, { opinionStandIn });
  console.log(`Reader: ${url}`);

  const stop = () => server.close(() => process.exit(0));
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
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

function parseArgs(args: string[]): { libraryDir: string; port: number } {
  let libraryDir = DEFAULT_LIBRARY;
  let port = DEFAULT_PORT;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--port") {
      port = Number(args[++i]);
      if (!Number.isInteger(port) || port < 0 || port > 65535) usage(`not a port: ${args[i]}`);
    } else if (arg.startsWith("-")) {
      usage(`unknown option: ${arg}`);
    } else {
      libraryDir = arg;
    }
  }
  return { libraryDir: resolve(libraryDir), port };
}

function usage(problem: string): never {
  console.error(`${problem}\nUsage: node src/main.ts [library folder] [--port N]`);
  process.exit(2);
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error instanceof Error ? `${error.name}: ${error.message}` : error);
  process.exit(1);
});

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
