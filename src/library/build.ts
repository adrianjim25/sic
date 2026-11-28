// The Library build: takes each body of law's definition and base text and
// produces the Library and a check report. It is deterministic: the same
// inputs give the same Library, byte for byte, once serialized. The tool runs
// it at every start and serves only its result (ADR 0004).
//
// Splitting is by fixed rules taken from each body of law's definition, and
// no model takes part in it (ADR 0002).

import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

import type { Address, ProvisionIdentity } from "./address.ts";
import { formatAddress } from "./address.ts";
import type { BodyOfLawDefinition, HeadingForm, IncisoForm, IncisoSequence, SetAsideRule } from "./definition.ts";

export interface Library {
  bodiesOfLaw: BuiltBodyOfLaw[];
}

export interface BuiltBodyOfLaw {
  shortName: string;
  title: string;
  /** The word that heads a provision, as printed, so the Reader can head a card without knowing it. */
  provisionWord: string;
  /** Front matter set aside by the definition's rules, one string per paragraph. It has no address. */
  frontMatter: string[];
  /** The rule groups, in the order of the text. Each one's members are among the provisions. */
  ruleGroups: RuleGroup[];
  /** Every provision, in the order of the text. */
  provisions: Provision[];
}

export interface StructureUnit {
  /** The level's name, as its definition gives it. */
  level: string;
  /** The unit's number as printed: "IV". */
  number: string;
  /** The unit's name as printed. */
  name: string;
}

/** One paragraph of a provision's words. */
export interface Paragraph {
  /** The inciso this paragraph opens, as its full label: "(a)", "(c)(i)". Absent for a paragraph with no label. */
  inciso?: string;
  /**
   * How far the original indents the paragraph, in steps: 0 where a paragraph
   * of the provision begins, 1 a step further in, and so on. The Reader
   * indents it the same, so the lawyer sees which paragraph belongs to which
   * inciso as the original shows it. A base text without layout has no
   * indentation, and every paragraph there is at 0.
   */
  depth: number;
  /** The paragraph's words. Line breaks and runs of spaces are not significant. */
  words: string;
}

export interface Provision {
  address: Address;
  identity: ProvisionIdentity;
  /** The title as printed after the heading's separator. */
  title: string;
  /** Where the provision sits, outermost level first. */
  structure: StructureUnit[];
  /** The base text's pages the provision came from, counted from 1, in order. */
  pages: number[];
  /** The provision's words, one entry per paragraph. */
  text: Paragraph[];
}

/** A rule heading with numbered provisions beneath it, cited as a whole. */
export interface RuleGroup extends Provision {
  /** Its members' numbers, in order. The text is the group's own words before its first member. */
  members: string[];
}

/** What the build did to each base text, for the lawyer to check. */
export interface CheckReport {
  bodiesOfLaw: BaseTextReport[];
}

export interface BaseTextReport {
  shortName: string;
  /** The base text's file name. */
  file: string;
  /** How its text was read: the poppler version and options for a PDF. */
  extraction: string;
  /** Each declared rule that set lines aside, and how many lines with words it took. */
  setAside: { kind: "exclusion" | "front matter"; rule: string; pages?: string; line?: string; lines: number }[];
  /** Each inciso label that skips ahead in its sequence, by provision number: "4.5 (d) follows (b)". */
  skippedLabels: string[];
}

export interface LibraryBuild {
  library: Library;
  checkReport: CheckReport;
}

/** The folder inside a library folder that holds one folder per body of law. */
export const BODIES_FOLDER = "bodies";

/**
 * Builds the Library from <libraryDir>/bodies/<shortName>/definition.ts and the
 * base text each definition names. A missing bodies folder is an empty Library.
 */
export async function buildLibrary(libraryDir: string): Promise<LibraryBuild> {
  const bodiesDir = join(libraryDir, BODIES_FOLDER);
  let folders: string[];
  try {
    const entries = await readdir(bodiesDir, { withFileTypes: true });
    folders = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { library: { bodiesOfLaw: [] }, checkReport: { bodiesOfLaw: [] } };
    throw error;
  }
  // A fixed order that does not depend on the file system.
  folders.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const bodiesOfLaw: BuiltBodyOfLaw[] = [];
  const reports: BaseTextReport[] = [];
  for (const folder of folders) {
    const dir = join(bodiesDir, folder);
    const definition = await loadDefinition(dir);
    if (definition.shortName !== folder) {
      throw new BuildError(
        `The definition in ${BODIES_FOLDER}/${folder} names the body of law "${definition.shortName}"; its folder must have the same name.`,
      );
    }
    const baseText = await readBaseText(join(dir, definition.baseText.file));
    const { body, report } = splitBodyOfLaw(definition, baseText.text);
    bodiesOfLaw.push(body);
    reports.push({ ...report, extraction: baseText.extraction });
  }
  return { library: { bodiesOfLaw }, checkReport: { bodiesOfLaw: reports } };
}

/** The Library as its record file holds it. Same Library, same bytes. */
export function serializeLibrary(library: Library): string {
  return JSON.stringify(library, null, 2) + "\n";
}

export class BuildError extends Error {
  override name = "BuildError";
}

async function loadDefinition(dir: string): Promise<BodyOfLawDefinition> {
  const module = await import(pathToFileURL(join(dir, "definition.ts")).href);
  return module.default as BodyOfLawDefinition;
}

const run = promisify(execFile);

/** A base text's words with its layout kept, and how they were read. */
async function readBaseText(path: string): Promise<{ text: string; extraction: string }> {
  if (!path.toLowerCase().endsWith(".pdf")) return { text: await readFile(path, "utf8"), extraction: "plain text" };
  try {
    const options = ["-layout", "-enc", "UTF-8"];
    const { stdout } = await run("pdftotext", [...options, path, "-"], { maxBuffer: 256 * 1024 * 1024 });
    // pdftotext prints its version on standard error.
    const { stdout: out, stderr } = await run("pdftotext", ["-v"]);
    const version = /version\s+(\S+)/.exec(stderr + out)?.[1] ?? "of unknown version";
    return { text: stdout, extraction: `poppler pdftotext ${version}, ${options.join(" ")}` };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new BuildError(`Reading ${basename(path)} needs poppler's pdftotext, which was not found. Install poppler.`);
    }
    throw new BuildError(`pdftotext could not read ${basename(path)}: ${error instanceof Error ? error.message : error}`);
  }
}

/** One line of the base text, with the page it is on. */
interface Line {
  page: number;
  /** The line within its page, counted from 1. */
  lineOnPage: number;
  /** Columns of indentation before its first word. */
  indent: number;
  /** The line without its indentation or trailing spaces. */
  words: string;
}

/** A heading and the paragraphs under it, before rule groups are told apart. */
interface Entry {
  number: string;
  title: string;
  structure: StructureUnit[];
  firstPage: number;
  lastPage: number;
  paragraphs: { indent: number; lines: string[] }[];
  where: string;
  members: Entry[];
}

// A heading never continues a sentence. A line printed in a heading's form
// right after a line of text that does not end a sentence is that sentence's
// next line, such as a reference that happens to start a line.
const SENTENCE_END = /[.:;][”"’)]*$/u;

/** Splits one body of law's base text into provisions, using its definition only. */
export function splitBodyOfLaw(
  definition: BodyOfLawDefinition,
  rawText: string,
): { body: BuiltBodyOfLaw; report: Omit<BaseTextReport, "extraction"> } {
  const provisionHeading = headingPattern(definition.provision);
  const levelHeadings = definition.structure.map(headingPattern);
  const layout = definition.paragraphs.startsAt === "indent" ? definition.paragraphs : undefined;
  const file = basename(definition.baseText.file);

  const where = (line: Line) => `${definition.shortName}, ${file} page ${line.page} line ${line.lineOnPage}`;

  const setAside = [
    ...definition.exclusions.map((rule) => ({ kind: "exclusion" as const, rule, lines: 0 })),
    ...definition.frontMatter.map((rule) => ({ kind: "front matter" as const, rule, lines: 0 })),
  ];

  const frontMatter: string[] = [];
  let frontMatterOpen: string[] = [];
  const closeFrontMatter = () => {
    if (frontMatterOpen.length > 0) frontMatter.push(joinLines(frontMatterOpen));
    frontMatterOpen = [];
  };

  const entries: Entry[] = [];
  const path: (StructureUnit | undefined)[] = [];
  let current: Entry | undefined;
  // Adds a line to the name of the heading just read, while that name may still run on.
  let runOn: ((words: string) => void) | undefined;
  // The last line of words kept, and whether it belonged to a heading.
  let previous: string | undefined;
  let previousWasHeading = false;

  for (const line of linesOf(rawText)) {
    const rule = setAside.find((r) => takes(r.rule, line));
    if (rule) {
      if (line.words !== "") rule.lines++;
      if (rule.kind === "front matter") {
        if (line.words === "") closeFrontMatter();
        else frontMatterOpen.push(line.words);
      }
      continue;
    }
    closeFrontMatter();

    if (line.words === "") {
      runOn = undefined;
      // In a PDF's layout, blank lines also come from page breaks, which do
      // not end a paragraph or a sentence.
      if (!layout) {
        previous = undefined;
        current?.paragraphs.push({ indent: 0, lines: [] });
      }
      continue;
    }

    if (previous === undefined || previousWasHeading || SENTENCE_END.test(previous)) {
      const levelIndex = levelHeadings.findIndex((pattern) => readHeading(pattern, line.words) !== undefined);
      const levelHeading = levelIndex === -1 ? undefined : readHeading(levelHeadings[levelIndex], line.words);
      if (levelHeading) {
        current = undefined;
        for (let outer = 0; outer < levelIndex; outer++) {
          if (!path[outer]) {
            throw new BuildError(
              `${where(line)}: a ${definition.structure[levelIndex].name} heading comes before any ${definition.structure[outer].name}.`,
            );
          }
        }
        path.length = levelIndex;
        const unit = { level: definition.structure[levelIndex].name, number: levelHeading.number, name: levelHeading.name };
        path[levelIndex] = unit;
        runOn = (words) => (unit.name = joinLines([unit.name, words]));
        previous = line.words;
        previousWasHeading = true;
        continue;
      }

      const heading = readHeading(provisionHeading, line.words);
      if (heading) {
        const entry: Entry = {
          number: heading.number,
          title: heading.name,
          structure: path.filter((unit): unit is StructureUnit => unit !== undefined),
          firstPage: line.page,
          lastPage: line.page,
          paragraphs: [],
          where: where(line),
          members: [],
        };
        entries.push(entry);
        current = entry;
        runOn = (words) => (entry.title = joinLines([entry.title, words]));
        previous = line.words;
        previousWasHeading = true;
        continue;
      }
    }

    // A heading's name runs on where the line is not where a paragraph begins.
    if (runOn && layout && (line.indent === 0 || line.indent >= layout.headingNameIndent)) {
      runOn(line.words);
      previous = line.words;
      continue;
    }
    runOn = undefined;
    previous = line.words;
    previousWasHeading = false;

    if (!current) {
      // Every word must have a place. Words between a structure heading and
      // the first provision are not built yet, so the build stops rather than
      // drop them.
      throw new BuildError(`${where(line)}: words outside any provision: "${line.words}"`);
    }
    current.lastPage = line.page;
    const last = current.paragraphs.at(-1);
    const startsParagraph = layout ? line.indent > 0 || !last : !last || last.lines.length === 0;
    if (startsParagraph || !last) current.paragraphs.push({ indent: line.indent, lines: [line.words] });
    else last.lines.push(line.words);
  }
  closeFrontMatter();

  const { ruleGroups, provisions } = tellRuleGroupsApart(definition, entries);
  const seen = new Set<string>();
  const skippedLabels: string[] = [];
  const build = (entry: Entry): Provision => {
    const address: Address = { bodyOfLaw: definition.shortName, number: entry.number };
    const key = formatAddress(address);
    if (seen.has(key)) throw new BuildError(`${entry.where}: a second provision has the address ${key}.`);
    seen.add(key);
    return {
      address,
      // Until the signed amendment register holds the list of identities
      // (ADR 0003), every provision entered the Library with its base text.
      identity: { bodyOfLaw: definition.shortName, numberOnEntry: entry.number, source: definition.baseText.source },
      title: entry.title,
      structure: entry.structure.map((unit) => ({ ...unit })),
      pages: pageRange(entry.firstPage, entry.lastPage),
      text: paragraphsOf(entry, definition, skippedLabels),
    };
  };
  const builtGroups = ruleGroups.map((group) => ({ ...build(group), members: group.members.map((m) => m.number) }));
  const builtProvisions = provisions.map(build);

  if (builtProvisions.length === 0) {
    throw new BuildError(`${definition.shortName}: no provision found in ${file}.`);
  }

  return {
    body: {
      shortName: definition.shortName,
      title: definition.title,
      provisionWord: definition.provision.word,
      frontMatter,
      ruleGroups: builtGroups,
      provisions: builtProvisions,
    },
    report: {
      shortName: definition.shortName,
      file,
      setAside: setAside.map(({ kind, rule, lines }) => ({
        kind,
        rule: rule.name,
        ...(rule.pages
          ? { pages: rule.pages.first === rule.pages.last ? `${rule.pages.first}` : `${rule.pages.first}–${rule.pages.last}` }
          : {}),
        ...(rule.line ? { line: String(rule.line) } : {}),
        lines,
      })),
      skippedLabels,
    },
  };
}

/** The base text's lines, page by page. Pages are separated by form feeds. */
function linesOf(rawText: string): Line[] {
  // The same words in different Unicode forms, or with Windows line ends, are the same text.
  const pages = rawText.normalize("NFC").replace(/\r\n?/g, "\n").split("\f");
  // pdftotext ends every page, the last one included, with a form feed.
  if (pages.length > 1 && pages.at(-1)?.trim() === "") pages.pop();
  return pages.flatMap((page, p) =>
    page.split("\n").map((text, i) => {
      const words = text.trim();
      return { page: p + 1, lineOnPage: i + 1, indent: words === "" ? 0 : text.length - text.trimStart().length, words };
    }),
  );
}

function takes(rule: SetAsideRule, line: Line): boolean {
  if (rule.pages && (line.page < rule.pages.first || line.page > rule.pages.last)) return false;
  if (rule.line) return line.words !== "" && new RegExp(rule.line.source, rule.line.flags).test(line.words);
  return true;
}

/**
 * Tells rule groups from provisions. A heading whose number is a member's
 * belongs to the rule heading before it; a rule heading with members is a rule
 * group, and one without stands alone as a provision.
 */
function tellRuleGroupsApart(
  definition: BodyOfLawDefinition,
  entries: Entry[],
): { ruleGroups: Entry[]; provisions: Entry[] } {
  if (!definition.ruleGroups) return { ruleGroups: [], provisions: entries };
  const member = new RegExp(`^(?:${definition.ruleGroups.member.source})$`, "u");

  let head: Entry | undefined;
  for (const entry of entries) {
    const group = member.exec(entry.number)?.groups?.group;
    if (group === undefined) {
      head = entry;
    } else if (head?.number === group) {
      head.members.push(entry);
    } else {
      throw new BuildError(`${entry.where}: ${entry.number} does not follow its rule heading ${group}.`);
    }
  }
  return {
    ruleGroups: entries.filter((e) => e.members.length > 0),
    provisions: entries.filter((e) => e.members.length === 0),
  };
}

/** A provision's paragraphs, with each inciso's label and how far in each paragraph sits. */
function paragraphsOf(entry: Entry, definition: BodyOfLawDefinition, skipped: string[]): Paragraph[] {
  const layout = definition.paragraphs.startsAt === "indent" ? definition.paragraphs : undefined;
  const tolerance = layout?.indentTolerance ?? 0;
  // The incisos open at this point, outermost first.
  const open: { sequence: IncisoSequence; position: number; label: string; indent: number }[] = [];

  const paragraphs: Paragraph[] = [];
  for (const { indent, lines } of entry.paragraphs) {
    if (lines.length === 0) continue;
    const words = joinLines(lines);
    const label = definition.incisos ? labelOf(definition.incisos, words) : undefined;

    // How far in the original indents the paragraph, in steps beyond a paragraph's first line.
    const depth = layout ? Math.max(0, Math.round((indent - layout.paragraphIndent) / layout.indentStep)) : 0;
    if (!label) {
      paragraphs.push({ depth, words });
      continue;
    }

    // An ambiguous label, such as "(i)", is read by its place: it continues
    // the innermost open sequence it can follow, or else begins a new one.
    const follows = (exactly: boolean) => {
      for (let i = open.length - 1; i >= 0; i--) {
        const position = label.positions.get(open[i].sequence);
        if (position !== undefined && (exactly ? position === open[i].position + 1 : position > open[i].position)) return i;
      }
      return -1;
    };
    let level = follows(true);
    const starts = [...label.positions].find(([, position]) => position === 1)?.[0];
    if (level === -1 && starts !== undefined) {
      // A new sequence sits inside the innermost open inciso whose label is indented less.
      if (layout) while (open.length > 0 && (open.at(-1)?.indent ?? 0) >= indent - tolerance) open.pop();
      open.push({ sequence: starts, position: 0, label: "", indent });
      level = open.length - 1;
    }
    if (level === -1) {
      // The base text skips a label, or prints one where no paragraph begins.
      // The label is read as the next in its sequence, and the skip is reported.
      level = follows(false);
      if (level === -1) throw new BuildError(`${entry.where}: the inciso ${label.text} follows no inciso it could come after.`);
      skipped.push(`${entry.number} ${label.text} follows ${open[level].label}`);
    }
    open.length = level + 1;
    const position = label.positions.get(open[level].sequence) ?? 0;
    open[level] = { ...open[level], position, label: label.text, indent };
    paragraphs.push({ inciso: open.map((o) => o.label).join(""), depth, words });
  }
  return paragraphs;
}

/** The inciso label that opens a paragraph, with its place in each sequence it could belong to. */
function labelOf(form: IncisoForm, words: string): { text: string; positions: Map<IncisoSequence, number> } | undefined {
  const match = new RegExp(`^${escapeRegExp(form.open)}\\s*([0-9A-Za-z]+)\\s*${escapeRegExp(form.close)}`, "u").exec(words);
  const token = match?.[1];
  if (token === undefined) return undefined;
  const positions = new Map<IncisoSequence, number>();
  for (const sequence of form.sequences) {
    const position = positionIn(sequence, token);
    if (position !== undefined) positions.set(sequence, position);
  }
  if (positions.size === 0) return undefined;
  return { text: `${form.open}${token}${form.close}`, positions };
}

/** Where a label stands in a sequence, counted from 1, or undefined when it is not in it. */
function positionIn(sequence: IncisoSequence, token: string): number | undefined {
  switch (sequence) {
    case "a":
      return /^[a-z]$/.test(token) ? token.charCodeAt(0) - 96 : undefined;
    case "A":
      return /^[A-Z]$/.test(token) ? token.charCodeAt(0) - 64 : undefined;
    case "1":
      return /^[1-9]\d*$/.test(token) ? Number(token) : undefined;
    case "i":
      return /^[ivxlc]+$/.test(token) ? romanValue(token.toUpperCase()) : undefined;
    case "I":
      return /^[IVXLC]+$/.test(token) ? romanValue(token) : undefined;
  }
}

/** The value of a roman numeral written the usual way, or undefined when it is not one. */
function romanValue(numeral: string): number | undefined {
  const values: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100 };
  let total = 0;
  for (let i = 0; i < numeral.length; i++) {
    const value = values[numeral[i]];
    const next = values[numeral[i + 1]] ?? 0;
    total += value < next ? -value : value;
  }
  return toRoman(total) === numeral ? total : undefined;
}

function toRoman(value: number): string {
  const numerals: [number, string][] = [[100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let result = "";
  for (const [n, numeral] of numerals) {
    while (value >= n) {
      result += numeral;
      value -= n;
    }
  }
  return result;
}

function pageRange(first: number, last: number): number[] {
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/** Lines joined into running text. Line breaks and runs of spaces left by justified text are not significant. */
function joinLines(lines: string[]): string {
  return lines.join(" ").replace(/\s+/g, " ").trim();
}

/** The number and name of a heading line, or undefined when the line is not one. */
function readHeading(pattern: RegExp, line: string): { number: string; name: string } | undefined {
  const groups = pattern.exec(line)?.groups;
  if (groups?.number === undefined) return undefined;
  return { number: groups.number, name: groups.name ?? "" };
}

/** A whole heading line: word, number, separator, then an optional name. */
function headingPattern(form: HeadingForm): RegExp {
  return new RegExp(
    `^${escapeRegExp(form.word)}\\s+(?<number>${form.number.source})${escapeRegExp(form.separator)}(?:\\s+(?<name>.*\\S))?\\s*$`,
    "u",
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
