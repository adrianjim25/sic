// The Library build: takes each body of law's definition and base text and
// produces the Library and a check report. It is deterministic: the same
// inputs give the same Library, byte for byte, once serialized. The tool runs
// it at every start and serves only its result (ADR 0004).
//
// Splitting is by fixed rules taken from each body of law's definition, and
// no model takes part in it (ADR 0002). A base text that cannot be read or
// split is reported and set aside; every other body of law is still built.
//
// Before any of that, each base text's bytes are checked against the
// fingerprint the lawyer signed with the passphrase (signed-base-text.ts), and
// only those bytes are read. Then the body of law's amendment register must
// verify and name exactly those bytes (register.ts). A base text that fails
// either is set aside like one that cannot be read. Once split and checked,
// its provisions must be the register's identity history.
//
// The mechanical check then compares each body of law's words with a second
// reading of its base text (check.ts). A body of law that fails it is left out
// of the Library, and the check report says why.
//
// Then the amendments the lawyer approved are applied (amendments.ts): an
// operation goes in only with an approval made with the passphrase over its
// exact wording. Drafts and anything else are left out and reported.
//
// Last, cross-references are found in the text of every body of law built, by
// the patterns each definition gives, and resolved against the whole Library
// (cross-references.ts).
//
// Each body of law's defined terms come from the list in its agent's reading
// (reading.json, ADR 0008); the build keeps a term only when the provision the list names
// uses it, so its definition is always words of the text (defined-terms.ts).

import { execFile } from "node:child_process";
import { readdir } from "node:fs/promises";
import { readFile } from "./files-read.ts";
import { basename, join } from "node:path";
import { promisify } from "node:util";

import type { Address, ProvisionIdentity } from "./address.ts";
import { formatAddress, formatIdentity } from "./address.ts";
import type {
  BaseTextSource,
  BodyOfLawDefinition,
  EmptyUnit,
  FootnoteMarker,
  HeadingForm,
  IncisoForm,
  IncisoSequence,
  ParagraphRule,
  SetAsideRule,
  SpacingFix,
} from "./definition.ts";
import { READING_FILE, readDefinition, readReading } from "./definition-file.ts";
import { calendarDate } from "./calendar.ts";
import { checkWords } from "./check.ts";
import { runPoppler } from "./pdf.ts";
import type { CrossReference, CrossReferenceReport, FoundReport } from "./cross-references.ts";
import { checkCitesOfOtherBodies, checkPatterns, definitionFaults, itemPattern, linkCrossReferences } from "./cross-references.ts";
import { DEFAULT_TIME_LIMIT_MS, tooSlowProblem, withinTimeLimit } from "./time-limit.ts";
import type { AgentsReading, DefinedTerm, DefinedTermsReport, GovernedTerm, GovernedTermsReport, ReadingReport } from "./defined-terms.ts";
import { checkDefinedTermRules, findDefinedTerms, findGovernedTerms, sweepForDefinitions } from "./defined-terms.ts";
import type { Concept, ImpliedMeaning } from "./inferred.ts";
import { findInferred } from "./inferred.ts";
import { textStatusOf, wordingNotApprovedBy } from "./status.ts";
import type { VerificationKeyOutcome } from "./keys.ts";
import { readVerificationKey } from "./keys.ts";
import type { SignedOn } from "./signed-base-text.ts";
import { checkSignedBaseText, hasSignatureFile, sha256Of } from "./signed-base-text.ts";
import type { Language, RegisterContents } from "./register.ts";
import type { AmendmentsReport } from "./amendments.ts";
import { applyAmendments } from "./amendments.ts";
import { checkBaseTextNamed, checkRegister, readThroughHistory } from "./register.ts";
import { flagReferencesLeftBehind, parseIdentity } from "./history.ts";
import { checkCiteStyles, citeClashes } from "./second-cite.ts";
import type { Line, MarkedCompilersNote, SetAsideKind } from "./lines.ts";
import { CompilersNoteCutter, linesOf, rangeNeverClosed, type RulesTaking, setAsideRules, takes, withFootnoteMarkersDropped, withPositions } from "./lines.ts";
import { recordingReads, type FilesRead } from "./files-read.ts";
import { type JoinedPair, LineEndJoins } from "./line-end-hyphens.ts";

export interface Library {
  bodiesOfLaw: BuiltBodyOfLaw[];
}

export interface BuiltBodyOfLaw {
  shortName: string;
  title: string;
  /** The word that heads a provision, as printed, so the Reader can head a card without knowing it. */
  provisionWord: string;
  /** The name of the second cite the definition declares, as the Reader shows it: "L.P.R.A.". Absent when it declares none. */
  secondCiteName?: string;
  /** Each written style the definition declares a second cite is accepted in, as "{title} L.P.R.A. § {section}" (issue #61). Absent when it declares none. */
  secondCiteStyles?: string[];
  /** What the base text's publisher says about it, which every provision's text status shows. */
  baseText: { language: Language } & BaseTextSource;
  /** Front matter set aside by the definition's rules, one string per paragraph. It has no address. */
  frontMatter: string[];
  /** Compiler's notes set aside by the definition's whole-line rules, one string per paragraph. They are never a provision's words. */
  compilersNotes: string[];
  /** The words the body of law gives a meaning to, each with the provision that defines it (issue #26). */
  definedTerms: DefinedTerm[];
  /** The phrases an agent's reading says a provision or rule group governs, each found using it (issue #161). */
  governedTerms: GovernedTerm[];
  /** The concepts of its agent's reading the text bears out (issue #163): the agent's, never the text. */
  concepts: Concept[];
  /** The implied meanings of its agent's reading the text bears out (issue #163): the agent's, never the text. */
  impliedMeanings: ImpliedMeaning[];
  /** The rule groups, in the order of the text. Each one's members are among the provisions. */
  ruleGroups: RuleGroup[];
  /** Every provision, in the order of the text. */
  provisions: Provision[];
  /**
   * Each structure unit the definition declares has no provision under it
   * that the text prints after the last provision, with the units it is in,
   * outermost first and itself last (issue #195). One printed before a
   * provision is held on that provision. Absent when there is none.
   */
  emptyUnitsAtEnd?: StructureUnit[][];
}

export interface StructureUnit {
  /** The level's name, as its definition gives it. */
  level: string;
  /** The unit's number as printed: "IV"; empty for a unit whose heading has no number, whose name is then its whole line as printed. */
  number: string;
  /** The unit's name as printed. */
  name: string;
  /** How its heading printed its word and separator, when not as its level's first word and first separator with a space before the name (issue #195). */
  printedAs?: PrintedAs;
}

/** A heading's word and separator as printed, and whether its name followed with no space. */
export interface PrintedAs {
  word: string;
  separator: string;
  nameJoined?: true;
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

/** A second cite as a heading prints it: "(3 L.P.R.A. § 9655)", title "3", section "9655". */
export interface SecondCite {
  printed: string;
  title: string;
  section: string;
}

/** What a provision and a rule group share: each is cited by its number, under a heading of its own. */
export interface NumberedText {
  address: Address;
  identity: ProvisionIdentity;
  /** The title as printed after the heading's separator. */
  title: string;
  /** How its heading printed its word and separator, when not as the definition's first word and first separator with a space before the title (issue #195). */
  printedAs?: PrintedAs;
  /**
   * Each structure unit the definition declares has no provision under it
   * that the text prints just before this provision, with the units it is
   * in, outermost first and itself last (issue #195). It goes with the
   * provision through a renumbering. Absent when there is none.
   */
  emptyUnitsBefore?: StructureUnit[][];
  /** Where it sits, outermost level first. */
  structure: StructureUnit[];
  /** The base text's pages it came from, counted from 1, in order. */
  pages: number[];
  /** Its words, one entry per paragraph. */
  text: Paragraph[];
  /**
   * The compiler's notes found by their marks inside it, its heading
   * included, in order, each as printed with its opening and closing words.
   * They are the publisher's words, never its title or text. Absent when it
   * has none.
   */
  compilersNotes?: string[];
  /**
   * The second cite its heading prints after its title, as printed with
   * single spaces, with its parts. It is never its title, address or
   * identity. Absent when the heading prints none.
   */
  secondCite?: SecondCite;
  /** Each place its words name a provision, an inciso or a body of law, in the order of the text. */
  crossReferences: CrossReference[];
}

export type { CrossReference, CrossReferenceReport, LeftOut, Place, Resolved, Target } from "./cross-references.ts";

export type Provision = NumberedText;

/** A rule heading with numbered provisions beneath it, cited as a whole. Its text is its own words before its first member. */
export interface RuleGroup extends NumberedText {
  /** Its members' numbers, in order. */
  members: string[];
}

/** What the build did to each base text, for the lawyer to check. */
export interface CheckReport {
  bodiesOfLaw: BaseTextReport[];
}

export type { SetAsideKind } from "./lines.ts";

export interface BaseTextReport {
  shortName: string;
  /** The body of law's full name, so a body of law left out of the Library can still be named. */
  title: string;
  /** The base text's file name. */
  file: string;
  /** Why no text from this base text is in the Library, when it could not be read or split. */
  problem?: string;
  /** Where in the base text the problem is, when it is at one place: the page and the line on it, counted from 1. */
  problemAt?: PlaceInText;
  /** That a definition.ts in the body of law's folder was set aside and never loaded, when there is one (issue #86). */
  definitionSetAside?: string;
  /** The fingerprint the lawyer signed, which the base text's bytes matched. */
  signed?: SignedOn;
  /** In a trial build only: the fingerprint of a base text that has no signature file yet, read all the same (issue #192). */
  unsigned?: { sha256: string };
  /** The SHA-256 fingerprint of the definition file's bytes the build parsed, when it could be read (ADR 0007). */
  definitionSha256?: string;
  /** The base text's language, as the definition the build parsed gives it. */
  language?: Language;
  /** How its text was read: the poppler version and options for a PDF. */
  extraction?: string;
  /**
   * Each declared rule that set lines aside, how many lines with words it
   * took, and each of those lines in full with its place, for the review page
   * (issue #88). The check report gives only the count.
   */
  setAside: { kind: SetAsideKind; rule: SetAsideRule; lines: number; taken: LineSetAside[] }[];
  /** Each line printed in a heading's form that was read as text, because the line before it does not end a sentence, and whose number a provision found elsewhere carries. */
  readAsText: { page: number; line: number; words: string }[];
  /**
   * Each other line that opens like a provision's heading and was read as
   * text, whose number a provision found elsewhere carries, as a reference
   * wrapped to the start of a line (issue #195). Absent when there is none.
   */
  wrappedReferences?: LineSetAside[];
  /**
   * Each line that opens like a heading and was not read as one, and each
   * structure unit with no provision under it, when one is neither declared
   * nor, for a provision's, names a provision found (issue #195). Any fails
   * the build, all of them together.
   */
  headingFailures?: { problem: string; at?: PlaceInText }[];
  /** Each line the definition declares is not a heading, as read. Absent when it declares none. */
  notHeadings?: LineSetAside[];
  /** Each structure unit the definition declares has no provision under it, found so. Absent when it declares none. */
  emptyUnits?: { level: string; number: string }[];
  /** Each place two provision numbers in a row skip or go down, which a heading misprinted or missing would leave. Absent when there is none. */
  numberSkips?: { after: string; number: string; goesDown: boolean }[];
  /** Each inciso label printed inside a paragraph after a sentence's end, next in its open sequence, and so not read as opening an inciso. Absent when there is none. */
  labelsInsideLines?: { number: string; label: string }[];
  /**
   * Where lines are read at their printed positions: each kept line of text that stands at none of the positions
   * the definition's numbers give, as a centred line, a table or an unnumbered heading with no heading word, with
   * how far right of the left edge it stands, in points (issue #195). Listed, never a failure. Absent when none.
   */
  offPositions?: { page: number; line: number; words: string; fromLeftEdge: number }[];
  /**
   * Where the definition declares lineEndHyphens: every word broken across two lines and joined, once each, by the
   * pair the definition declares and by the form the base text prints whole elsewhere (ADR 0011). Absent otherwise.
   */
  lineEndHyphens?: { declared: JoinedPair[]; settled: JoinedPair[] };
  /** Every structure heading, rule group and provision heading the split found, in the order of the text, when it split the base text (issue #88). */
  headings?: HeadingFound[];
  /** Each inciso label that skips ahead in its sequence. */
  skippedLabels: { number: string; label: string; follows: string }[];
  /** Each place the definition declares a word printed with a gap inside, read whole. */
  spacingFixes: SpacingFix[];
  /** Each footnote marker the definition declares, dropped from the word it is glued to. Absent when it declares none. */
  footnoteMarkers?: FootnoteMarker[];
  /** Each compiler's note found by its marks, with the provision it is kept with and the page it opens on. Absent when there are none. */
  compilersNotesInText?: { markName: string; address: string; page: number; words: string }[];
  /** Each provision and rule group whose heading prints no second cite, by address, when the definition declares one. */
  withoutSecondCite?: string[];
  /** The mechanical check, when the base text could be read and split. */
  check?: MechanicalCheck;
  /** The cross-reference patterns and their examples, checked; and, for a body of law in the Library, what the references found need checked. */
  crossReferences?: Pick<CrossReferenceReport, "patterns" | "notCrossReferences"> & Partial<FoundReport>;
  /** The base PDF the served text was read from, when the base text is a PDF and passed the mechanical check. */
  pdf?: ServedPdf;
  /** Each page of the base PDF with no words on it, which may be blank or scanned, when there is one (issue #87). */
  pagesWithoutWords?: number[];
  /** The amendment register the body of law is served under, verified, when its text is served. */
  register?: RegisterContents;
  /** Every file the build read for the body of law, by its fingerprint, taken just before it read them (files-read.ts). */
  filesRead?: FilesRead;
  /** What the build did with the body of law's amendment records, when its text is served. */
  amendments?: AmendmentsReport;
  /** The defined terms kept, and any left out of the list and why, when its text is served. */
  definedTerms?: DefinedTermsReport;
  /** The governed terms kept, and any left out of the list and why, when its text is served (issue #161). */
  governedTerms?: GovernedTermsReport;
  /** What the build did with the agent's reading, and what its list of defined terms misses, when its text is served. */
  reading?: ReadingReport;
}

/** A heading the split found, with the page it is printed on. */
export interface HeadingFound {
  kind: "structure" | "rule group" | "provision";
  /** How deep it stands: a structure heading at its level, a provision under the structure it is in, a rule group's member one further in. */
  depth: number;
  /** The structure level's name, or the word that heads a provision, each as its definition gives it. */
  level: string;
  number: string;
  /** Its name or title as the split read it, a second cite taken out. */
  title: string;
  page: number;
}

/** One line with words that a declared rule set aside, in full, with its place in the reading the split works on. */
export interface LineSetAside {
  page: number;
  line: number;
  words: string;
}

/**
 * Where a served body of law's base PDF is, and how many pages it has. Its
 * official pages are rendered from it on request, only from bytes that still
 * have the signed fingerprint the build verified (`signed.sha256`), and never
 * stored (ADR 0004).
 */
export interface ServedPdf {
  path: string;
  pages: number;
}

/** The result of the mechanical check on one base text. */
export interface MechanicalCheck {
  passed: boolean;
  /** The date it ran, on this computer's calendar: "2026-11-28". */
  on: string;
  /** How the second reading was made: the poppler version and options for a PDF. */
  reading: string;
}

/**
 * A place in a base text: a page, and a line on it, each counted from 1. The
 * line is counted in the reading the split works on, with the layout kept,
 * unless `inSecondReading` says it is counted in the mechanical check's second
 * reading, which for a PDF keeps the order the content is drawn in.
 */
export interface PlaceInText {
  page: number;
  line: number;
  inSecondReading?: true;
}

export interface LibraryBuild {
  library: Library;
  checkReport: CheckReport;
}

/** The folder inside a library folder that holds one folder per body of law. */
export const BODIES_FOLDER = "bodies";

/**
 * Builds the Library from the definition in each <libraryDir>/bodies/<shortName>
 * folder, read through definition-file.ts, and the base text each names. A missing bodies folder is an empty Library.
 * `now` dates the mechanical check; it is the moment the build runs.
 *
 * `trial` names a body of law built without its amendment register, as the
 * trial build does (trial.ts): its signed base text, or one with no signature file yet, is read, split and checked
 * like every other's, and its provisions take the identities a new register
 * would give them. The result vouches for nothing and is never served.
 *
 * `timeLimitMs` is how long each step for one body of law may run its
 * definition's patterns: checking its examples, splitting its base text,
 * finding its defined terms, finding its cross-references. A body of law whose
 * step runs longer is set aside, and every other is still built (issue #119).
 */
export async function buildLibrary(
  libraryDir: string,
  { now = new Date(), trial, timeLimitMs = DEFAULT_TIME_LIMIT_MS }: { now?: Date; trial?: string; timeLimitMs?: number } = {},
): Promise<LibraryBuild> {
  const bodiesDir = join(libraryDir, BODIES_FOLDER);
  let folders: string[];
  try {
    const entries = await readdir(bodiesDir, { withFileTypes: true });
    folders = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { library: { bodiesOfLaw: [] }, checkReport: { bodiesOfLaw: [] } };
    }
    throw error;
  }
  // A fixed order that does not depend on the file system.
  folders.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const key = await readVerificationKey(libraryDir);
  const bodiesOfLaw: BuiltBodyOfLaw[] = [];
  const reports: BaseTextReport[] = [];
  const definitions = new Map<string, BodyOfLawDefinition>();
  const definitionFiles = new Map<string, string>();
  const setAside = new Map<string, string>();
  const definitionFingerprints = new Map<string, string>();
  const languages = new Map<string, Language>();
  // What the build read for each body of law: the fingerprint of every input its readers consumed (files-read.ts).
  const filesRead = new Map<string, FilesRead>();
  for (const folder of folders) {
    const { read: inputs } = await recordingReads(async () => {
    const dir = join(bodiesDir, folder);
    // A definition that is refused, by the schema or by the checks below, serves none of its body of law's text, and
    // says why; every other body of law is still built (ADR 0007).
    const read = await readDefinition(dir);
    if (read.setAside !== undefined) setAside.set(folder, read.setAside);
    if (read.kind === "refused") {
      reports.push(notBuilt({ shortName: folder, title: folder, file: read.file }, read.problem));
      return;
    }
    const definition = read.definition;
    const definitionSha256 = read.sha256;
    definitionFingerprints.set(folder, definitionSha256);
    languages.set(folder, definition.baseText.language);
    let patterns: ReturnType<typeof checkPatterns>;
    try {
      patterns = inTime(timeLimitMs, "checking its definition's examples", () => checkDefinition(folder, definition));
    } catch (error) {
      if (!(error instanceof BuildError)) throw error;
      reports.push(notBuilt({ shortName: folder, title: definition.title, file: read.file }, `${read.file} is refused: ${error.message}`));
      return;
    }
    definitions.set(definition.shortName, definition);
    definitionFiles.set(definition.shortName, read.file);
    const file = basename(definition.baseText.file);
    try {
      // A trial build reads a base text the lawyer has not signed yet, and vouches for nothing (issue #192).
      const baseText = await readBaseText(join(dir, definition.baseText.file), key, folder === trial, definition.paragraphs.startsAt === "position");
      // The register is checked before anything is read from the base text: it must verify, and name exactly these bytes.
      // A trial build reads the signed base text without one.
      let register: RegisterContents | undefined;
      if (folder !== trial) {
        const verdict = await checkRegister(key, libraryDir, definition.shortName);
        if (verdict.kind === "problem") throw new BuildError(verdict.problem);
        register = verdict.register;
        const unnamed = checkBaseTextNamed(register, definition.baseText.language, file, baseText.sha256);
        if (unnamed !== undefined) throw new BuildError(unnamed);
        // The definition is not checked against the register: the lawyer signs the PDF only (ADR 0009).
      }
      const { body, report, outcome } = inTime(timeLimitMs, "splitting its base text", () => {
        const split = splitBodyOfLaw(definition, baseText.text, baseText.boxes);
        return { ...split, outcome: checkWords(definition, split.body, baseText.secondReading) };
      });
      const check = { passed: outcome.passed, on: calendarDate(now), reading: baseText.secondExtraction };
      const howRead = {
        extraction: baseText.extraction,
        ...(baseText.signed ? { signed: baseText.signed } : { unsigned: { sha256: baseText.sha256 } }),
        check,
        ...(baseText.pagesWithoutWords.length > 0 ? { pagesWithoutWords: baseText.pagesWithoutWords } : {}),
      };
      // The base text is read through the register's identity history, so each provision takes the identity it has kept since it entered (ADR 0003).
      const read = outcome.passed && register ? readThroughHistory(register, definition.baseText.language, addressesOf(body), definition.baseText.source) : undefined;
      const headingFailures = report.headingFailures;
      let problem = headingFailures
        ? headingFailuresProblem(headingFailures)
        : !outcome.passed
          ? `The mechanical check failed. ${outcome.difference}`
          : read?.kind === "problem"
            ? read.problem
            : undefined;
      const firstAt = headingFailures?.[0]?.at;
      const problemAt = headingFailures ? (firstAt ? { problemAt: firstAt } : {}) : !outcome.passed && outcome.at ? { problemAt: outcome.at } : {};
      let amendments: AmendmentsReport | undefined;
      // Without a register, there is no amendment to apply: the provisions are the base text's, each with the identity it takes on entering.
      let built: BuiltBodyOfLaw | undefined = outcome.passed && !register && !headingFailures ? body : undefined;
      if (read?.kind === "read" && register && !headingFailures) {
        // Approved amendments are applied once the base text has passed every check; a draft's wording never enters the Library (ADR 0002).
        const applied = await applyAmendments(libraryDir, key, withIdentities(body, read.identities), register, definition.ruleGroups ? definition.ruleGroups.member : undefined);
        ({ amendments, problem } = applied);
        if (problem === undefined) built = applied.body;
      }
      if (built && problem === undefined) {
        // Defined terms are found in the text as served, once approved amendments are applied.
        // The step reads the body under a const, which the closure can see as set.
        const builtBody = built;
        // The agent's reading is outside the signature (ADR 0008): refused, the body of law is served without one.
        const reading = await readingIn(join(bodiesDir, definition.shortName), definition.shortName);
        const read = (from: typeof reading) =>
          inTime(timeLimitMs, "finding its defined terms", () => {
            const found = findDefinedTerms(builtBody, definition.baseText.source, from.reading?.definedTerms ?? []);
            const governed = findGovernedTerms(builtBody, definition.baseText.source, from.reading?.governedTerms ?? []);
            const withTerms = { ...builtBody, definedTerms: found.terms, governedTerms: governed.terms };
            const swept = sweepForDefinitions(withTerms, definition.baseText.language, from.reading?.notDefinitions ?? []);
            // An item resting on words a law amends without an approved wording is left out, as their words are not current.
            const superseded = (n: NumberedText) => register !== undefined && wordingNotApprovedBy(textStatusOf(builtBody, n, undefined, register, amendments?.applied ?? [])) !== undefined;
            const inferred = findInferred(builtBody, definition.baseText.source, from.reading?.concepts ?? [], from.reading?.impliedMeanings ?? [], superseded);
            const counted = from.reading ? { inferred: { concepts: inferred.concepts.length, impliedMeanings: inferred.impliedMeanings.length }, inferredLeftOut: inferred.problems } : {};
            return {
              body: { ...withTerms, concepts: inferred.concepts, impliedMeanings: inferred.impliedMeanings },
              report: found.report,
              governed: governed.report,
              reading: { ...from.report, ...swept, ...counted },
            };
          });
        let defined: ReturnType<typeof read>;
        try {
          defined = read(reading);
        } catch (error) {
          // A reading that takes too long is refused like any other: it never sets its body of law aside.
          if (!(error instanceof BuildError) || reading.reading === undefined) throw error;
          defined = read({ report: { refused: `${READING_FILE} is refused: ${error.message}` } });
        }
        bodiesOfLaw.push(defined.body);
        reports.push({
          ...report,
          ...howRead,
          ...(register ? { register, amendments } : {}),
          definedTerms: defined.report,
          governedTerms: defined.governed,
          reading: defined.reading,
          crossReferences: patterns,
          ...(baseText.pdf ? { pdf: baseText.pdf } : {}),
        });
      }
      if (problem !== undefined) {
        // What the build did with the amendment records is kept, so the lawyer can see why applying them failed.
        reports.push({ ...report, ...howRead, problem, ...problemAt, crossReferences: patterns, ...(amendments ? { amendments } : {}) });
      }
    } catch (error) {
      // A base text is not the tool's own: one that cannot be split fails alone.
      if (!(error instanceof BuildError)) throw error;
      reports.push({ ...notBuilt({ shortName: definition.shortName, title: definition.title, file }, error.message), ...(error.at ? { problemAt: error.at } : {}), crossReferences: patterns });
    }
    });
    filesRead.set(folder, inputs);
  }

  // A second cite reaches one provision: a body of law with a provision that would carry
  // another's cite is set aside, as a base text that cannot be split is (issue #61).
  for (const { shortNames, problem } of citeClashes(bodiesOfLaw)) {
    for (const shortName of shortNames) {
      addProblem(reports, shortName, problem);
    }
  }
  // A pattern that names another body's cites is tested against that body's written styles once every definition is
  // known; a definition that fails is refused, and its body of law alone is set aside (issue #122).
  for (const [shortName, file] of definitionFiles) {
    const definition = definitions.get(shortName);
    if (definition === undefined) continue;
    const checked = withinTimeLimit(timeLimitMs, () => checkCitesOfOtherBodies(definition, [...definitions.values()]));
    const problem = checked.kind === "too slow" ? tooSlowProblem(timeLimitMs, "testing its cites of other bodies of law") : checked.value;
    if (problem !== undefined) addProblem(reports, shortName, `${file} is refused: ${problem}`);
  }
  // A fault between two definitions, as two bodies of law cited by the same name, sets aside the bodies it
  // involves, never the whole build (issue #119).
  const servable = bodiesOfLaw.filter((body) => reports.find((r) => r.shortName === body.shortName)?.problem === undefined);
  const isServable = (definition: BodyOfLawDefinition) => servable.some((body) => body.shortName === definition.shortName);
  const faults = definitionFaults([...definitions.values()].filter(isServable), [...definitions.values()].filter((d) => !isServable(d)), timeLimitMs);
  for (const { shortNames, problem } of faults) {
    for (const shortName of shortNames) addProblem(reports, shortName, problem);
  }
  const isServed = (body: BuiltBodyOfLaw) => reports.find((r) => r.shortName === body.shortName)?.problem === undefined;
  // A body of law whose references take too long to find is set aside, and the rest are linked again without it.
  let served: BuiltBodyOfLaw[];
  let found: ReturnType<typeof linkCrossReferences>["reports"];
  for (;;) {
    served = bodiesOfLaw.filter(isServed);
    const linked = linkCrossReferences(
      served.map((body) => ({ body, definition: definitions.get(body.shortName) ?? missingDefinition(body.shortName) })),
      // A body of law whose text is set aside is still held: a reference that names it says so (issue #60). One set
      // aside because two provisions would carry the same second cite is one of them (issue #61).
      [...definitions.values()].filter((definition) => !served.some((body) => body.shortName === definition.shortName)),
      timeLimitMs,
    );
    found = linked.reports;
    if (linked.tooSlow.length === 0) break;
    for (const shortName of linked.tooSlow) addProblem(reports, shortName, tooSlowProblem(timeLimitMs, "finding its cross-references"));
  }
  // A reference a renumbering left behind is flagged, with both candidate provisions (issue #15).
  flagReferencesLeftBehind(
    served.flatMap((body) => {
      const report = reports.find((r) => r.shortName === body.shortName);
      const definition = definitions.get(body.shortName);
      return report?.register && definition ? [{ body, definition, register: report.register, applied: report.amendments?.applied ?? [] }] : [];
    }),
  );
  for (const report of reports) {
    const listed = found.get(report.shortName);
    if (listed && report.crossReferences) report.crossReferences = { ...report.crossReferences, ...listed };
    // Every report on a folder's body of law bears the folder's name, as its definition must.
    const definitionSetAside = setAside.get(report.shortName);
    if (definitionSetAside !== undefined) report.definitionSetAside = definitionSetAside;
    const definitionSha256 = definitionFingerprints.get(report.shortName);
    if (definitionSha256 !== undefined) report.definitionSha256 = definitionSha256;
    const language = languages.get(report.shortName);
    if (language !== undefined) report.language = language;
    const read = filesRead.get(report.shortName);
    if (read !== undefined) report.filesRead = read;
  }
  return { library: { bodiesOfLaw: served }, checkReport: { bodiesOfLaw: reports } };
}

/** Adds a problem to a body of law's report, after any it already has: a body with a problem is set aside. */
function addProblem(reports: BaseTextReport[], shortName: string, problem: string): void {
  const report = reports.find((r) => r.shortName === shortName);
  if (report) report.problem = report.problem === undefined ? problem : `${report.problem} ${problem}`;
}

/** The work's result, or a BuildError that sets its body of law aside if it runs longer than the time limit (issue #119). */
function inTime<T>(ms: number, step: string, work: () => T): T {
  const done = withinTimeLimit(ms, work);
  if (done.kind === "too slow") throw new BuildError(tooSlowProblem(ms, step));
  return done.value;
}

/** The addresses of a body of law's rule groups and provisions, in the order of the text, each rule group just before its first member. */
export function addressesOf(body: BuiltBodyOfLaw): string[] {
  const groupStartingAt = new Map(body.ruleGroups.map((group) => [group.members[0], group]));
  return body.provisions.flatMap((provision) => {
    const group = groupStartingAt.get(provision.address.number);
    return (group ? [group, provision] : [provision]).map((numbered) => formatAddress(numbered.address));
  });
}

/** A body of law whose rule groups and provisions carry the identities given, in the order of `addressesOf`. */
function withIdentities(body: BuiltBodyOfLaw, identities: string[]): BuiltBodyOfLaw {
  const byAddress = new Map(addressesOf(body).map((address, i) => [address, identities[i]]));
  const given = <T extends NumberedText>(numbered: T): T => {
    const identity = parseIdentity(byAddress.get(formatAddress(numbered.address)) ?? "");
    return identity ? { ...numbered, identity } : numbered;
  };
  return { ...body, ruleGroups: body.ruleGroups.map(given), provisions: body.provisions.map(given) };
}

/**
 * One body of law read from its signed base text and split, without its
 * amendment register: what the lawyer is shown before signing the register.
 */
export async function readBodyOfLawForRegister(
  libraryDir: string,
  shortName: string,
): Promise<
  | { kind: "read"; title: string; language: Language; file: string; sha256: string; source: string; addresses: string[]; definitionSha256: string }
  | { kind: "problem"; problem: string }
> {
  const dir = join(libraryDir, BODIES_FOLDER, shortName);
  const read = await readDefinition(dir);
  if (read.kind === "refused") return { kind: "problem", problem: `No body of law ${shortName} could be loaded from ${BODIES_FOLDER}/${shortName}: ${read.problem}` };
  const definition = read.definition;
  const file = basename(definition.baseText.file);
  try {
    const baseText = await readBaseText(join(dir, definition.baseText.file), await readVerificationKey(libraryDir), false, definition.paragraphs.startsAt === "position");
    // The mechanical check is left to the build, which runs it at every start.
    const { body, report } = inTime(DEFAULT_TIME_LIMIT_MS, "splitting its base text", () => splitBodyOfLaw(definition, baseText.text, baseText.boxes));
    // A split the heading checks fail may have lost a provision: its addresses are no register's (issue #195).
    if (report.headingFailures) return { kind: "problem", problem: headingFailuresProblem(report.headingFailures) };
    return { kind: "read", title: definition.title, language: definition.baseText.language, file, sha256: baseText.sha256, source: definition.baseText.source, addresses: addressesOf(body), definitionSha256: read.sha256 };
  } catch (error) {
    if (!(error instanceof BuildError)) throw error;
    return { kind: "problem", problem: error.message };
  }
}

/** The Library as its record file holds it. Same Library, same bytes. */
export function serializeLibrary(library: Library): string {
  return JSON.stringify(library, null, 2) + "\n";
}

/**
 * Checks what the schema cannot about one definition, and gives its
 * cross-reference patterns with every example phrase checked, whether or not
 * the base text can be read.
 */
function checkDefinition(folder: string, definition: BodyOfLawDefinition): ReturnType<typeof checkPatterns> {
  // A pattern that compiles alone may not where the build puts it, as one that names a group the build's own pattern also names.
  const compiles = (field: string, compose: () => void) => {
    try {
      compose();
    } catch (error) {
      if (!(error instanceof SyntaxError)) throw error;
      throw new BuildError(`"${field}" is a pattern that does not compile where the build puts it: ${error.message}`);
    }
  };
  compiles("provision.number", () => {
    headingPattern(definition.provision);
    itemPattern(definition);
  });
  definition.structure.forEach((level, i) => compiles(`structure[${i}].number`, () => headingPattern(level)));
  const { ruleGroups } = definition;
  if (ruleGroups) compiles("ruleGroups.member", () => memberPattern(ruleGroups.member));
  if (definition.shortName !== folder) {
    throw new BuildError(`The definition in ${BODIES_FOLDER}/${folder} names the body of law "${definition.shortName}"; its folder must have the same name.`);
  }
  for (const marks of definition.markedCompilersNotes ?? []) {
    if (marks.opens.trim() === "" || marks.closes.trim() === "") {
      throw new BuildError(`The definition of ${definition.shortName} declares compiler's notes "${marks.name}" with no words to open or close them.`);
    }
  }
  if (definition.secondCite) {
    secondCitePattern(definition.shortName, definition.secondCite.pattern);
    checkCiteStyles(definition.shortName, definition.secondCite.styles);
  }
  for (const fix of definition.spacingFixes) {
    if (!closesGapsOnly(fix)) {
      throw new BuildError(`The definition of ${definition.shortName} declares a spacing fix on page ${fix.page}, but "${fix.reads}" is not "${fix.printed}" with gaps closed.`);
    }
  }
  for (const { printed, marker } of definition.footnoteMarkers ?? []) {
    const problem = markerFault(printed, marker);
    if (problem) throw new BuildError(`The definition of ${definition.shortName} declares a footnote marker that cannot be dropped: ${problem}`);
  }
  return checkPatterns(definition);
}

/** The agent's reading in a body of law's folder, when there is one and it is not refused; and who wrote it, or why it is refused. */
async function readingIn(dir: string, shortName: string): Promise<{ reading?: AgentsReading; report: Pick<ReadingReport, "written" | "refused"> }> {
  const read = await readReading(dir);
  if (read.kind === "none") return { report: {} };
  if (read.kind === "refused") return { report: { refused: read.problem } };
  try {
    checkDefinedTermRules(shortName, read.reading.definedTerms, read.reading.governedTerms);
  } catch (error) {
    if (!(error instanceof BuildError)) throw error;
    return { report: { refused: error.message } };
  }
  return { reading: read.reading, report: { written: { by: read.reading.writtenBy, on: read.reading.writtenOn } } };
}

/** Every heading failure as one problem, each with its page and line. */
function headingFailuresProblem(failures: { problem: string; at?: PlaceInText }[]): string {
  const each = failures.map(({ problem, at }) => (at ? `Page ${at.page}, line ${at.line}: ${problem}` : problem));
  return `${failures.length === 1 ? "A heading check fails" : `${failures.length} heading checks fail`}, all listed here. ${each.join(" ")}`;
}

/** The report on a body of law of which nothing could be read or split, saying why. */
function notBuilt(named: Pick<BaseTextReport, "shortName" | "title" | "file">, problem: string): BaseTextReport {
  return { ...named, problem, setAside: [], readAsText: [], skippedLabels: [], spacingFixes: [] };
}

function missingDefinition(shortName: string): never {
  throw new Error(`No definition was kept for ${shortName}.`);
}

export class BuildError extends Error {
  override name = "BuildError";

  /** Where in the base text the problem is, when it is at one place. */
  readonly at?: PlaceInText;

  constructor(message: string, at?: PlaceInText) {
    super(message);
    if (at) this.at = at;
  }
}

/** The structure units a provision is in that the provision before it was not, each with its depth. */
export function unitsEntered(previous: StructureUnit[], structure: StructureUnit[]): { unit: StructureUnit; depth: number }[] {
  const same = (a: StructureUnit, b: StructureUnit | undefined) =>
    b !== undefined && a.level === b.level && a.number === b.number && a.name === b.name;
  const firstChange = structure.findIndex((unit, i) => !same(unit, previous[i]));
  if (firstChange === -1) return [];
  return structure.slice(firstChange).map((unit, i) => ({ unit, depth: firstChange + i }));
}

/**
 * The structure paths to walk before a provision, in the order of the text:
 * each declared empty unit printed just before it, then its own. With no
 * provision, the empty units after the last one.
 */
export function pathsBefore(body: BuiltBodyOfLaw, provision?: NumberedText): StructureUnit[][] {
  return provision ? [...(provision.emptyUnitsBefore ?? []), provision.structure] : (body.emptyUnitsAtEnd ?? []);
}

const run = promisify(execFile);

/** Whether a fix's `reads` is its `printed` with some spaces taken out, and nothing else changed. */
function closesGapsOnly({ printed, reads }: SpacingFix): boolean {
  if (reads === printed || reads.trim() === "") return false;
  let r = 0;
  for (const character of printed) {
    if (character === reads[r]) r++;
    else if (character !== " ") return false;
  }
  return r === reads.length;
}

/**
 * Why a declared footnote marker could take out more than a marker, or
 * nothing when it cannot: it is only digits and the signs * † ‡, it ends its
 * words, and it is glued to a character that is neither a digit nor a space,
 * so no word or number of the text can be shortened by it.
 */
function markerFault(printed: string, marker: string): string | undefined {
  if (!/^[\p{N}*†‡]+$/u.test(marker)) return `"${marker}" is not a footnote marker's form: a marker is only digits and the signs * † ‡.`;
  if (!printed.endsWith(marker)) return `"${printed}" does not end with its marker "${marker}".`;
  const before = printed.charAt(printed.length - marker.length - 1);
  if (before === "" || /[\p{N}\s]/u.test(before)) return `the marker "${marker}" in "${printed}" is not glued to a word: the character before it must be neither a digit nor a space.`;
  // "52.2" or "9:30": a point, comma or colon after a digit is inside a number.
  if (/\p{N}[.,:]$/u.test(printed.slice(0, -marker.length))) return `the marker "${marker}" in "${printed}" is inside a number: a point, comma or colon after a digit stands before it.`;
  return undefined;
}

/**
 * A base text's words with its layout kept, and a second reading of it for the
 * mechanical check, each with how it was read. The file is read once; its
 * bytes must match the fingerprint the lawyer signed, and only those bytes are
 * read further. With `unsignedAllowed`, as in a trial build, a base text with
 * no signature file at all is read with none; one whose signature does not
 * verify is still refused.
 */
async function readBaseText(
  path: string,
  key: VerificationKeyOutcome,
  unsignedAllowed = false,
  positions = false,
): Promise<{ text: string; extraction: string; secondReading: string; secondExtraction: string; sha256: string; signed: SignedOn | undefined; pdf?: ServedPdf; pagesWithoutWords: number[]; boxes?: string }> {
  const file = basename(path);
  let bytes: Buffer;
  try {
    bytes = await readFile(path);
  } catch (error) {
    throw new BuildError(`${file} could not be read: ${error instanceof Error ? error.message : error}`);
  }
  const sha256 = sha256Of(bytes);
  let signed: SignedOn | undefined;
  if (!unsignedAllowed || (await hasSignatureFile(path))) {
    const verdict = await checkSignedBaseText(key, path, bytes);
    if (verdict.kind === "problem") throw new BuildError(verdict.problem);
    signed = { sha256: verdict.sha256, signedOn: verdict.signedOn };
  }

  if (!path.toLowerCase().endsWith(".pdf")) {
    if (positions) throw new BuildError(`${file} is a text file, which has no printed positions: paragraphs that start at a "position" need a PDF.`);
    // A text file needs no extraction, so its second reading checks the split alone.
    const [text, secondReading] = [bytes.toString("utf8"), bytes.toString("utf8")];
    return { text, extraction: "plain text", secondReading, secondExtraction: "the text file, read a second time", sha256, signed, pagesWithoutWords: [] };
  }
  // The split needs the layout, where indentation shows inciso nesting. The
  // second reading keeps the order the content is drawn in, and poppler joins
  // its letters into words by another path.
  const options = ["-layout", "-enc", "UTF-8"];
  try {
    // Newer poppler can join a word hyphenated across two lines, and is told
    // not to. An older one, such as Ubuntu 24.04's, has no such option and
    // stops on it. If an older one joins such a word, the two readings differ
    // there and the check fails, saying where.
    const { stdout: helpOut, stderr: help } = await run("pdftotext", ["-h"]);
    const keepHyphens = (help + helpOut).includes("-remove-hyphens") ? ["-remove-hyphens", "none"] : [];
    const secondOptions = ["-raw", ...keepHyphens, "-enc", "UTF-8"];
    // A third reading, only where the definition reads where lines are printed. It measures, and no word is taken from it.
    const boxOptions = ["-bbox-layout", "-enc", "UTF-8"];
    if (positions && !(help + helpOut).includes("-bbox-layout")) {
      throw new BuildError(`Reading where ${file}'s lines are printed needs pdftotext's -bbox-layout option, which this poppler does not have. Install a newer poppler.`);
    }
    const [first, second, boxes] = await Promise.all([pdftotext(options, bytes), pdftotext(secondOptions, bytes), positions ? pdftotext(boxOptions, bytes) : undefined]);
    // pdftotext prints its version on standard error.
    const { stdout: out, stderr } = await run("pdftotext", ["-v"]);
    const version = /version\s+(\S+)/.exec(stderr + out)?.[1] ?? "of unknown version";
    // pdftotext ends every page with a form feed, so what follows the last one is no page.
    const pages = first.split("\f").filter((page, i, all) => i < all.length - 1 || page.trim() !== "");
    const pagesWithoutWords = pages.flatMap((page, i) => (/\S/u.test(page) ? [] : [i + 1]));
    // Only PDFs with text are read: a scan's words would have to be guessed at.
    if (pagesWithoutWords.length === pages.length) throw new BuildError(`${file}: ${NO_TEXT}`);
    return {
      text: first,
      extraction: `poppler pdftotext ${version}, ${options.join(" ")}${boxes === undefined ? "" : `; where lines are printed from ${boxOptions.join(" ")}`}`,
      secondReading: second,
      secondExtraction: `poppler pdftotext ${version}, ${secondOptions.join(" ")}`,
      sha256,
      signed,
      pdf: { path, pages: pages.length },
      pagesWithoutWords,
      ...(boxes === undefined ? {} : { boxes }),
    };
  } catch (error) {
    if (error instanceof BuildError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT" && (error as NodeJS.ErrnoException).path === "pdftotext") {
      throw new BuildError(`Reading ${file} needs poppler's pdftotext, which was not found. Install poppler.`);
    }
    throw new BuildError(`pdftotext could not read ${file}: ${error instanceof Error ? error.message : error}`);
  }
}

/** Why a PDF in which no page has words is refused (issue #87). */
export const NO_TEXT = "This PDF has no text in it; it may be a scan. Scanned PDFs are not supported yet.";

/** pdftotext's reading of a PDF given as bytes on its standard input, so it reads exactly the bytes that were checked. */
async function pdftotext(options: string[], pdf: Buffer): Promise<string> {
  return (await runPoppler("pdftotext", [...options, "-", "-"], pdf)).toString("utf8");
}

/** A heading and the paragraphs under it, before rule groups are told apart. */
interface Entry {
  number: string;
  title: string;
  printedAs?: PrintedAs;
  structure: StructureUnit[];
  firstPage: number;
  lastPage: number;
  /**
   * Its paragraphs' lines, each paragraph with its first line's indent, and the indent its lines continue at when it is
   * an inciso that hangs; and, once it has a line, where its first line is.
   */
  paragraphs: { indent: number; lines: string[]; hangsAt?: number; laterAt?: number; first?: { where: string; at: PlaceInText } }[];
  /** The compiler's notes found by their marks inside it, in order. */
  compilersNotes: MarkedCompilersNote[];
  where: string;
  /** Its heading's place in the base text. */
  at: PlaceInText;
  members: Entry[];
}

/**
 * The layout rules, in columns, or in points from the left edge where lines are read at their printed positions.
 * `cutIn` is how far left of a paragraph's first line its later lines stand, in the cut-in layout.
 */
type Layout = Omit<Extract<ParagraphRule, { startsAt: "indent" }>, "startsAt"> & { cutIn?: number };

/** The layout rules, when the base text keeps a PDF's layout. */
function layoutOf(definition: BodyOfLawDefinition): Layout | undefined {
  const rule = definition.paragraphs;
  if (rule.startsAt === "indent") return rule;
  if (rule.startsAt !== "position") return undefined;
  const { headingNameIndent, paragraphIndent, indentStep, tolerance, hangingIncisos, laterLines } = rule;
  return {
    headingNameIndent,
    paragraphIndent,
    indentStep,
    indentTolerance: tolerance,
    ...(hangingIncisos ? { hangingIncisos } : {}),
    ...(laterLines === "at the left edge" ? {} : { cutIn: laterLines.leftOfFirstLineBy }),
  };
}

/** Whether a position, in points from the left edge, is one the layout's numbers give a line: the edge, a heading's name, a paragraph's first line at any depth, its later lines in the cut-in layout, or a hanging inciso's. */
function onDeclaredPosition(layout: Layout, at: number): boolean {
  const tolerance = layout.indentTolerance;
  const onSteps = (from: number) => at >= from - tolerance && Math.abs(at - from - Math.round((at - from) / layout.indentStep) * layout.indentStep) <= tolerance;
  const hang = layout.hangingIncisos?.hang;
  return (
    Math.abs(at) <= tolerance ||
    Math.abs(at - layout.headingNameIndent) <= tolerance ||
    onSteps(layout.paragraphIndent) ||
    (layout.cutIn !== undefined && onSteps(layout.paragraphIndent - layout.cutIn)) ||
    (hang !== undefined && (Math.abs(at - hang) <= tolerance || onSteps(layout.paragraphIndent + hang)))
  );
}

/** Paragraphs of set-aside lines. A blank line or a new page ends one. */
class SetAsideParagraphs {
  readonly paragraphs: string[] = [];
  private open: string[] = [];
  private page = 0;

  add(line: Line): void {
    if (line.page !== this.page || line.words === "") this.close();
    this.page = line.page;
    if (line.words !== "") this.open.push(line.words);
  }

  close(): void {
    if (this.open.length > 0) this.paragraphs.push(joinLines(this.open));
    this.open = [];
  }
}

/** Splits one body of law's base text into provisions, using its definition only. */
function splitBodyOfLaw(
  definition: BodyOfLawDefinition,
  rawText: string,
  boxes?: string,
): { body: BuiltBodyOfLaw; report: Omit<BaseTextReport, "extraction"> } {
  const provisionHeading = headingPattern(definition.provision);
  const levelHeadings = definition.structure.map(headingPattern);
  // The heading of a structure level a line is, unnumbered or numbered, with the level's index.
  const readLevelHeading = (words: string): { index: number; heading: HeadingLine } | undefined => {
    const whole = joinLines([words]);
    for (const [index, level] of definition.structure.entries()) {
      if (level.unnumbered?.includes(whole)) return { index, heading: { number: "", name: whole } };
      const heading = readHeading(levelHeadings[index], level, words);
      if (heading) return { index, heading };
    }
    return undefined;
  };
  const layout = layoutOf(definition);
  const file = basename(definition.baseText.file);

  const where = (line: Pick<Line, "page" | "lineOnPage">) => `${definition.shortName}, ${file} page ${line.page} line ${line.lineOnPage}`;
  const placeOf = (line: Pick<Line, "page" | "lineOnPage">): PlaceInText => ({ page: line.page, line: line.lineOnPage });

  const frontMatter = new SetAsideParagraphs();
  const compilersNotes = new SetAsideParagraphs();
  const into: Record<SetAsideKind, SetAsideParagraphs | undefined> = {
    exclusion: undefined,
    "compiler's note": compilersNotes,
    "front matter": frontMatter,
  };
  const setAside = setAsideRules(definition).map(({ kind, rule }) => ({ kind, rule, lines: 0, taken: [] as LineSetAside[], into: into[kind] }));
  const takingFrom: RulesTaking = new Map();
  const readAsText: BaseTextReport["readAsText"] = [];

  const entries: Entry[] = [];
  // Every heading read, in the order of the text: a structure unit, with its depth and page, or a provision's entry.
  const headingsRead: HeadingRead[] = [];
  const path: (StructureUnit | undefined)[] = [];
  let current: Entry | undefined;
  // Adds a line to the name of the heading just read, while that name may still run on.
  let runOn: ((line: Line) => void) | undefined;
  // The structure unit just headed whose level's name runs on by a count of lines, and how many it may still take.
  let nameRun: { unit: StructureUnit; lines: number; left: number } | undefined;
  // The provision just headed, while its second cite may still be on the next line: until
  // the provision's text begins, or another heading. A title that runs on renews the wait.
  const citeAtEnd = definition.secondCite ? secondCitePattern(definition.shortName, definition.secondCite.pattern) : undefined;
  let citeMayRunOn: Entry | undefined;
  // The provision whose heading's name may still run on, in a text with its layout kept.
  let headingRunningOn: Entry | undefined;
  // The last line of words kept, and whether it belonged to a heading.
  let previous: string | undefined;
  let previousWasHeading = false;
  // In a text whose paragraphs are separated by blank lines: the page of the last line of words kept,
  // and whether blank lines came after it.
  let previousPage = 0;
  let blankBefore = false;
  const headingNamesRunOn = definition.paragraphs.startsAt === "blank line" && definition.paragraphs.headingNamesRunOn === true;

  const cutter = new CompilersNoteCutter(definition.markedCompilersNotes ?? []);
  // The notes in the line just read. Each goes with the provision that line
  // leaves current, so a note on a heading's line goes with that heading's
  // provision.
  let opened: MarkedCompilersNote[] = [];
  // The last page of the line just read, when it was put together around a
  // note. The provision it goes with came from that page too, though none of
  // the words left may show it. A line still being put together, while a note
  // runs on, gives no page until it is read, since until then the provision
  // it goes with is not known.
  let notePage: number | undefined;
  const keepOpenedNotes = () => {
    for (const note of opened) {
      if (!current) throw new BuildError(`${where(note)}: a compiler's note outside any provision: "${note.words}"`, placeOf(note));
      current.compilersNotes.push(note);
    }
    if (current && notePage !== undefined) current.lastPage = Math.max(current.lastPage, notePage);
    opened = [];
    notePage = undefined;
  };

  const position = definition.paragraphs.startsAt === "position" ? definition.paragraphs : undefined;
  const lines = withSpacingFixed(position && boxes !== undefined ? withPositions(linesOf(rawText), boxes) : linesOf(rawText), definition);
  // Where lines are read at their printed positions, every kept line must have one, at or right of the left edge.
  if (position) {
    const taking = new Map<SetAsideRule, number>();
    // Words inside a marked compiler's note are kept with the note, and the split never reads where they stand.
    const notes = new CompilersNoteCutter(definition.markedCompilersNotes ?? []);
    const astray: string[] = [];
    let first: Line | undefined;
    for (const read of lines) {
      if (read.words === "" || setAside.some(({ rule }) => takes(rule, read, taking))) continue;
      const line = notes.cut(read).line;
      if (line === undefined || line.words === "") continue;
      const fault =
        line.x === undefined
          ? "its printed position could not be measured"
          : line.x < position.leftEdge - position.tolerance
            ? `it is printed at ${line.x} points, left of the left edge at ${position.leftEdge}: page furniture to set aside, or the left edge is wrong`
            : undefined;
      if (fault === undefined) continue;
      first ??= line;
      astray.push(`Page ${line.page}, line ${line.lineOnPage}: ${fault}: "${line.words}"`);
    }
    if (first) {
      throw new BuildError(`${astray.length === 1 ? "A kept line stands" : `${astray.length} kept lines stand`} where the split cannot read it, all listed here. ${astray.join(" ")}`, placeOf(first));
    }
  }
  // Words broken across lines are joined only where the definition declares lineEndHyphens.
  const hyphens = definition.lineEndHyphens ? new LineEndJoins(definition.lineEndHyphens, lines.map((l) => l.words)) : undefined;
  // A heading's name with a line run on to it.
  const runOnto = (name: string, line: Line) => (hyphens ? hyphens.join([name, line.words], { where: where(line), at: placeOf(line) }) : joinLines([name, line.words]));
  // Each kept line of text at none of the positions the definition's numbers give, as a centred line.
  const offPositions: NonNullable<BaseTextReport["offPositions"]> = [];
  const declaredText = declaredNotHeadings(lines, definition);
  const opensLike = openingTest(definition);
  // Each kept line that opens like a heading and was not read as one, for the checks once every heading is known.
  const opensLikeHeading: { line: Line; opening: Opening; demoted: boolean }[] = [];
  // A line put together around a compiler's note may carry another line's place than the one declared.
  const declared = (line: Line) => declaredText.has(placeKey(line));
  // A heading read and then demoted is checked by the number it was read with, whatever the opening test makes of it.
  const notedIfOpensLikeHeading = (line: Line, demoted = false, read?: Opening) => {
    const opening = read ?? opensLike(line.words);
    if (opening && !declared(line)) opensLikeHeading.push({ line, opening, demoted });
  };

  for (const read of lines) {
    keepOpenedNotes();
    const taker = setAside.find((r) => takes(r.rule, read, takingFrom));
    if (taker) {
      if (read.words !== "") {
        taker.lines++;
        taker.taken.push({ page: read.page, line: read.lineOnPage, words: read.words });
      }
      taker.into?.add(read);
      continue;
    }
    frontMatter.close();
    compilersNotes.close();

    // A line whose words are all a note's is left out, as if it were not there: it is no blank line.
    // Its page is still one the provision came from, since the note is kept with the provision.
    const cut = cutter.cut(read);
    opened = cut.opened;
    notePage = cut.lastPage;
    if (!cut.line) continue;
    // shortcut: a line that opens with a marked compiler's note keeps the row's x, which is the note's; measure each word's x if a definition ever needs it.
    const line = position && cut.line.words !== "" ? { ...cut.line, indent: (cut.line.x ?? position.leftEdge) - position.leftEdge } : cut.line;

    if (line.words === "") {
      runOn = undefined;
      // A blank line does not end the wait for a heading's cite: a page break leaves blank lines.
      // In a PDF's layout, blank lines also come from page breaks, which do
      // not end a paragraph or a sentence.
      if (!layout) blankBefore = true;
      continue;
    }
    if (blankBefore) {
      blankBefore = false;
      // Blank lines around a page's foot, such as its footnotes and number, do not end a
      // paragraph whose last line ends no sentence: it goes on at the top of the next page,
      // unless that page opens with an inciso's label or a heading.
      const opensWithLabel = definition.incisos !== false && labelOf(definition.incisos, line.words) !== undefined;
      const opensWithHeading = readLevelHeading(line.words) !== undefined || readHeading(provisionHeading, definition.provision, line.words) !== undefined;
      const goesOnOverPage =
        previous !== undefined && line.page !== previousPage && !endsSentence(definition, previous) && !opensWithLabel && !opensWithHeading;
      if (!goesOnOverPage) {
        previous = undefined;
        current?.paragraphs.push({ indent: 0, lines: [] });
      }
    }
    previousPage = line.page;

    // A second cite may break across a heading's line and the next, or wrap whole on to the next.
    const headed = citeMayRunOn;
    citeMayRunOn = undefined;
    if (headed && citeAtEnd && citeRunsOn(citeAtEnd, headed.title, line.words)) {
      notedIfOpensLikeHeading(line);
      headed.title = runOnto(headed.title, line);
      headed.lastPage = line.page;
      previous = line.words;
      continue;
    }

    // A heading never continues a sentence.
    const mayBeHeading = previous === undefined || previousWasHeading || endsSentence(definition, previous);

    // A line the definition declares is text is never read as a heading.
    const mayBeRead = !declared(line) && !declared(read);
    const levelRead = mayBeRead ? readLevelHeading(line.words) : undefined;
    const levelIndex = levelRead?.index ?? -1;
    const levelHeading = levelRead?.heading;
    const heading = levelHeading || !mayBeRead ? undefined : readHeading(provisionHeading, definition.provision, line.words);
    const demoted = (levelHeading !== undefined || heading !== undefined) && !mayBeHeading;
    if (demoted) {
      // Read as text, as the sentence it continues; the checks below list it or fail on it.
    } else if (levelHeading) {
      current = undefined;
      const level = definition.structure[levelIndex];
      // Every outer level must be open, but none above a level that may stand alone, this one or one it is in.
      const from = definition.structure.slice(0, levelIndex + 1).findLastIndex((l) => l.mayStandAlone === true);
      for (let outer = Math.max(0, from); outer < levelIndex; outer++) {
        if (!path[outer]) {
          throw new BuildError(
            `${where(line)}: a ${definition.structure[levelIndex].name} heading comes before any ${definition.structure[outer].name}.`,
            placeOf(line),
          );
        }
      }
      path.length = levelIndex;
      const unit: StructureUnit = { level: level.name, number: levelHeading.number, name: levelHeading.name, ...(levelHeading.printedAs ? { printedAs: levelHeading.printedAs } : {}) };
      path[levelIndex] = unit;
      headingsRead.push({ unit, depth: levelIndex, page: line.page, at: placeOf(line), structure: path.filter((u): u is StructureUnit => u !== undefined), line: joinLines([line.words]) });
      runOn = (next) => (unit.name = runOnto(unit.name, next));
      nameRun = level.nameRunsOn ? { unit, lines: level.nameRunsOn.lines, left: level.nameRunsOn.lines } : undefined;
      headingRunningOn = undefined;
      previous = line.words;
      previousWasHeading = true;
      continue;
    } else if (heading) {
      nameRun = undefined;
      const entry: Entry = {
        number: heading.number,
        title: heading.name,
        ...(heading.printedAs ? { printedAs: heading.printedAs } : {}),
        structure: path.filter((unit): unit is StructureUnit => unit !== undefined),
        firstPage: line.page,
        lastPage: line.page,
        paragraphs: [],
        compilersNotes: [],
        where: where(line),
        at: placeOf(line),
        members: [],
      };
      entries.push(entry);
      headingsRead.push({ entry });
      current = entry;
      runOn = (next) => (entry.title = runOnto(entry.title, next));
      headingRunningOn = entry;
      if (citeAtEnd && !citeAtEnd.test(entry.title)) citeMayRunOn = entry;
      previous = line.words;
      previousWasHeading = true;
      continue;
    }
    notedIfOpensLikeHeading(
      line,
      demoted,
      !demoted ? undefined : levelHeading ? { level: definition.structure[levelIndex].name } : heading ? { number: heading.number } : undefined,
    );
    if (position && layout && !onDeclaredPosition(layout, line.indent)) offPositions.push({ page: line.page, line: line.lineOnPage, words: line.words, fromLeftEdge: line.indent });

    // A level's name that runs on by a count of lines takes every line until the next heading, up to that count.
    if (nameRun) {
      const { unit, lines } = nameRun;
      if (nameRun.left === 0) {
        throw new BuildError(
          `${where(line)}: the name of ${unit.level} ${unit.number || unit.name} runs on past the ${lines === 1 ? "1 line" : `${lines} lines`} its level's nameRunsOn allows, to "${line.words}".`,
          placeOf(line),
        );
      }
      nameRun.left--;
      unit.name = runOnto(unit.name, line);
      previous = line.words;
      continue;
    }

    // Where incisos may hang, a line that opens with a label opens one wherever a sentence may begin.
    // Elsewhere a line's label plays no part in where a paragraph begins.
    const hanging = layout?.hangingIncisos;
    const hangingLabel = hanging !== undefined && definition.incisos !== false && labelOf(definition.incisos, line.words) !== undefined;
    const opensInciso = hangingLabel && mayBeHeading;
    // A heading's name runs on where the line is not where a paragraph begins.
    const beginsParagraph = layout !== undefined && line.indent > layout.indentTolerance && line.indent < layout.headingNameIndent;
    if (runOn && (layout ? !beginsParagraph : headingNamesRunOn) && !opensInciso) {
      runOn(line);
      // The wait for a cite is worked out again from the whole title so far:
      // words that ran on may follow what looked like a cite, or open one.
      if (citeAtEnd && headingRunningOn) citeMayRunOn = citeAtEnd.test(headingRunningOn.title) ? undefined : headingRunningOn;
      previous = line.words;
      continue;
    }
    runOn = undefined;
    // Where blank lines separate paragraphs, a line that opens with the label
    // next after one already read in the provision, right after a line that
    // ends a sentence, opens an inciso with no blank line before it. A
    // reference wrapped on to a line's start, "…under the rule" and "(c) of…",
    // follows no sentence's end.
    const incisos = layout ? false : definition.incisos;
    const label = incisos ? labelOf(incisos, line.words) : undefined;
    const opensNextInciso =
      incisos !== false &&
      label !== undefined &&
      previous !== undefined &&
      endsSentence(definition, previous) &&
      (current?.paragraphs.some(({ lines }) => {
        const before = lines.length > 0 ? labelOf(incisos, lines[0]) : undefined;
        return before !== undefined && [...label.positions].some(([sequence, position]) => before.positions.get(sequence) === position - 1);
      }) ??
        false);
    previous = line.words;
    previousWasHeading = false;

    if (!current) {
      // Every word must have a place. Words between a structure heading and
      // the first provision are not built yet, so the build stops rather than
      // drop them.
      throw new BuildError(`${where(line)}: words outside any provision: "${line.words}"`, placeOf(line));
    }
    current.lastPage = line.page;
    const last = current.paragraphs.at(-1);
    // A line at the indent a hanging inciso continues at continues it, unless
    // it opens an inciso where a sentence may begin. So "Véase el apartado
    // Núm." followed by "(b) del reglamento." is one inciso, where the
    // definition declares the abbreviation, and "Incluye:" followed by "(1)"
    // opens a nested one.
    const continuesHanging = layout !== undefined && last?.hangsAt !== undefined && Math.abs(line.indent - last.hangsAt) <= layout.indentTolerance;
    // The cut-in layout: a line continues the open paragraph where its later lines stand, unless its label opens
    // a paragraph where a sentence may begin. A reference wrapped to a line's start, "(c) of this section", stands
    // where later lines stand and follows no sentence's end.
    const cutIn = layout?.cutIn;
    const atLaterLines =
      cutIn !== undefined && last !== undefined && last.lines.length > 0 && layout !== undefined && standsAtLaterLines(definition, last, cutIn, layout.indentTolerance, line.indent);
    const opensByLabel = cutIn !== undefined && definition.incisos !== false && labelOf(definition.incisos, line.words) !== undefined && (mayBeHeading || !atLaterLines);
    const starts =
      cutIn !== undefined
        ? opensByLabel || !atLaterLines
        : opensInciso || opensNextInciso || (!continuesHanging && (layout ? line.indent > layout.indentTolerance : last?.lines.length === 0));
    if (starts || !last) {
      const first = { where: where(line), at: placeOf(line) };
      current.paragraphs.push({ indent: line.indent, lines: [line.words], ...(hanging && hangingLabel ? { hangsAt: line.indent + hanging.hang } : {}), first });
    } else {
      // Once a paragraph has a second line, its later lines stand where that line stands.
      if (cutIn !== undefined) last.laterAt ??= line.indent;
      // A paragraph a blank line opened has its first line now.
      if (last.lines.length === 0) {
        last.first = { where: where(line), at: placeOf(line) };
        last.indent = line.indent;
      }
      last.lines.push(line.words);
    }
  }
  keepOpenedNotes();
  frontMatter.close();
  compilersNotes.close();
  const neverClosed = setAside.find((r) => r.rule === rangeNeverClosed(setAside.map((s) => s.rule), takingFrom));
  if (neverClosed) {
    const opened = neverClosed.taken[0] && { page: neverClosed.taken[0].page, lineOnPage: neverClosed.taken[0].line };
    const message = `the ${neverClosed.kind} rule "${neverClosed.rule.name}" opens a range here that never meets its "until" line, /${neverClosed.rule.until?.source}/`;
    throw new BuildError(opened ? `${where(opened)}: ${message}` : `${definition.shortName}: ${message}`, opened && placeOf(opened));
  }
  const unclosed = cutter.unclosed;
  if (unclosed) throw new BuildError(`${where(unclosed)}: a compiler's note opens here and never closes: "${unclosed.words}"`, placeOf(unclosed));

  const wrappedReferences: LineSetAside[] = [];
  const { failures: headingFailures, empty } = headingChecks(definition, entries, headingsRead, opensLikeHeading, readAsText, wrappedReferences);
  const numberSkips = numberSkipsIn(entries);

  const { ruleGroups, provisions } = tellRuleGroupsApart(definition, entries);
  const seen = new Set<string>();
  const skippedLabels: BaseTextReport["skippedLabels"] = [];
  const labelsInsideLines: NonNullable<BaseTextReport["labelsInsideLines"]> = [];
  const build = (entry: Entry): NumberedText => {
    const address: Address = { bodyOfLaw: definition.shortName, number: entry.number };
    const key = formatAddress(address);
    if (seen.has(key)) throw new BuildError(`${entry.where}: a second heading has the address ${key}.`, entry.at);
    seen.add(key);
    const { title, cite } = citeAtEnd ? takeCite(citeAtEnd, entry.title) : { title: entry.title, cite: undefined };
    return {
      address,
      // The identity a provision new in this base text would take. The build
      // gives each one its identity from the register's history (ADR 0003).
      identity: { bodyOfLaw: definition.shortName, numberOnEntry: entry.number, source: definition.baseText.source },
      title,
      ...(entry.printedAs ? { printedAs: entry.printedAs } : {}),
      structure: entry.structure.map((unit) => ({ ...unit })),
      pages: Array.from({ length: entry.lastPage - entry.firstPage + 1 }, (_, i) => entry.firstPage + i),
      text: paragraphsOf(entry, definition, skippedLabels, labelsInsideLines, hyphens),
      ...(entry.compilersNotes.length > 0 ? { compilersNotes: entry.compilersNotes.map((note) => note.words) } : {}),
      ...(cite ? { secondCite: cite } : {}),
      // Found once every body of law is built, so that a reference to another can be resolved.
      crossReferences: [],
    };
  };
  // A declared empty unit goes with the provision the text prints next, a rule group's first member for a rule group.
  const emptyBefore = new Map<Entry, StructureUnit[][]>();
  const atEnd: StructureUnit[][] = [];
  for (const { structure, next } of empty) {
    const copy = structure.map((unit) => ({ ...unit }));
    const anchor = next ? (next.members[0] ?? next) : undefined;
    if (anchor) emptyBefore.set(anchor, [...(emptyBefore.get(anchor) ?? []), copy]);
    else atEnd.push(copy);
  }
  const builtGroups = ruleGroups.map((group) => ({ ...build(group), members: group.members.map((m) => m.number) }));
  const builtProvisions = provisions.map((entry) => {
    const before = emptyBefore.get(entry);
    return before ? { ...build(entry), emptyUnitsBefore: before } : build(entry);
  });

  // In the order of the text: a rule group's notes come before its first member's.
  const groupStartingAt = new Map(ruleGroups.map((group) => [group.members[0], group]));
  const compilersNotesInText = provisions.flatMap((provision) => {
    const group = groupStartingAt.get(provision);
    return (group ? [group, provision] : [provision]).flatMap((entry) =>
      entry.compilersNotes.map(({ markName, page, words }) => ({ markName, address: formatAddress({ bodyOfLaw: definition.shortName, number: entry.number }), page, words })),
    );
  });

  const withoutSecondCite = definition.secondCite
    ? builtProvisions.flatMap((provision) => {
        const group = builtGroups.find((g) => g.members[0] === provision.address.number);
        return (group ? [group, provision] : [provision]).filter((numbered) => !numbered.secondCite).map((numbered) => formatAddress(numbered.address));
      })
    : undefined;

  const builtByNumber = new Map([...builtGroups, ...builtProvisions].map((numbered) => [numbered.address.number, numbered]));
  const groupNumbers = new Set(ruleGroups.map((group) => group.number));
  const memberNumbers = new Set(ruleGroups.flatMap((group) => group.members.map((member) => member.number)));
  const headings: HeadingFound[] = headingsRead.map((read) => {
    if ("unit" in read) return { kind: "structure", depth: read.depth, level: read.unit.level, number: read.unit.number, title: read.unit.name, page: read.page };
    const { entry } = read;
    return {
      kind: groupNumbers.has(entry.number) ? "rule group" : "provision",
      depth: entry.structure.length + (memberNumbers.has(entry.number) ? 1 : 0),
      level: definition.provision.words[0],
      number: entry.number,
      title: builtByNumber.get(entry.number)?.title ?? entry.title,
      page: entry.firstPage,
    };
  });

  const hyphenProblem = hyphens?.problem();
  if (hyphenProblem) throw new BuildError(`${definition.shortName}, ${file}: ${hyphenProblem.message}`, hyphenProblem.at);

  if (builtProvisions.length === 0) {
    throw new BuildError(`${definition.shortName}: no provision found in ${file}.`);
  }

  return {
    body: {
      shortName: definition.shortName,
      title: definition.title,
      provisionWord: definition.provision.words[0],
      ...(definition.secondCite ? { secondCiteName: definition.secondCite.name, secondCiteStyles: [...definition.secondCite.styles] } : {}),
      baseText: { language: definition.baseText.language, ...sourceOf(definition.baseText) },
      frontMatter: frontMatter.paragraphs,
      compilersNotes: compilersNotes.paragraphs,
      definedTerms: [],
      governedTerms: [],
      concepts: [],
      impliedMeanings: [],
      ruleGroups: builtGroups,
      provisions: builtProvisions,
      ...(atEnd.length > 0 ? { emptyUnitsAtEnd: atEnd } : {}),
    },
    report: {
      shortName: definition.shortName,
      title: definition.title,
      file,
      setAside: setAside.map(({ kind, rule, lines, taken }) => ({ kind, rule, lines, taken })),
      readAsText,
      ...(wrappedReferences.length > 0 ? { wrappedReferences } : {}),
      ...(headingFailures.length > 0 ? { headingFailures } : {}),
      ...(definition.notHeadings ? { notHeadings: lines.filter((line) => declaredText.has(placeKey(line))).map(({ page, lineOnPage, words }) => ({ page, line: lineOnPage, words })) } : {}),
      ...(definition.emptyUnits ? { emptyUnits: definition.emptyUnits.map(({ level, number }) => ({ level, number })) } : {}),
      ...(numberSkips.length > 0 ? { numberSkips } : {}),
      ...(labelsInsideLines.length > 0 ? { labelsInsideLines } : {}),
      ...(offPositions.length > 0 ? { offPositions } : {}),
      ...(hyphens ? { lineEndHyphens: hyphens.report() } : {}),
      headings,
      skippedLabels,
      spacingFixes: definition.spacingFixes.map(({ page, printed, reads }) => ({ page, printed, reads })),
      ...(definition.footnoteMarkers ? { footnoteMarkers: definition.footnoteMarkers.map(({ page, printed, marker }) => ({ page, printed, marker })) } : {}),
      ...(compilersNotesInText.length > 0 ? { compilersNotesInText } : {}),
      ...(withoutSecondCite ? { withoutSecondCite } : {}),
    },
  };
}

/**
 * Whether a line, at `at` points from the left edge, stands where the open paragraph's later lines stand in the
 * cut-in layout: `cutIn` left of its first line, or where its second line stands once it has one; or, while it
 * has one line that ends no sentence, at that line's own position, as flush text printed with no first-line indent.
 */
function standsAtLaterLines(definition: BodyOfLawDefinition, paragraph: Entry["paragraphs"][number], cutIn: number, tolerance: number, at: number): boolean {
  const near = (position: number) => Math.abs(at - position) <= tolerance;
  if (paragraph.laterAt !== undefined) return near(paragraph.laterAt);
  return near(paragraph.indent - cutIn) || (paragraph.lines.length === 1 && !endsSentence(definition, paragraph.lines[0]) && near(paragraph.indent));
}

/** The lines with each declared spacing fix made, then each declared footnote marker dropped. Each must find its words once on its page. */
function withSpacingFixed(lines: Line[], definition: BodyOfLawDefinition): Line[] {
  const fixed = [...lines];
  for (const fix of definition.spacingFixes) {
    // The index of the line for each time the fix's words are found on its page.
    const found: number[] = [];
    for (const [i, line] of fixed.entries()) {
      if (line.page !== fix.page) continue;
      for (let at = line.words.indexOf(fix.printed); at !== -1; at = line.words.indexOf(fix.printed, at + 1)) found.push(i);
    }
    if (found.length !== 1) {
      throw new BuildError(
        `${definition.shortName}: the declared spacing fix "${fix.printed}" is found ${found.length === 0 ? "on no line" : `${found.length} times`} of page ${fix.page}; it must be found once.`,
      );
    }
    const i = found[0];
    fixed[i] = { ...fixed[i], words: fixed[i].words.replace(fix.printed, () => fix.reads) };
  }
  const dropped = withFootnoteMarkersDropped(fixed, definition.footnoteMarkers ?? []);
  if ("problem" in dropped) throw new BuildError(`${definition.shortName}: ${dropped.problem}`);
  return dropped.lines;
}

/** A line's page and line on it, as one key. */
function placeKey(line: Pick<Line, "page" | "lineOnPage">): string {
  return `${line.page}:${line.lineOnPage}`;
}

/** The places of the lines the definition declares are not headings. Each declaration must find its words once on its page. */
function declaredNotHeadings(lines: Line[], definition: BodyOfLawDefinition): Set<string> {
  const places = new Set<string>();
  for (const { page, printed } of definition.notHeadings ?? []) {
    // The schema refuses empty words; a search for them would never end.
    if (printed === "") throw new BuildError(`${definition.shortName}: a line declared under notHeadings gives no words.`);
    const found: Line[] = [];
    for (const line of lines) {
      if (line.page !== page) continue;
      for (let at = line.words.indexOf(printed); at !== -1; at = line.words.indexOf(printed, at + 1)) found.push(line);
    }
    if (found.length !== 1) {
      throw new BuildError(
        `${definition.shortName}: the line declared under notHeadings "${printed}" is found ${found.length === 0 ? "on no line" : `${found.length} times`} of page ${page}; it must be found once.`,
      );
    }
    places.add(placeKey(found[0]));
  }
  return places;
}

/** A heading the split read: a structure unit, with its depth, place and the units it is in, itself last; or a provision's entry. */
type HeadingRead = { unit: StructureUnit; depth: number; page: number; at: PlaceInText; structure: StructureUnit[]; line: string } | { entry: Entry };

/** How a line opens like a heading: with a structure level's word, or with the provision's word and a number. */
type Opening = { level: string } | { number: string };

// What a line that opens like a heading prints after the part of its number the form reads: letters or digits joined
// to it, a "." joined to a digit, or a "-" joined to a letter or digit. "103A", "103.1" and "103-1" are not 103 but
// numbers of their own; in "2.Horario" the "." is a separator.
const NUMBER_GOES_ON = "[\\p{L}\\p{N}]*(?:\\.\\p{N}[\\p{L}\\p{N}]*|-[\\p{L}\\p{N}]+)*";

/** Text with its accents taken off: "e" for "é". */
function withoutAccents(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "");
}

/**
 * Whether a line opens like a heading, using only the definition's heading
 * forms, with accents folded. A structure level's word opens one as a whole
 * word, in the capitals the form gives, whatever follows. The provision's
 * word, in any capitals, opens one with whitespace and a number in its
 * form after it, the number ending there.
 */
function openingTest(definition: BodyOfLawDefinition): (words: string) => Opening | undefined {
  const levels = definition.structure.map((level) => ({ name: level.name, words: level.words.map(withoutAccents) }));
  const provisionWords = definition.provision.words.map((word) => withoutAccents(word).toLowerCase());
  const ordinal = definition.provision.separators.filter((separator) => /^\p{L}/u.test(separator)).map(escapeRegExp);
  // A letter that begins one of the form's separators, as "ro." in "1ro.", ends the number.
  const rest = ordinal.length === 0 ? NUMBER_GOES_ON : `(?:(?=${ordinal.join("|")})|${NUMBER_GOES_ON})`;
  const number = new RegExp(`^\\s+(?<number>${definition.provision.number.source})(?<rest>${rest})`, "u");
  return (words) => {
    const folded = withoutAccents(words);
    for (const level of levels) {
      if (level.words.some((word) => folded.startsWith(word) && !/[\p{L}\p{N}]/u.test(folded.charAt(word.length)))) return { level: level.name };
    }
    for (const word of provisionWords) {
      if (folded.slice(0, word.length).toLowerCase() !== word) continue;
      // The whole number as printed, so "1.1" is never taken for a provision 1 that is found.
      const groups = number.exec(folded.slice(word.length))?.groups;
      if (groups?.number !== undefined) return { number: groups.number + (groups.rest ?? "") };
    }
    return undefined;
  };
}

/**
 * The checks that no heading went missing (issue #195), each failure with
 * its place. A line that opens like a structure heading and was not read as
 * one fails. One that opens like a provision's heading is listed, in
 * `readAsText` when it was read as text for the sentence it continues, when a
 * provision found carries its number, and fails when none does. A structure unit with no provision under it, in it or in a unit
 * inside it, fails unless the definition declares it.
 */
function headingChecks(
  definition: BodyOfLawDefinition,
  entries: Entry[],
  headingsRead: HeadingRead[],
  opensLikeHeading: { line: Line; opening: Opening; demoted: boolean }[],
  readAsText: BaseTextReport["readAsText"],
  wrappedReferences: LineSetAside[],
): { failures: { problem: string; at?: PlaceInText }[]; empty: { structure: StructureUnit[]; next: Entry | undefined }[] } {
  const empty: { structure: StructureUnit[]; next: Entry | undefined }[] = [];
  const matchedEmpty: EmptyUnit[] = [];
  const failures: { problem: string; at?: PlaceInText }[] = [];
  const numbers = new Set(entries.map((entry) => entry.number));
  const ifText = "If it is a heading, the heading form does not describe it. If it is text, declare it under notHeadings.";
  for (const { line, opening, demoted } of opensLikeHeading) {
    const at = { page: line.page, line: line.lineOnPage };
    if ("level" in opening) {
      failures.push({ problem: `This line opens like a ${opening.level} heading and was not read as one: "${line.words}". ${ifText}`, at });
    } else if (numbers.has(opening.number)) {
      (demoted ? readAsText : wrappedReferences).push({ page: line.page, line: line.lineOnPage, words: line.words });
    } else {
      failures.push({ problem: `This line opens like the heading of ${definition.provision.words[0]} ${opening.number}, which is not among the provisions found: "${line.words}". ${ifText}`, at });
    }
  }
  for (const [i, read] of headingsRead.entries()) {
    if (!("unit" in read)) continue;
    const next = headingsRead.slice(i + 1).find((later) => !("unit" in later) || later.depth <= read.depth);
    if (next !== undefined && !("unit" in next)) continue;
    // A unit with no number is named by its own line as printed, without any name that runs on after it.
    const { level } = read.unit;
    const number = read.unit.number || read.line;
    const declared = (definition.emptyUnits ?? []).find((unit) => unit.level === level && unit.number === number);
    if (declared) {
      matchedEmpty.push(declared);
      const next = headingsRead.slice(i + 1).find((later) => !("unit" in later));
      empty.push({ structure: read.structure, next: next && "entry" in next ? next.entry : undefined });
      continue;
    }
    failures.push({
      problem: `${level} ${number} has no provision under it. That is almost always a contents line read as a heading, or provisions under it that the heading form does not describe. If the law prints it empty, as a reserved or repealed unit, declare it under emptyUnits.`,
      at: read.at,
    });
  }
  // A declaration that matches no empty unit is stale: the unit has provisions, or is not there.
  for (const declared of definition.emptyUnits ?? []) {
    if (!matchedEmpty.includes(declared)) {
      failures.push({ problem: `emptyUnits declares ${declared.level} ${declared.number}, but no unit of that level and number is found without a provision. Take the declaration out, or correct it.` });
    }
  }
  return { failures: failures.sort((a, b) => (a.at?.page ?? Infinity) - (b.at?.page ?? Infinity) || (a.at?.line ?? 0) - (b.at?.line ?? 0)), empty };
}

/** Each place two provision numbers in a row, each whole or of whole numbers joined by ".", skip a whole number or go down. */
function numberSkipsIn(entries: Entry[]): NonNullable<BaseTextReport["numberSkips"]> {
  const parts = (number: string) => (/^\d+(?:\.\d+)*$/.test(number) ? number.split(".").map(Number) : undefined);
  const skips: NonNullable<BaseTextReport["numberSkips"]> = [];
  for (const [i, entry] of entries.entries()) {
    const before = i > 0 ? parts(entries[i - 1].number) : undefined;
    const after = parts(entry.number);
    if (!before || !after) continue;
    const length = Math.min(before.length, after.length);
    const first = before.slice(0, length).findIndex((part, j) => part !== after[j]);
    const goesDown = first === -1 ? after.length < before.length : after[first] < before[first];
    const skipsWhole = before.length === 1 && after.length === 1 && after[0] !== before[0] + 1;
    if (goesDown || skipsWhole) skips.push({ after: entries[i - 1].number, number: entry.number, goesDown });
  }
  return skips;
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
  const member = memberPattern(definition.ruleGroups.member);

  let head: Entry | undefined;
  for (const entry of entries) {
    const group = member.exec(entry.number)?.groups?.group;
    if (group === undefined) {
      head = entry;
    } else if (head?.number === group) {
      head.members.push(entry);
    } else {
      throw new BuildError(`${entry.where}: ${entry.number} does not follow its rule heading ${group}.`, entry.at);
    }
  }
  return {
    ruleGroups: entries.filter((e) => e.members.length > 0),
    provisions: entries.filter((e) => e.members.length === 0),
  };
}

/** A provision's paragraphs, with each inciso's label and how far the original indents each paragraph. */
function paragraphsOf(
  entry: Entry,
  definition: BodyOfLawDefinition,
  skipped: BaseTextReport["skippedLabels"],
  inside: NonNullable<BaseTextReport["labelsInsideLines"]>,
  hyphens: LineEndJoins | undefined,
): Paragraph[] {
  const layout = layoutOf(definition);
  const tolerance = layout?.indentTolerance ?? 0;
  // The incisos open at this point, outermost first.
  const open: { sequence: IncisoSequence; position: number; label: string; indent: number; closed: boolean }[] = [];

  const read = entry.paragraphs
    .filter(({ lines }) => lines.length > 0)
    .map(({ indent, lines, first, laterAt }) => {
      const words = hyphens ? hyphens.join(lines, first ?? entry) : joinLines(lines);
      return { indent, laterAt, words, label: definition.incisos ? labelOf(definition.incisos, words) : undefined, first: first ?? entry };
    });
  // Whether a label after paragraph `index` is the next in this inciso's sequence.
  const goesOn = (index: number, inciso: (typeof open)[number]) =>
    read.slice(index + 1).some(({ label }) => label?.positions.get(inciso.sequence) === inciso.position + 1);

  // A label next in an open sequence, printed inside the paragraph right after a sentence's end, as "… plazo. (c) El…".
  const listInside = (words: string) => {
    for (const inciso of open.toReversed()) {
      const next = labelAt(inciso.sequence, inciso.position + 1);
      if (next === undefined || !definition.incisos) continue;
      const label = `${definition.incisos.open}${next}${definition.incisos.close}`;
      for (let at = words.indexOf(label, 1); at !== -1; at = words.indexOf(label, at + 1)) {
        if (/\s$/u.test(words.slice(0, at)) && endsSentence(definition, words.slice(0, at).trimEnd())) {
          inside.push({ number: entry.number, label });
          return;
        }
      }
    }
  };

  const paragraphs: Paragraph[] = [];
  for (const [index, { indent, laterAt, words, label, first }] of read.entries()) {

    // How far the original indents the paragraph, in steps beyond a paragraph's first line; in the cut-in
    // layout, where its later lines stand, in steps. Without layout rules there are no steps: a paragraph
    // without a label stands as deep as the innermost open inciso it is indented as far as (an inciso, as
    // deep as it is nested).
    const indentDepth = layout
      ? Math.max(0, Math.round(((layout.cutIn !== undefined ? (laterAt ?? indent - layout.cutIn) : indent - layout.paragraphIndent)) / layout.indentStep))
      : Math.max(0, open.findLastIndex((inciso) => inciso.indent <= indent));
    if (!label) {
      // A paragraph without a label, printed no deeper than an inciso, closes
      // it when its sequence does not go on: nothing after the paragraph sits
      // inside it. While the sequence goes on, the paragraph belongs to the
      // inciso, as "Además, la demanda deberá incluir…" belongs to 58.3(c).
      if (layout) {
        for (const inciso of open) if (inciso.indent >= indent - tolerance && !goesOn(index, inciso)) inciso.closed = true;
      }
      paragraphs.push({ depth: indentDepth, words });
      listInside(words);
      continue;
    }

    // An ambiguous label, such as "(i)", is read by its place: it continues
    // an open sequence it can follow, the one indented like it first and
    // otherwise the innermost, or else it begins a new sequence. A label
    // printed right after another ("(A)(i)") always begins one inside it.
    const place = (label: NonNullable<typeof read[number]["label"]>, chained: boolean) => {
      const starts = [...label.positions].find(([, position]) => position === 1)?.[0];
      const follows = (exactly: boolean) => {
        const candidates: number[] = [];
        for (let i = open.length - 1; i >= 0; i--) {
          const position = label.positions.get(open[i].sequence);
          if (position === undefined || !(exactly ? position === open[i].position + 1 : position > open[i].position)) continue;
          // A label that could begin a sequence, printed deeper than the inciso it would follow, begins one: "(i)" under "(h)" is a numeral.
          if (exactly && layout && starts !== undefined && indent - open[i].indent > tolerance) continue;
          candidates.push(i);
        }
        return candidates.find((i) => layout && Math.abs(open[i].indent - indent) <= tolerance) ?? candidates[0] ?? -1;
      };
      let level = chained ? -1 : follows(true);
      if (level === -1 && starts !== undefined) {
        // A new sequence sits inside the innermost open inciso whose label is
        // indented less, and that no paragraph without a label has closed.
        if (layout && !chained) {
          while (open.length > 0 && ((open.at(-1)?.indent ?? 0) >= indent - tolerance || open.at(-1)?.closed)) open.pop();
        }
        open.push({ sequence: starts, position: 0, label: "", indent, closed: false });
        level = open.length - 1;
      }
      if (level === -1) {
        // The base text skips a label, or prints one where no paragraph begins.
        // The label is read as the next in its sequence, and the skip is reported.
        level = follows(false);
        if (level === -1) throw new BuildError(`${first.where}: the inciso ${label.text} follows no inciso it could come after.`, first.at);
        skipped.push({ number: entry.number, label: label.text, follows: open[level].label });
      }
      open.length = level + 1;
      const position = label.positions.get(open[level].sequence) ?? 0;
      open[level] = { ...open[level], position, label: label.text, indent, closed: false };
      return level;
    };
    let level = place(label, false);
    if (label.then) level = place(label.then, true);
    paragraphs.push({ inciso: open.map((o) => o.label).join(""), depth: layout ? indentDepth : level, words });
    listInside(words);
  }
  return paragraphs;
}

/** The inciso label that opens a paragraph, with its place in each sequence it could belong to. */
function labelOf(form: IncisoForm, words: string): Label | undefined {
  const match = new RegExp(`^${escapeRegExp(form.open)}\\s*([0-9\\p{L}]+)\\s*${escapeRegExp(form.close)}`, "u").exec(words);
  const token = match?.[1];
  if (match === null || token === undefined) return undefined;
  const positions = new Map<IncisoSequence, number>();
  for (const sequence of form.sequences) {
    const position = positionIn(sequence, token);
    if (position !== undefined) positions.set(sequence, position);
  }
  if (positions.size === 0) return undefined;
  // A second label touching the first, "(A)(i)", that can begin a sequence opens with it. One that cannot, "(j)(2)", is a reference.
  const rest = words.slice(match[0].length);
  const second = /^\s/u.test(rest) ? undefined : labelOf(form, rest);
  const then = second && [...second.positions.values()].includes(1) ? second : undefined;
  return { text: `${form.open}${token}${form.close}`, positions, then };
}

type Label = { text: string; positions: Map<IncisoSequence, number>; then?: Label };

/** Where a label stands in a sequence, counted from 1, or undefined when it is not in it. */
function positionIn(sequence: IncisoSequence, token: string): number | undefined {
  if (typeof sequence !== "string") {
    const index = sequence.labels.indexOf(token);
    return index === -1 ? undefined : index + 1;
  }
  switch (sequence) {
    case "a":
      return /^[a-z]$/.test(token) ? token.charCodeAt(0) - 96 : undefined;
    case "1":
      return /^[1-9]\d*$/.test(token) ? Number(token) : undefined;
    case "i":
      return /^[ivxlc]+$/.test(token) ? romanValue(token.toUpperCase()) : undefined;
  }
}

/** The label at a place in a sequence, counted from 1, or undefined when the sequence has none there. */
function labelAt(sequence: IncisoSequence, position: number): string | undefined {
  if (typeof sequence !== "string") return sequence.labels[position - 1];
  switch (sequence) {
    case "a":
      return position <= 26 ? String.fromCharCode(96 + position) : undefined;
    case "1":
      return String(position);
    case "i":
      return toRoman(position).toLowerCase();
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

/** Lines joined into running text. Line breaks and runs of spaces left by justified text are not significant. */
function joinLines(lines: string[]): string {
  return lines.join(" ").replace(/\s+/g, " ").trim();
}

/** Whether a line ends a sentence: it ends as `sentenceEnd` says, and not with one of the definition's abbreviations standing as a word. */
function endsSentence(definition: BodyOfLawDefinition, line: string): boolean {
  if (!definition.sentenceEnd.test(line)) return false;
  return !(definition.abbreviations ?? []).some((abbreviation) => {
    if (!line.endsWith(abbreviation)) return false;
    const before = line.slice(0, line.length - abbreviation.length);
    return before === "" || !/[\p{L}\p{N}]$/u.test(before);
  });
}

/**
 * A definition's second-cite pattern, compiled to find the cite at the end of
 * a heading's name. A pattern that does not compile, or that names no title or
 * no section, refuses its definition, and its body of law alone is set aside.
 */
function secondCitePattern(shortName: string, pattern: string): RegExp {
  let compiled: RegExp;
  try {
    compiled = new RegExp(`(?:${pattern})\\s*$`, "u");
  } catch (error) {
    throw new BuildError(`The definition of ${shortName} declares a second cite whose pattern does not compile: ${error instanceof Error ? error.message : error}`);
  }
  const groups = new RegExp(`(?:${pattern})|`, "u").exec("")?.groups ?? {};
  for (const part of ["title", "section"]) {
    if (!(part in groups)) throw new BuildError(`The definition of ${shortName} declares a second cite whose pattern names no part "${part}".`);
  }
  return compiled;
}

/**
 * Whether the line after a heading's name is nothing but the rest of a cite
 * that ends the two joined: a cite broken across the two lines, or wrapped
 * whole on to the next. A line with other words before a cite is the
 * provision's text.
 */
function citeRunsOn(citeAtEnd: RegExp, name: string, next: string): boolean {
  const joinedName = joinLines([name]);
  const match = citeAtEnd.exec(joinLines([joinedName, next]));
  // The name and the next line are joined by one space; the cite must start no later than the next line does.
  return match !== null && match.index <= joinedName.length + 1;
}

/** A heading's name with the second cite at its end taken out, and the cite as printed, with single spaces, and its parts. */
function takeCite(citeAtEnd: RegExp, name: string): { title: string; cite: SecondCite | undefined } {
  const match = citeAtEnd.exec(name);
  const title = match?.groups?.title;
  const section = match?.groups?.section;
  if (!match || title === undefined || section === undefined) return { title: name, cite: undefined };
  return { title: name.slice(0, match.index).trimEnd(), cite: { printed: joinLines([match[0]]), title, section } };
}

/** A heading line read: its number and name, and how it printed its word and separator when not as the form's first ones with a space before the name. */
interface HeadingLine {
  number: string;
  name: string;
  printedAs?: PrintedAs;
}

/** The heading a line is, or undefined when the line is not one. */
function readHeading(pattern: RegExp, form: HeadingForm, line: string): HeadingLine | undefined {
  const groups = pattern.exec(line)?.groups;
  if (groups?.number === undefined) return undefined;
  const name = groups.name ?? "";
  const word = groups.word ?? "";
  const separator = groups.separator ?? "";
  const nameJoined = name !== "" && groups.space === "";
  const plain = word === form.words[0] && separator === form.separators[0] && !nameJoined;
  return { number: groups.number, name, ...(plain ? {} : { printedAs: { word, separator, ...(nameJoined ? { nameJoined: true as const } : {}) } }) };
}

/** A rule group member's whole number, in the form the definition gives. */
function memberPattern(member: RegExp): RegExp {
  return new RegExp(`^(?:${member.source})$`, "u");
}

// After a heading's number, no digit, no "." or "-" joined to a digit, and no "-" joined to a letter: "Regla 4.5" is
// never Regla 4, nor "3-A" 3. No letter either, unless a separator begins with one, as "ro." in "1ro.".
const HEADING_NUMBER_ENDS = "(?!\\p{N}|[.\\-]\\p{N}|-\\p{L})";
const NO_LETTER_AFTER = "(?!\\p{L})";

/** A whole heading line: one of the form's words, a number, one of its separators, longest first, then an optional name. */
function headingPattern(form: HeadingForm): RegExp {
  const words = form.words.map(escapeRegExp).join("|");
  const separators = [...form.separators].sort((a, b) => b.length - a.length).map(escapeRegExp).join("|");
  const space = form.spaceBeforeName === "optional" ? "\\s*" : "\\s+";
  return new RegExp(
    `^(?<word>${words})\\s+(?<number>${form.number.source})${HEADING_NUMBER_ENDS}${form.separators.some((separator) => /^\p{L}/u.test(separator)) ? "" : NO_LETTER_AFTER}(?<separator>${separators})(?:(?<space>${space})(?<name>.*\\S))?\\s*$`,
    "u",
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** What a base text's publisher says about it, and nothing else the definition gives. */
function sourceOf({ compilation, publisher, upToDate, official }: BaseTextSource): BaseTextSource {
  return { compilation, publisher, upToDate, official };
}
