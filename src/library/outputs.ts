// The two files the build leaves for the lawyer beside the Library record:
//
// - provisions/<short name>.txt, the plain list of every heading the build
//   found, in order, with its pages, to review once against the PDF's headings;
// - check-report.md, what the build did to each base text: how it was read,
//   which declared rules set lines aside and how many.
//
// Neither is ever read back. Each start writes them again from the build, and
// leaves a file untouched when its contents have not changed.

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { BaseTextReport, BuiltBodyOfLaw, CheckReport, LibraryBuild, Provision, StructureUnit } from "./build.ts";

export const PROVISION_LISTS_FOLDER = "provisions";
export const CHECK_REPORT_FILE = "check-report.md";

/** Writes the provision lists and the check report into the library folder. */
export async function writeBuildFiles(libraryDir: string, build: LibraryBuild): Promise<void> {
  const reports = new Map(build.checkReport.bodiesOfLaw.map((r) => [r.shortName, r]));
  await mkdir(join(libraryDir, PROVISION_LISTS_FOLDER), { recursive: true });
  for (const body of build.library.bodiesOfLaw) {
    const file = reports.get(body.shortName)?.file ?? "";
    await writeIfChanged(join(libraryDir, PROVISION_LISTS_FOLDER, `${body.shortName}.txt`), formatProvisionList(body, file));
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
  if (stored !== contents) await writeFile(path, contents);
}

/** Every heading of one body of law as the build found it, in order, with the pages each provision came from. */
export function formatProvisionList(body: BuiltBodyOfLaw, file: string): string {
  const groupOf = new Map(body.ruleGroups.flatMap((group) => group.members.map((member) => [member, group])));
  const out: string[] = [
    `${body.title} (${body.shortName})`,
    "",
    `Every heading the Library build found in ${file}, in order, with the pages each came from.`,
    "Review it once against the headings of the PDF.",
    "",
    "Headings found:",
    ...headingCounts(body).map((line) => `  ${line}`),
    "",
  ];

  let previous: StructureUnit[] = [];
  const shown = new Set<string>();
  for (const provision of body.provisions) {
    const firstChange = provision.structure.findIndex((unit, i) => !sameUnit(unit, previous[i]));
    if (firstChange !== -1) {
      for (const [i, unit] of provision.structure.slice(firstChange).entries()) {
        out.push(`${"  ".repeat(firstChange + i)}${unit.level} ${unit.number}. ${unit.name}`);
      }
    }
    previous = provision.structure;

    const indent = "  ".repeat(provision.structure.length);
    const group = groupOf.get(provision.address.number);
    if (group && !shown.has(group.address.number)) {
      shown.add(group.address.number);
      out.push(`${indent}${heading(body, group)}, a rule group`);
    }
    out.push(`${group ? indent + "  " : indent}${heading(body, provision)}`);
  }
  return out.join("\n") + "\n";
}

function headingCounts(body: BuiltBodyOfLaw): string[] {
  const units = new Map<string, Set<string>>();
  for (const provision of body.provisions) {
    for (const [depth, unit] of provision.structure.entries()) {
      const key = provision.structure.slice(0, depth + 1).map((u) => `${u.level} ${u.number}`).join(" / ");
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

function heading(body: BuiltBodyOfLaw, provision: Provision): string {
  const [first, last] = [provision.pages[0], provision.pages.at(-1)];
  const pages = first === last ? `p. ${first}` : `pp. ${first}–${last}`;
  return `${body.provisionWord} ${provision.address.number}. ${provision.title} (${pages})`;
}

function sameUnit(a: StructureUnit, b: StructureUnit | undefined): boolean {
  return b !== undefined && a.level === b.level && a.number === b.number && a.name === b.name;
}

/** The check report as Markdown, for the lawyer to read in git or on GitHub. */
export function formatCheckReport(report: CheckReport): string {
  const out = [
    "# Check report",
    "",
    "What the last Library build did to each base text. The tool writes this file at every start; it is never read back.",
  ];
  for (const body of report.bodiesOfLaw) out.push("", ...formatBaseTextReport(body));
  return out.join("\n") + "\n";
}

function formatBaseTextReport(report: BaseTextReport): string[] {
  const out = [
    `## ${report.shortName}: ${report.file}`,
    "",
    `Read with: ${report.extraction}`,
    "",
  ];
  if (report.setAside.length === 0) {
    out.push("No declared rule sets lines aside.");
  } else {
    out.push(
      "Lines set aside by the definition's declared rules, never part of a provision:",
      "",
      "| Rule | Kind | Pages | Lines it takes | Lines with words taken |",
      "|---|---|---|---|---|",
      ...report.setAside.map(
        (r) => `| ${r.rule} | ${r.kind} | ${r.pages ?? "every page"} | ${r.line ? `\`${r.line}\`` : "every line"} | ${r.lines} |`,
      ),
    );
  }
  if (report.skippedLabels.length > 0) {
    out.push(
      "",
      "Inciso labels that skip ahead in their sequence, because the base text leaves one out or prints it where no paragraph begins. Check each against the PDF:",
      "",
      ...report.skippedLabels.map((skip) => `- ${skip}`),
    );
  }
  return out;
}
