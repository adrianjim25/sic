// The trial build's command (issue #87), which an agent runs as often as it
// needs while it writes a body of law's definition:
//
//   npm run trial -- <short name> [library folder]
//
// It runs the Library build's own split and checks for that one body of law,
// without its amendment register (library/trial.ts), and writes its report in
// the library folder's trial/ folder. It serves nothing and writes none of the
// build's records. It ends with a failure when any check fails, each failure
// with its page and line where it is at one place.

import { relative, resolve } from "node:path";

import { isShortName } from "./library/review.ts";
import { UNSIGNED_SERVES_NOTHING } from "./library/outputs.ts";
import { visible } from "./library/showable.ts";
import { describeFailure, notAShortName, trialBuild, writeTrialReport } from "./library/trial.ts";

const DEFAULT_LIBRARY = "library";
const USAGE = "Usage: npm run trial -- <short name> [library folder]";

async function main(args: string[]): Promise<number> {
  const options = args.filter((arg) => arg.startsWith("-"));
  const operands = args.filter((arg) => !arg.startsWith("-"));
  if (options.length > 0 || operands.length < 1 || operands.length > 2) return usage("the trial build needs a body of law's short name, and may name the library folder");
  const [shortName, library] = operands;
  const libraryDir = resolve(library ?? DEFAULT_LIBRARY);

  // A short name that is a path is refused, with no report written.
  if (!isShortName(shortName)) return usage(notAShortName(shortName));
  const trial = await trialBuild(libraryDir, shortName);
  const report = await writeTrialReport(libraryDir, trial);
  if (trial.passed) console.log(`Trial build of ${shortName}: passed.`);
  else {
    console.error(`Trial build of ${shortName}: failed.`);
    for (const failure of trial.failures) console.error(describeFailure(failure));
  }
  if (trial.report?.unsigned !== undefined) console.log(`${trial.report.file} is not signed yet. ${UNSIGNED_SERVES_NOTHING}`);
  // A refused reading stops no build, so the agent that wrote it is told here.
  if (trial.report?.reading?.refused !== undefined) console.error(`The agent's reading is not used: ${visible(trial.report.reading.refused)}`);
  const shown = relative(process.cwd(), report);
  console.log(`The trial's report is in ${shown.startsWith("..") ? report : shown}. A trial build vouches for nothing and serves nothing.`);
  return trial.passed ? 0 : 1;
}

function usage(problem: string): number {
  console.error(`${problem}\n${USAGE}`);
  return 2;
}

process.exitCode = await main(process.argv.slice(2));
