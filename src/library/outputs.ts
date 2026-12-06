// The two files the build leaves for the lawyer beside the Library record:
//
// - provisions/<short name>.txt, the plain list of every heading the build
//   found, in order, with its pages, to review once against the PDF's headings;
// - check-report.md, what the build did to each base text: the fingerprint
//   the lawyer signed that it matched, the amendment register it is served
//   under, how it was read,
//   which declared rules set lines aside and how many, and anything the
//   lawyer should check against the PDF.
//
// Neither is ever read back. Each start writes them again from the build, and
// leaves a file untouched when its contents have not changed.

import { describeWhereItApplies } from "./defined-terms.ts";
import { READING_FILE } from "./definition-file.ts";
import { visible } from "./showable.ts";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import type { BaseTextReport, BuiltBodyOfLaw, CheckReport, LibraryBuild, NumberedText, StructureUnit } from "./build.ts";
import { pathsBefore, unitsEntered } from "./build.ts";
import type { SetAsideRule } from "./definition.ts";
import type { JoinedPair } from "./line-end-hyphens.ts";
import type { AmendmentsReport } from "./amendments.ts";
import type { RegisterContents } from "./register.ts";
import { describeTouch, LANGUAGES } from "./register.ts";
import { writeInPlace } from "./trial.ts";

/** What a trial build says of a base text the lawyer has not signed yet (issue #192). */
export const UNSIGNED_SERVES_NOTHING = "Nothing of it is served until the lawyer signs it on its review page.";

export const PROVISION_LISTS_FOLDER = "provisions";
export const CHECK_REPORT_FILE = "check-report.md";

/** Writes the provision lists and the check report into the library folder. */
export async function writeBuildFiles(libraryDir: string, build: LibraryBuild): Promise<void> {
  await mkdir(join(libraryDir, PROVISION_LISTS_FOLDER), { recursive: true });
  for (const body of build.library.bodiesOfLaw) {
    const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === body.shortName);
    if (!report) throw new Error(`The check report has nothing on ${body.shortName}.`);
    await writeIfChanged(join(libraryDir, PROVISION_LISTS_FOLDER, `${body.shortName}.txt`), formatProvisionList(body, report.file));
  }
  await writeIfChanged(join(libraryDir, CHECK_REPORT_FILE), formatCheckReport(build.checkReport));
}

async function writeIfChanged(path: string, contents: string): Promise<void> {
  let stored: string | undefined;
  try {
    stored = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (stored !== contents) await writeInPlace(path, contents);
}

/** Every heading of one body of law as the build found it, in order, with the pages each provision came from, or that a later law added it. */
export function formatProvisionList(body: BuiltBodyOfLaw, file: string): string {
  const groupOf = new Map(body.ruleGroups.flatMap((group) => group.members.map((member) => [member, group])));
  const out: string[] = [
    `${body.title} (${body.shortName})`,
    "",
    `Every heading the Library build found in ${file}, in order, with the pages each came from, or that a later law added it.`,
    "Review it once against the headings of the PDF.",
    "",
    "Headings found:",
    ...headingCounts(body).map((line) => `  ${line}`),
    "",
  ];

  let previous: StructureUnit[] = [];
  const shown = new Set<string>();
  const enter = (path: StructureUnit[]) => {
    for (const { unit, depth } of unitsEntered(previous, path)) out.push(`${"  ".repeat(depth)}${unit.number === "" ? unit.name : `${unit.level} ${unit.number}. ${unit.name}`}`);
    previous = path;
  };
  for (const provision of body.provisions) {
    for (const path of pathsBefore(body, provision)) enter(path);

    const indent = "  ".repeat(provision.structure.length);
    const group = groupOf.get(provision.address.number);
    if (group && !shown.has(group.address.number)) {
      shown.add(group.address.number);
      out.push(`${indent}${heading(body, group)}, a rule group`);
    }
    out.push(`${group ? indent + "  " : indent}${heading(body, provision)}`);
  }
  for (const path of pathsBefore(body)) enter(path);
  return out.join("\n") + "\n";
}

function headingCounts(body: BuiltBodyOfLaw): string[] {
  // A unit is counted once however many provisions it holds.
  const units = new Map<string, Set<string>>();
  for (const provision of body.provisions) {
    for (const [depth, unit] of provision.structure.entries()) {
      const key = provision.structure.slice(0, depth + 1).map((u) => `${u.level} ${u.number || u.name}`).join(" / ");
      const seen = units.get(unit.level) ?? new Set<string>();
      seen.add(key);
      units.set(unit.level, seen);
    }
  }
  const lines = [...units].map(([level, seen]) => `${level}: ${seen.size}`);

  const members = new Set(body.ruleGroups.flatMap((group) => group.members));
  const standAlone = body.provisions.filter((p) => !members.has(p.address.number)).length;
  if (body.ruleGroups.length === 0) {
    lines.push(`${body.provisionWord}: ${body.provisions.length}`);
  } else {
    lines.push(
      `${body.provisionWord}: ${body.ruleGroups.length + standAlone} (${body.ruleGroups.length} rule groups with ${members.size} provisions beneath them, and ${standAlone} that stand alone)`,
    );
  }
  return lines;
}

function heading(body: BuiltBodyOfLaw, numbered: NumberedText): string {
  if (numbered.pages.length === 0) return `${body.provisionWord} ${numbered.address.number}. ${numbered.title} (${ADDED_LATER})`;
  const [first, last] = [numbered.pages[0], numbered.pages.at(-1) ?? numbered.pages[0]];
  const pages = first === last ? `p. ${first}` : `pp. ${pageRange(first, last)}`;
  return `${body.provisionWord} ${numbered.address.number}. ${numbered.title} (${pages})`;
}

/** What stands for the pages of a provision an approved amendment added: no page of the base text holds it. */
const ADDED_LATER = "added by a later law; on no page of the base text";

function pageRange(first: number, last: number): string {
  return first === last ? `${first}` : `${first}–${last}`;
}

/** The check report as Markdown, for the lawyer to read in git or on GitHub. */
function formatCheckReport(report: CheckReport): string {
  const out = [
    "# Check report",
    "",
    "What the last Library build did to each base text. The tool writes this file at every start; it is never read back.",
  ];
  for (const body of report.bodiesOfLaw) out.push("", ...formatBaseTextReport(body));
  return out.join("\n") + "\n";
}

/** One base text's part of the check report. The trial build's report shows it too (trial.ts). */
export function formatBaseTextReport(report: BaseTextReport): string[] {
  const out = [`## ${report.shortName}: ${report.file}`, ""];
  if (report.definitionSetAside !== undefined) out.push(report.definitionSetAside, "");
  if (report.signed !== undefined) {
    out.push(`Signed fingerprint: SHA-256 ${report.signed.sha256}, signed on ${report.signed.signedOn}; the file matches it.`, "");
  }
  if (report.unsigned !== undefined) out.push(`Not signed yet: SHA-256 ${report.unsigned.sha256}. ${UNSIGNED_SERVES_NOTHING}`, "");
  if (report.register !== undefined) out.push(...formatRegister(report.register), "");
  if (report.amendments !== undefined) out.push(...formatAmendments(report.amendments), "");
  if (report.extraction !== undefined) out.push(`Read with: ${report.extraction}`, "");
  if (report.pagesWithoutWords !== undefined) out.push(`Pages with no words on them, which may be blank or scanned: ${report.pagesWithoutWords.join(", ")}.`, "");
  if (report.check !== undefined) {
    const { passed, on, reading } = report.check;
    out.push(`Mechanical check: ${passed ? "passed" : "failed"} on ${on}, against ${reading}.`, "");
  }
  if (report.problem !== undefined) {
    out.push(`**Not built.** No text of ${report.shortName} is in the Library: ${report.problem}`);
    // A base text that was read and split, then failed the check, keeps the
    // rest of its report: what the split did is where to look for the cause.
    if (report.check === undefined) return out;
    out.push("");
  }

  if (report.setAside.length === 0) {
    out.push("No declared rule sets lines aside.");
  } else {
    out.push(
      "Lines set aside by the definition's declared rules, never part of a provision:",
      "",
      "| Rule | Kind | Pages | Lines it takes | Lines with words taken |",
      "|---|---|---|---|---|",
      ...report.setAside.map(
        ({ kind, rule, lines }) =>
          `| ${rule.name} | ${kind} | ${rule.pages ? pageRange(rule.pages.first, rule.pages.last) : "every page"} | ${linesTaken(rule)} | ${lines} |`,
      ),
    );
  }
  if (report.spacingFixes.length > 0) {
    out.push(
      "",
      "Words the base text prints with a gap inside, read whole by the definition's declared fixes. The mechanical check's second reading confirms each:",
      "",
      ...report.spacingFixes.map(({ page, printed, reads }) => `- page ${page}: "${printed}" read as "${reads}"`),
    );
  }
  if (report.lineEndHyphens !== undefined) {
    const { declared, settled } = report.lineEndHyphens;
    const pairs = (joined: JoinedPair[]) => joined.map(({ before, after, served }) => `- "${before}-" / "${after}" served as "${served}"`);
    out.push(
      "",
      `Words broken across two lines with a hyphen, joined into one (ADR 0011). ${declared.length === 1 ? "1 pair the definition declares" : `${declared.length} pairs the definition declares`}:`,
      "",
      ...(declared.length > 0 ? pairs(declared) : ["None."]),
      "",
      `${settled.length === 1 ? "1 pair" : `${settled.length} pairs`} the text settles, by the one of the two forms it prints whole elsewhere:`,
      "",
      ...(settled.length > 0 ? pairs(settled) : ["None."]),
    );
  }
  if (report.footnoteMarkers !== undefined) {
    out.push(
      "",
      "Footnote markers the base text prints glued to a word, dropped by the definition's declared markers. The mechanical check's second reading shows each in the same place:",
      "",
      ...report.footnoteMarkers.map(({ page, printed, marker }) => `- page ${page}: "${marker}" dropped from "${printed}"`),
    );
  }
  if (report.compilersNotesInText !== undefined) {
    out.push(
      "",
      "Compiler's notes found inside provisions by the words that open and close them. Each is shown on its provision's card, never as its words:",
      "",
      ...report.compilersNotesInText.map(({ markName, address, page, words }) => `- ${address}, page ${page} (${markName}): ${words}`),
    );
  }
  if (report.withoutSecondCite !== undefined) {
    out.push(
      "",
      report.withoutSecondCite.length === 0
        ? "Every heading prints the second cite the definition declares."
        : "Headings that print no second cite, though the definition declares one. Check each against the PDF:",
      ...(report.withoutSecondCite.length === 0 ? [] : ["", ...report.withoutSecondCite.map((address) => `- ${address}`)]),
    );
  }
  if (report.readAsText.length > 0) {
    out.push(
      "",
      "Lines printed in a heading's form but read as text, because the line before them does not end a sentence. Check each against the PDF:",
      "",
      ...report.readAsText.map(({ page, line, words }) => `- page ${page}, line ${line}: ${words}`),
    );
  }
  if (report.skippedLabels.length > 0) {
    out.push(
      "",
      "Inciso labels that skip ahead in their sequence, because the base text leaves one out or prints it where no paragraph begins. Check each against the PDF:",
      "",
      ...report.skippedLabels.map(({ number, label, follows }) => `- ${number} ${label} follows ${follows}`),
    );
  }
  if (report.crossReferences) out.push("", ...formatCrossReferences(report.crossReferences));
  if (report.definedTerms) out.push("", ...formatDefinedTerms(report.definedTerms));
  if (report.governedTerms) out.push("", ...formatGovernedTerms(report.governedTerms));
  if (report.reading) out.push("", ...formatReading(report.reading));
  return out;
}

/** The defined terms kept from the list in the agent's reading, and any left out and why (issue #26). */
function formatDefinedTerms({ terms, problems }: NonNullable<BaseTextReport["definedTerms"]>): string[] {
  const out = ["### Defined terms", ""];
  if (terms.length === 0 && problems.length === 0) return [...out, "The agent's reading lists none."];
  if (terms.length > 0) {
    out.push(
      "Coloured in the words, each with its definition taken from the provision that defines it:",
      "",
      ...terms.map(({ term, definedIn, inciso, appliesIn }) => `- "${term}", defined in ${definedIn}${inciso ?? ""}, ${describeWhereItApplies({ appliesIn, inciso }, definedIn)}`),
    );
  }
  if (problems.length > 0) {
    if (terms.length > 0) out.push("");
    out.push("**Not served.** Terms in the list the build could not use:", "", ...problems.map((p) => `- ${p}`));
  }
  return out;
}

/** The governed terms kept from the agent's reading, and any left out and why (issue #161). */
function formatGovernedTerms({ terms, problems }: NonNullable<BaseTextReport["governedTerms"]>): string[] {
  const out = ["### Governed terms", ""];
  if (terms.length === 0 && problems.length === 0) return [...out, "The agent's reading lists none."];
  if (terms.length > 0) {
    out.push(
      "Coloured in the words as an agent's reading, each with the provision or rule group an agent reads as governing it:",
      "",
      ...terms.map(({ term, governedBy }) => `- "${term}", governed by ${governedBy.join(" and ")}`),
    );
  }
  if (problems.length > 0) {
    if (terms.length > 0) out.push("");
    out.push("**Not served.** Terms in the list the build could not use:", "", ...problems.map((p) => `- ${p}`));
  }
  return out;
}

/** What the build did with the agent's reading, and the sweep: what its list of defined terms misses (issue #160). */
function formatReading({ written, refused, uses, problems, unaccounted, inferred, inferredLeftOut = [] }: NonNullable<BaseTextReport["reading"]>): string[] {
  const out = ["### The agent's reading", ""];
  if (refused !== undefined) out.push(`**Refused.** ${visible(refused)} The body of law is served without a reading.`);
  else if (written) out.push(`${READING_FILE}, written by ${written.by} on ${written.on}. No signature covers it: every item is checked against the text at each build.`);
  else out.push(`There is no ${READING_FILE} in its folder.`);
  if (uses.length > 0) out.push("", "Each term kept, with the number of provisions that use it:", "", ...uses.map(({ term, provisions }) => `- "${term}": ${provisions}`));
  if (problems.length > 0) out.push("", "**Left out.**", "", ...problems.map((p) => `- ${p}`));
  if (inferred && inferred.concepts + inferred.impliedMeanings > 0) out.push("", `Concepts kept: ${inferred.concepts}. Implied meanings kept: ${inferred.impliedMeanings}.`);
  if (inferredLeftOut.length > 0) out.push("", "**Concepts and implied meanings left out.** Each is not shown:", "", ...inferredLeftOut.map((p) => `- ${p}`));
  out.push("", "Sentences that look like definitions and are not declared, each to be declared as a term or explained in the reading. They stop nothing:", "");
  out.push(...(unaccounted.length > 0 ? unaccounted.map(({ provision, words }) => `- ${provision}: ${words}`) : ["None."]));
  return out;
}

/** The amendment register a body of law is served under, and what each law in it means for the base text. */
function formatRegister(register: RegisterContents): string[] {
  const out = [
    `Amendment register: no. ${register.number}, signed on ${register.signedOn}. It names this base text's fingerprint, and its identity history holds ${register.identities.length} provision identities, which match the provisions found.`,
  ];
  if (register.laws.length === 0) return [...out, "", "It enters no law."];
  return [
    ...out,
    "",
    "Laws it enters, latest last. What a law the base text does not include touches is served as superseded, or with no wording, until its operation is approved:",
    "",
    ...register.laws.map((law) => {
      const included = LANGUAGES.filter((language) => law.includedInBaseText[language] !== undefined).map((language) => `${law.includedInBaseText[language] ? "in" : "not in"} the ${language} base text`)
        .join(", ");
      return `- ${law.law} (${law.link}), ${included}: ${law.touches.map(describeTouch).join("; ")}`;
    }),
  ];
}

/** What the build did with the body of law's amendment records: what it applied, what awaits approval, and what it could not use. */
function formatAmendments({ applied, drafts, problems }: AmendmentsReport): string[] {
  if (applied.length === 0 && drafts.length === 0 && problems.length === 0) return ["No amendment record is on file."];
  const out: string[] = [];
  const list = (heading: string, lines: string[]) => {
    if (lines.length === 0) return;
    if (out.length > 0) out.push("");
    out.push(heading, "", ...lines);
  };
  list(
    "Operations applied by hand, each approved by the lawyer against the law's scan. The mechanical check does not cover them:",
    applied.map((a) => {
      const what = a.operation === "replace" ? "replaces the wording of" : a.operation === "add" ? "adds" : "renumbers";
      return `- ${a.law} ${what} ${a.identity} (${a.language}), ${a.transcribedBy}, approved on ${a.approvedOn}; PDF: ${a.pdf}`;
    }),
  );
  list("Drafts awaiting the lawyer's approval, whose wording is not in the Library:", drafts.map((d) => `- ${d}`));
  list("**Not applied.** Amendment records and approvals the build could not use:", problems.map((p) => `- ${p}`));
  return out;
}

/** The cross-reference patterns with their checked examples, and every reference the lawyer should check. */
function formatCrossReferences(report: NonNullable<BaseTextReport["crossReferences"]>): string[] {
  const out = [
    "### Cross-references",
    "",
    "Found by the definition's fixed patterns. Every example phrase was run through its pattern and read as the definition says:",
    "",
    ...report.patterns.map(({ name, reads, examples }) => `- ${name} (${reads}): ${examples.map((e) => `"${e}"`).join(", ")}`),
  ];
  if (report.notCrossReferences.length > 0) {
    out.push("", `No pattern finds anything in: ${report.notCrossReferences.map((p) => `"${p}"`).join(", ")}.`);
  }
  const list = (heading: string, lines: string[] | undefined) => {
    if (lines === undefined) return;
    out.push("", lines.length > 0 ? heading : `${heading} None.`);
    if (lines.length > 0) out.push("", ...lines);
  };
  list(
    "Missing targets: numbers named in a body of law the Library holds that no provision there has. Check each against the PDF:",
    report.missingTargets?.map(({ from, words, address }) => `- ${from}: "${words}" names ${address}`),
  );
  list(
    "Incisos not found: each reference resolves to its provision instead. Check each against the PDF:",
    report.incisosNotFound?.map(({ from, words, provision, inciso }) => `- ${from}: "${words}"; ${provision} has no inciso ${inciso}`),
  );
  list(
    "Incisos of rule groups: each reference resolves to the rule group, and which member holds the inciso is not determined. Read each in the text:",
    report.membersNotDetermined?.map(({ from, words, ruleGroup, inciso }) => `- ${from}: "${words}"; ${inciso} of the rule group ${ruleGroup}, member not determined`),
  );
  list(
    "Words that point back to an earlier reference, listed and not linked:",
    report.pointsBack?.map(({ from, words }) => `- ${from}: "${words}"`),
  );
  list(
    "Outside references, to bodies of law the Library does not hold:",
    report.outside?.map(({ from, words, body }) => `- ${from}: "${words}" names ${body}`),
  );
  list(
    "Second cites named that no provision in the Library carries in a declared written style. Check each against the PDF:",
    report.citesNotHeld?.map(({ from, words }) => `- ${from}: "${words}"`),
  );
  return out;
}

function linesTaken(rule: SetAsideRule): string {
  if (rule.line) return `\`${shown(rule.line)}\``;
  if (rule.until) return `${rule.from ? `from \`${shown(rule.from)}\`` : "from the first line of its pages"} through \`${shown(rule.until)}\``;
  if (rule.from) return `from \`${shown(rule.from)}\` to the end of the page`;
  return "every line";
}

/** A definition's pattern between slashes, without the flags: the build sets those, the same for every pattern (ADR 0007). */
function shown(pattern: RegExp): string {
  return `/${pattern.source}/`;
}
