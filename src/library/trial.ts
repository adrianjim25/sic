// The trial build (issue #87; GLOSSARY.md): the build's own split and checks
// for one body of law, run by an agent as often as it needs, before the
// lawyer signs its amendment register.
//
// It has no logic of its own. It is the Library build, run with that one body
// of law read without its register (buildLibrary's `trial`): its base text is
// read once its signed fingerprint verifies (ADR 0004), or while it has no
// signature file at all, as the agent finds a PDF the lawyer signs at the end
// (issue #192); one whose signature does not verify is refused. It is then split,
// checked word for word against a second reading, its cross-reference
// examples checked, the defined terms of its agent's reading checked and the
// sweep run, and its cross-references found against
// the bodies of law the Library serves and itself. It passes when the build
// would serve it under a register that names its base text. A body of law
// that already has a register is read without it too: the register is not
// checked, and no amendment is applied, so the trial shows the base text and
// the definition alone.
//
// It vouches for nothing and serves nothing. It writes none of the build's
// records, only its own report for the agent, in the library folder's trial/
// folder, which keeps itself out of git. Nothing in the tool reads it back.

import { lstat, mkdir } from "node:fs/promises";

import { writeInPlace } from "./write-in-place.ts";
export { writeInPlace };
import { join } from "node:path";

import type { BaseTextReport, BuiltBodyOfLaw, LibraryBuild, NumberedText, PlaceInText } from "./build.ts";
import { addressesOf, BODIES_FOLDER, BuildError, buildLibrary } from "./build.ts";
import { formatAddress } from "./address.ts";
import { isShortName } from "./review.ts";
import type { CrossReference, Target } from "./cross-references.ts";
import { formatBaseTextReport, formatProvisionList } from "./outputs.ts";
import { titlesUsedElsewhere } from "./defined-terms.ts";

/** The folder inside a library folder that holds the trial build's reports. */
export const TRIAL_FOLDER = "trial";

/** One check the trial failed, with its place in the base text when it is at one. */
export interface TrialFailure {
  problem: string;
  at?: PlaceInText;
}

export interface TrialBuild {
  shortName: string;
  passed: boolean;
  /** Each check that failed. Empty when it passed. */
  failures: TrialFailure[];
  /** The build's own report on the body of law, as the check report would give it, when the library holds it. */
  report?: BaseTextReport;
  /** The body of law as split, with the cross-references found in it, when it passed. */
  body?: BuiltBodyOfLaw;
}

export function notAShortName(name: string): string {
  return `"${name}" is not a body of law's short name: a short name is lowercase letters, digits and "-", starts with a letter or digit, is at most 100 characters, and is never a path.`;
}

/** Runs the trial build of one body of law in a library folder. It writes nothing. */
export async function trialBuild(libraryDir: string, shortName: string, { now = new Date() }: { now?: Date } = {}): Promise<TrialBuild> {
  if (!isShortName(shortName)) return { shortName, passed: false, failures: [{ problem: notAShortName(shortName) }] };
  let build: LibraryBuild;
  try {
    build = await buildLibrary(libraryDir, { now, trial: shortName });
  } catch (error) {
    // A problem that stops the whole build stops the trial too. A fault between two definitions does not: each body is
    // set aside with a problem of its own (issue #119).
    if (!(error instanceof BuildError)) throw error;
    return { shortName, passed: false, failures: [{ problem: error.message, ...(error.at ? { at: error.at } : {}) }] };
  }
  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === shortName);
  if (!report) {
    return { shortName, passed: false, failures: [{ problem: `The library holds no body of law ${shortName}: there is no folder ${BODIES_FOLDER}/${shortName}.` }] };
  }
  if (report.problem !== undefined) {
    // Heading checks fail together, each at its own place, so the agent corrects the definition in one round (issue #195).
    const failures = report.headingFailures ?? [{ problem: report.problem, ...(report.problemAt ? { at: report.problemAt } : {}) }];
    return { shortName, passed: false, failures, report };
  }
  const body = build.library.bodiesOfLaw.find((b) => b.shortName === shortName);
  if (!body) throw new Error(`The build served no text of ${shortName}, and gave no reason.`);
  return { shortName, passed: true, failures: [], report, body };
}

/** A failure as one line: its page and line first, when it has them, saying when the line is counted in the second reading. */
export function describeFailure({ problem, at }: TrialFailure): string {
  if (!at) return problem;
  return `Page ${at.page}, line ${at.line}${at.inSecondReading ? " of the second reading" : ""}: ${problem}`;
}

/** The trial build's report, as Markdown for the agent. */
export function formatTrialReport(trial: TrialBuild): string {
  const { shortName, report, body } = trial;
  const out = [
    `# Trial build of ${shortName}`,
    "",
    `This is a trial build: the Library build's own split and checks for ${shortName}, without its amendment register. It vouches for nothing and needs no amendment register. It serves nothing, signs nothing, and writes none of the build's records. This report is for the agent: it is not committed, and the tool never reads it back.`,
    "",
    `Result: ${trial.passed ? "passed" : "failed"}.`,
  ];
  if (trial.failures.length > 0) {
    out.push("", "## Failures", "", "Each check that failed, with its page and line in the base text where it is at one place. A mechanical check's line is counted in its second reading (see \"Mechanical check\" below for how it was read):", "");
    out.push(...trial.failures.map((failure) => `- ${describeFailure(failure)}`));
  }
  if (body) {
    const found = [...body.ruleGroups, ...body.provisions].sort(inOrderOf(body)).flatMap((numbered) =>
      numbered.crossReferences.map((reference) => `- ${formatAddress(numbered.address)}: "${reference.words}" ${describeReference(reference)}`),
    );
    out.push(
      "",
      "## Cross-references found",
      "",
      `Each place the text of ${shortName} names something, found by its definition's patterns against the bodies of law the Library serves and ${shortName} itself:`,
      "",
      ...(found.length > 0 ? found : ["None."]),
    );
  }
  if (body) {
    const titles = titlesUsedElsewhere(body);
    out.push(
      "",
      "## Titles other provisions use",
      "",
      "A starting list for governed terms: each provision's and rule group's title whose words other provisions use, capitals aside, with the number of those provisions. It is a hint, never a rule: most are ordinary words, and none need be declared.",
      "",
      ...(titles.length > 0 ? titles.map(({ address, title, provisions }) => `- ${address} "${title}": ${provisions}`) : ["None."]),
    );
  }
  if (report) {
    const lists: [string, string[]][] = [
      ["Lines that open like the heading of a provision found elsewhere, read as text, such as a reference wrapped to a line's start", (report.wrappedReferences ?? []).map(({ page, line, words }) => `- page ${page}, line ${line}: ${words}`)],
      ["Lines the definition declares are not headings", (report.notHeadings ?? []).map(({ page, line, words }) => `- page ${page}, line ${line}: ${words}`)],
      ["Units the definition declares have no provision", (report.emptyUnits ?? []).map(({ level, number }) => `- ${level} ${number}`)],
      ["Provision numbers that skip a whole number or go down, as a heading misprinted or missing would leave them", (report.numberSkips ?? []).map(({ after, number, goesDown }) => `- ${number} follows ${after}${goesDown ? ", going down" : ""}`)],
      ["Inciso labels printed inside a line right after a sentence's end, next in their sequence, read as text", (report.labelsInsideLines ?? []).map(({ number, label }) => `- ${number}: ${label}`)],
      ["Lines printed at none of the positions the definition gives, such as a centred line, a table, or a heading with no heading word", (report.offPositions ?? []).map(({ page, line, words, fromLeftEdge }) => `- page ${page}, line ${line}, ${fromLeftEdge} points from the left edge: ${words}`)],
    ];
    const listed = lists.filter(([, items]) => items.length > 0).flatMap(([heading, items]) => ["", `${heading}:`, "", ...items]);
    if (listed.length > 0) out.push("", "## To check against the PDF", ...listed);
  }
  if (report) out.push("", "## The build's report", "", ...formatBaseTextReport(report).map((line) => (line.startsWith("#") ? `#${line}` : line)));
  if (body && report) out.push("", "## Headings found", "", formatProvisionList(body, report.file).trimEnd());
  return out.join("\n").trimEnd() + "\n";
}

/** Writes the trial build's report into the library folder's trial/ folder, which keeps itself out of git. Returns its path. */
export async function writeTrialReport(libraryDir: string, trial: TrialBuild): Promise<string> {
  // The report's file is named by the short name: one that is a path could write anywhere, as over the check report.
  if (!isShortName(trial.shortName)) throw new Error(notAShortName(trial.shortName));
  const folder = join(libraryDir, TRIAL_FOLDER);
  await mkdir(folder, { recursive: true });
  // Files on this computer are not the tool's own (ADR 0004): a trial/ that is a link could carry the report anywhere.
  if (!(await lstat(folder)).isDirectory()) {
    throw new Error(`${TRIAL_FOLDER} is not a folder of its own in ${libraryDir}: it is a link or a file, and no trial report is written through it.`);
  }
  await writeInPlace(join(folder, ".gitignore"), "*\n");
  const path = join(folder, `${trial.shortName}.md`);
  await writeInPlace(path, formatTrialReport(trial));
  return path;
}


/** Orders a body of law's rule groups and provisions as its text does, each rule group just before its first member. */
function inOrderOf(body: BuiltBodyOfLaw): (a: NumberedText, b: NumberedText) => number {
  const order = new Map(addressesOf(body).map((address, i) => [address, i]));
  const at = (numbered: NumberedText) => order.get(formatAddress(numbered.address)) ?? 0;
  return (a, b) => at(a) - at(b);
}

/** What a cross-reference names, as the agent reads it. */
function describeReference(reference: CrossReference): string {
  switch (reference.kind) {
    case "refers":
      return `names ${reference.targets.map(describeTarget).join(", ")}`;
    case "outside":
      return `names ${reference.body}, which the Library does not hold`;
    case "body of law":
      return `names the body of law ${reference.bodyOfLaw}`;
    case "set aside":
      return `names ${reference.bodyOfLaw}, whose text is set aside`;
    case "points back":
      return "points back to an earlier reference";
    case "cite not held":
      return `names the cite ${reference.cite}, which no provision in the Library carries`;
  }
}

function describeTarget(target: Target): string {
  const address = formatAddress(target.address);
  switch (target.status) {
    case "found":
      return address;
    case "missing":
      return `${address}, which no provision has`;
    case "inciso not found":
      return `${address}, which has no inciso ${target.inciso}`;
    case "member not determined":
      return `${target.inciso} of the rule group ${address}, member not determined`;
  }
}
