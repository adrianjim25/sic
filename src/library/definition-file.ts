// The one reader of a body of law's definition (issue #85, ADR 0007). The
// build, the register command and the amendment watch load definitions only
// through it.
//
// A definition is data, never a program: <library>/bodies/<shortName>/
// definition.json, checked against the fixed schema below, which produces the
// BodyOfLawDefinition the build works with. The file's bytes are read once,
// and exactly those bytes are parsed.
//
// - A field the schema does not know, a value of the wrong kind, a field given
//   twice, and a pattern that does not compile are refused, with the field
//   named. A refused definition serves none of its body of law's text; every
//   other body of law is still served.
// - Patterns are strings. Each is compiled with the flags the build sets,
//   PATTERN_FLAGS; a definition gives none, neither after slashes nor inside
//   the pattern.
// - A piece of a pattern may be named once, in `patternPieces`, and used in
//   any pattern of the same file as {{NAME}}. It is put in by plain
//   substitution before the pattern is compiled. A piece may use other pieces.
//   A piece that is not named is refused.
// - Any object may carry a `note`: an explanation for the people who read the
//   file. The build keeps notes out of every rule.
//
// The agent's reading (issue #160, ADR 0008) is read here too, from
// reading.json beside the definition, against a schema as fixed. It is outside
// the lawyer's signature, so it is never trusted: a refused reading leaves its
// body of law served, without a reading.
//
// No definition is ever run (issue #86). A definition.ts, as definitions were
// written before they were data, is never loaded, whether or not a
// definition.json is beside it: the read says it was set aside, and a folder
// with no definition.json serves no text.

import { lstat } from "node:fs/promises";
import { readFile } from "./files-read.ts";
import { join } from "node:path";

import { sha256Of } from "./signed-base-text.ts";

import type {
  BaseTextSource,
  BodyOfLawDefinition,
  CompilersNoteMarks,
  CrossReferenceExample,
  CrossReferencePattern,
  CrossReferenceRules,
  EmptyUnit,
  HeadingForm,
  IncisoForm,
  IncisoSequence,
  NotAHeading,
  ParagraphRule,
  SecondCiteForm,
  SetAsideRule,
  SpacingFix,
  LineEndHyphens,
  FootnoteMarker,
  StructureLevel,
} from "./definition.ts";
import type { AgentsReading, DefinedTermRule, GovernedTermRule, NotADefinition } from "./defined-terms.ts";
import type { ConceptRule, ImpliedMeaningRule, QuotedRule } from "./inferred.ts";
import { isCalendarDate } from "./calendar.ts";
import { LANGUAGES } from "./register.ts";
import { UNSHOWABLE_SAYS, unshowableIn } from "./showable.ts";

/** The file that holds a body of law's definition, in its folder. */
export const DEFINITION_FILE = "definition.json";
/** The file that holds a body of law's agent's reading, in its folder. No signature covers it. */
export const READING_FILE = "reading.json";
/** The longest line of a reading: who wrote it, a reason, a term, a form. */
const LONGEST_LINE = 300;
/** The longest sentence of the text a reading may explain. */
const LONGEST_SENTENCE = 5_000;
/** The file a body of law's definition was a program in, before definitions were data. It is never loaded. */
const PROGRAM_FILE = "definition.ts";
/** The flags every pattern of a definition is compiled with. */
const PATTERN_FLAGS = "u";

/**
 * A definition read, or why it is refused; either way, with the name of the
 * file it was read from, and, when a definition.ts was in the folder, the
 * sentence that says it was set aside.
 */
export type DefinitionRead =
  | { kind: "read"; definition: BodyOfLawDefinition; file: string; sha256: string; setAside?: string }
  | { kind: "refused"; problem: string; file: string; setAside?: string };

/** Reads the definition in a body of law's folder, or says why it is refused. */
export async function readDefinition(bodyDir: string): Promise<DefinitionRead> {
  const hasProgram = await hasDefinitionTs(bodyDir);
  const setAside = hasProgram ? { setAside: `${PROGRAM_FILE} in its folder was set aside and never loaded: a definition is data, read only from ${DEFINITION_FILE}.` } : {};
  let bytes: Buffer;
  try {
    bytes = await readFile(join(bodyDir, DEFINITION_FILE));
  } catch (error) {
    // The reason names a definition.ts left there, since the Reader shows the reason alone.
    const missing = hasProgram ? `There is no ${DEFINITION_FILE} in its folder, and the ${PROGRAM_FILE} there is never loaded.` : `There is no ${DEFINITION_FILE} in its folder.`;
    const problem = (error as NodeJS.ErrnoException).code === "ENOENT" ? missing : `${DEFINITION_FILE} could not be read: ${messageOf(error)}`;
    return { kind: "refused", problem, file: DEFINITION_FILE, ...setAside };
  }
  try {
    // The fingerprint of exactly the bytes parsed, which the review page shows and a signed register will name (ADR 0007).
    return { kind: "read", definition: parseDefinition(bytes), file: DEFINITION_FILE, sha256: sha256Of(bytes), ...setAside };
  } catch (error) {
    if (error instanceof Refusal) return { kind: "refused", problem: `${DEFINITION_FILE} is refused: ${error.message}`, file: DEFINITION_FILE, ...setAside };
    throw error;
  }
}

/** An agent's reading read, the folder having none, or why the one there is refused. */
export type ReadingRead = { kind: "read"; reading: AgentsReading } | { kind: "none" } | { kind: "refused"; problem: string };

/** Reads the agent's reading in a body of law's folder, or says why it is refused. */
export async function readReading(bodyDir: string): Promise<ReadingRead> {
  let bytes: Buffer;
  try {
    bytes = await readFile(join(bodyDir, READING_FILE));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { kind: "none" };
    return { kind: "refused", problem: `${READING_FILE} could not be read: ${messageOf(error)}` };
  }
  try {
    return { kind: "read", reading: readingOf(parseJson(bytes)) };
  } catch (error) {
    if (error instanceof Refusal) return { kind: "refused", problem: `${READING_FILE} is refused: ${error.message}` };
    throw error;
  }
}

/** Whether a body of law's folder holds a definition.ts. Only its name is looked at: it is never read. */
async function hasDefinitionTs(bodyDir: string): Promise<boolean> {
  try {
    await lstat(join(bodyDir, PROGRAM_FILE));
    return true;
  } catch {
    return false;
  }
}

/** A definition from the bytes of its file, checked against the schema. */
function parseDefinition(bytes: Uint8Array): BodyOfLawDefinition {
  return definitionOf(parseJson(bytes));
}

/** The JSON value in the bytes of a file, with no field given twice. */
function parseJson(bytes: Uint8Array): unknown {
  let json: string;
  try {
    json = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    throw new Refusal("it is not UTF-8 text.");
  }
  if (json.startsWith("﻿")) throw new Refusal("it begins with a byte-order mark; save it as UTF-8 without one.");
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch (error) {
    throw new Refusal(`it is not JSON: ${messageOf(error)}`);
  }
  const twice = fieldGivenTwice(json);
  if (twice !== undefined) throw new Refusal(`"${twice}" is given twice.`);
  return value;
}

class Refusal extends Error {
  override name = "Refusal";
}

// ---------------------------------------------------------------------------
// The schema. Each function takes a value and the path to it, and gives the
// value in the shape the build works with, or refuses it naming the path.

function definitionOf(value: unknown): BodyOfLawDefinition {
  const fields = [
    "patternPieces",
    "shortName",
    "title",
    "citedAs",
    "baseText",
    "provision",
    "structure",
    "ruleGroups",
    "paragraphs",
    "sentenceEnd",
    "secondCite",
    "abbreviations",
    "incisos",
    "exclusions",
    "compilersNotes",
    "markedCompilersNotes",
    "frontMatter",
    "spacingFixes",
    "lineEndHyphens",
    "footnoteMarkers",
    "notHeadings",
    "emptyUnits",
    "crossReferences",
    "measureTitles",
  ];
  const d = objectOf(value, "", fields);
  const pieces = piecesOf(d.patternPieces, "patternPieces");
  return {
    shortName: textField(d, "shortName", ""),
    title: textField(d, "title", ""),
    citedAs: listField(d, "citedAs", "", textOf),
    baseText: baseTextOf(required(d, "baseText", ""), "baseText"),
    provision: headingFormOf(required(d, "provision", ""), "provision", pieces),
    structure: listField(d, "structure", "", (v, path) => structureLevelOf(v, path, pieces)),
    ruleGroups: ruleGroupsOf(required(d, "ruleGroups", ""), "ruleGroups", pieces),
    paragraphs: paragraphsOf(required(d, "paragraphs", ""), "paragraphs"),
    sentenceEnd: patternField(d, "sentenceEnd", "", pieces),
    ...optional(d, "secondCite", "", (v, path) => secondCiteOf(v, path, pieces)),
    ...optional(d, "abbreviations", "", (v, path) => listOf(v, path, textOf)),
    incisos: incisosOf(required(d, "incisos", ""), "incisos"),
    exclusions: setAsideRulesOf(required(d, "exclusions", ""), "exclusions", pieces),
    compilersNotes: setAsideRulesOf(required(d, "compilersNotes", ""), "compilersNotes", pieces),
    ...optional(d, "markedCompilersNotes", "", (v, path) => listOf(v, path, marksOf)),
    frontMatter: setAsideRulesOf(required(d, "frontMatter", ""), "frontMatter", pieces),
    spacingFixes: listField(d, "spacingFixes", "", spacingFixOf),
    ...optional(d, "lineEndHyphens", "", lineEndHyphensOf),
    ...optional(d, "footnoteMarkers", "", (v, path) => listOf(v, path, footnoteMarkerOf)),
    ...optional(d, "notHeadings", "", (v, path) => listOf(v, path, notAHeadingOf)),
    ...optional(d, "emptyUnits", "", (v, path) => listOf(v, path, emptyUnitOf)),
    crossReferences: crossReferencesOf(required(d, "crossReferences", ""), "crossReferences", pieces),
    ...optional(d, "measureTitles", "", (v, path) => listOf(v, path, textOf)),
  };
}

function baseTextOf(value: unknown, path: string): BodyOfLawDefinition["baseText"] {
  const b = objectOf(value, path, ["language", "file", "source", "compilation", "publisher", "upToDate", "official"]);
  return {
    language: choiceField(b, "language", path, LANGUAGES),
    file: textField(b, "file", path),
    source: textField(b, "source", path),
    compilation: textField(b, "compilation", path),
    publisher: textField(b, "publisher", path),
    upToDate: textField(b, "upToDate", path),
    official: officialOf(required(b, "official", path), fieldPath(path, "official")),
  };
}

function officialOf(value: unknown, path: string): BaseTextSource["official"] {
  const says = choiceOf(objectOf(value, path, ["says", "words"]).says, fieldPath(path, "says"), ["official", "not official", "nothing"] as const);
  if (says === "nothing") {
    objectOf(value, path, ["says"]);
    return { says };
  }
  const o = objectOf(value, path, ["says", "words"]);
  return { says, words: textField(o, "words", path) };
}

function headingFormOf(value: unknown, path: string, pieces: Pieces, more: readonly string[] = []): HeadingForm {
  const h = objectOf(value, path, ["word", "number", "separator", "spaceBeforeName", ...more]);
  return {
    words: oneOrMoreField(h, "word", path),
    number: patternField(h, "number", path, pieces),
    separators: oneOrMoreField(h, "separator", path, true),
    spaceBeforeName: h.spaceBeforeName === undefined ? "required" : choiceOf(h.spaceBeforeName, fieldPath(path, "spaceBeforeName"), ["required", "optional"] as const),
  };
}

/**
 * One text or a list of them. A list holds at least one, and, when
 * `notEmpty`, none that is empty: a heading with no separator beside one
 * with a separator would let a number's tail read as a name.
 */
function oneOrMoreField(record: Record<string, unknown>, field: string, path: string, notEmpty = false): string[] {
  const value = required(record, field, path);
  const at = fieldPath(path, field);
  if (typeof value === "string") return [value];
  if (!Array.isArray(value)) wrongKind(at, "text or a list of texts", value);
  const list = listOf(value, at, textOf);
  if (list.length === 0) throw new Refusal(`"${at}" is an empty list; give at least one.`);
  if (list.some((text) => text === "")) {
    if (notEmpty) throw new Refusal(`"${at}" lists an empty separator; a list gives none.`);
    throw new Refusal(`"${at}" lists an empty word; a list gives none.`);
  }
  return list;
}

function structureLevelOf(value: unknown, path: string, pieces: Pieces): StructureLevel {
  const s = objectOf(value, path, ["name", "word", "number", "separator", "spaceBeforeName", "unnumbered", "mayStandAlone", "nameRunsOn"]);
  return {
    name: textField(s, "name", path),
    ...headingFormOf(value, path, pieces, ["name", "unnumbered", "mayStandAlone", "nameRunsOn"]),
    ...optional(s, "unnumbered", path, (v, at) => listOf(v, at, textOf)),
    ...optional(s, "mayStandAlone", path, booleanOf),
    ...optional(s, "nameRunsOn", path, (v, at) => {
      const n = objectOf(v, at, ["lines"]);
      const lines = wholeField(n, "lines", at);
      if (lines < 1) throw new Refusal(`"${fieldPath(at, "lines")}" must be at least 1.`);
      return { lines };
    }),
  };
}

function ruleGroupsOf(value: unknown, path: string, pieces: Pieces): BodyOfLawDefinition["ruleGroups"] {
  if (value === false) return false;
  if (!isRecord(value)) wrongKind(path, "false or an object", value);
  const r = objectOf(value, path, ["member"]);
  return { member: patternField(r, "member", path, pieces) };
}

function paragraphsOf(value: unknown, path: string): ParagraphRule {
  const startsAt = choiceOf(objectOf(value, path, null).startsAt, fieldPath(path, "startsAt"), ["blank line", "indent", "position"] as const);
  if (startsAt === "blank line") {
    const p = objectOf(value, path, ["startsAt", "headingNamesRunOn"]);
    return { startsAt, ...optional(p, "headingNamesRunOn", path, booleanOf) };
  }
  if (startsAt === "position") {
    const p = objectOf(value, path, ["startsAt", "leftEdge", "tolerance", "headingNameIndent", "paragraphIndent", "indentStep", "hangingIncisos", "laterLines"]);
    const laterLinesAt = fieldPath(path, "laterLines");
    const laterLines = required(p, "laterLines", path);
    const read = {
      startsAt,
      leftEdge: wholeField(p, "leftEdge", path),
      tolerance: wholeField(p, "tolerance", path),
      headingNameIndent: wholeField(p, "headingNameIndent", path),
      paragraphIndent: wholeField(p, "paragraphIndent", path),
      indentStep: indentStepOf(p, path),
      ...optional(p, "hangingIncisos", path, (v, at) => ({ hang: wholeField(objectOf(v, at, ["hang"]), "hang", at) })),
      laterLines:
        laterLines === "at the left edge"
          ? laterLines
          : isRecord(laterLines)
            ? { leftOfFirstLineBy: wholeField(objectOf(laterLines, laterLinesAt, ["leftOfFirstLineBy"]), "leftOfFirstLineBy", laterLinesAt) }
            : wrongKind(laterLinesAt, `"at the left edge" or an object with "leftOfFirstLineBy"`, laterLines),
    } as const;
    // Both say where an inciso's later lines stand, and could disagree.
    if (read.hangingIncisos && read.laterLines !== "at the left edge") wrongKind(fieldPath(path, "hangingIncisos"), `absent when "laterLines" is "leftOfFirstLineBy"`, read.hangingIncisos);
    return read;
  }
  const p = objectOf(value, path, ["startsAt", "headingNameIndent", "paragraphIndent", "indentStep", "indentTolerance", "hangingIncisos"]);
  return {
    startsAt,
    headingNameIndent: wholeField(p, "headingNameIndent", path),
    paragraphIndent: wholeField(p, "paragraphIndent", path),
    indentStep: indentStepOf(p, path),
    indentTolerance: wholeField(p, "indentTolerance", path),
    ...optional(p, "hangingIncisos", path, (v, at) => {
      const h = objectOf(v, at, ["hang"]);
      return { hang: wholeField(h, "hang", at) };
    }),
  };
}

function secondCiteOf(value: unknown, path: string, pieces: Pieces): SecondCiteForm {
  const s = objectOf(value, path, ["name", "pattern", "styles"]);
  return {
    name: textField(s, "name", path),
    // The build compiles a second cite's pattern into patterns of its own.
    pattern: patternField(s, "pattern", path, pieces).source,
    styles: listField(s, "styles", path, textOf),
  };
}

function incisosOf(value: unknown, path: string): false | IncisoForm {
  if (value === false) return false;
  if (!isRecord(value)) wrongKind(path, "false or an object", value);
  const i = objectOf(value, path, ["open", "close", "sequences"]);
  return {
    open: textField(i, "open", path),
    close: textField(i, "close", path),
    sequences: listField(i, "sequences", path, sequenceOf),
  };
}

function sequenceOf(value: unknown, path: string): IncisoSequence {
  if (typeof value === "string") return choiceOf(value, path, ["a", "1", "i"] as const);
  if (!isRecord(value)) wrongKind(path, `"a", "1", "i" or an object with "labels"`, value);
  const s = objectOf(value, path, ["labels"]);
  return { labels: listField(s, "labels", path, textOf) };
}

function setAsideRulesOf(value: unknown, path: string, pieces: Pieces): SetAsideRule[] {
  return listOf(value, path, (v, at) => {
    const r = objectOf(v, at, ["name", "pages", "line", "from", "until"]);
    if (r.line !== undefined && r.from !== undefined) {
      throw new Refusal(`"${at}" gives both "line" and "from"; a rule gives at most one.`);
    }
    if (r.until !== undefined && (r.line !== undefined || (r.from === undefined && r.pages === undefined))) {
      throw new Refusal(`"${fieldPath(at, "until")}" ends a range, which starts at "from" or at the first line of "pages"; give it with one of those and never with "line".`);
    }
    return {
      name: textField(r, "name", at),
      ...optional(r, "pages", at, (p, pagesAt) => {
        const pages = objectOf(p, pagesAt, ["first", "last"]);
        return {
          first: wholeField(pages, "first", pagesAt),
          last: wholeField(pages, "last", pagesAt),
        };
      }),
      ...optional(r, "line", at, (p, lineAt) => patternOf(p, lineAt, pieces)),
      ...optional(r, "from", at, (p, fromAt) => patternOf(p, fromAt, pieces)),
      ...optional(r, "until", at, (p, untilAt) => patternOf(p, untilAt, pieces)),
    };
  });
}

function marksOf(value: unknown, path: string): CompilersNoteMarks {
  const m = objectOf(value, path, ["name", "opens", "closes"]);
  return {
    name: textField(m, "name", path),
    opens: textField(m, "opens", path),
    closes: textField(m, "closes", path),
  };
}

function spacingFixOf(value: unknown, path: string): SpacingFix {
  const f = objectOf(value, path, ["page", "printed", "reads"]);
  return {
    page: wholeField(f, "page", path),
    printed: printedField(f, path),
    reads: textField(f, "reads", path),
  };
}

/** Each pair is two words joined by the hyphen a line ends with, and none is declared twice or both ways. */
function lineEndHyphensOf(value: unknown, path: string): LineEndHyphens {
  const h = objectOf(value, path, ["keep", "drop"]);
  const pair = (v: unknown, at: string) => {
    const text = textOf(v, at);
    if (!BROKEN_PAIR.test(text)) wrongKind(at, 'two words joined by a hyphen, as "pro-ceedings"', v);
    return text;
  };
  const keep = optional(h, "keep", path, (v, at) => listOf(v, at, pair)).keep ?? [];
  const drop = optional(h, "drop", path, (v, at) => listOf(v, at, pair)).drop ?? [];
  const seen = new Set<string>();
  for (const [field, pairs] of [["keep", keep], ["drop", drop]] as const) {
    for (const p of pairs) {
      const key = p.toLowerCase();
      if (seen.has(key)) throw new Refusal(`"${fieldPath(path, field)}" declares "${p}" a second time; declare each pair once, under "keep" or "drop".`);
      seen.add(key);
    }
  }
  return { keep, drop };
}

const BROKEN_PAIR = /^[\p{L}\p{M}]+(?:-[\p{L}\p{M}]+)+$/u;

function footnoteMarkerOf(value: unknown, path: string): FootnoteMarker {
  const f = objectOf(value, path, ["page", "printed", "marker"]);
  return {
    page: wholeField(f, "page", path),
    printed: printedField(f, path),
    marker: textField(f, "marker", path),
  };
}

function notAHeadingOf(value: unknown, path: string): NotAHeading {
  const n = objectOf(value, path, ["page", "printed"]);
  return { page: wholeField(n, "page", path), printed: printedField(n, path) };
}

/** The words a declaration finds on its page. Empty words would be found everywhere, and the search for them would never end. */
function printedField(record: Record<string, unknown>, path: string): string {
  const printed = textField(record, "printed", path);
  if (printed === "") throw new Refusal(`"${fieldPath(path, "printed")}" is empty; give the words as printed.`);
  return printed;
}

function emptyUnitOf(value: unknown, path: string): EmptyUnit {
  const e = objectOf(value, path, ["level", "number"]);
  return { level: textField(e, "level", path), number: textField(e, "number", path) };
}

function crossReferencesOf(value: unknown, path: string, pieces: Pieces): CrossReferenceRules {
  const c = objectOf(value, path, ["range", "patterns", "notCrossReferences"]);
  return {
    range: patternField(c, "range", path, pieces),
    patterns: listField(c, "patterns", path, (v, at) => crossReferencePatternOf(v, at, pieces)),
    notCrossReferences: listField(c, "notCrossReferences", path, textOf),
  };
}

const READS = ["provisions", "incisos here", "inciso before", "body of law", "points back", "second cite"] as const;

function crossReferencePatternOf(value: unknown, path: string, pieces: Pieces): CrossReferencePattern {
  const reads = choiceOf(objectOf(value, path, null).reads, fieldPath(path, "reads"), READS);
  const base = ["name", "reads", "pattern", "examples"];
  const fields = reads === "incisos here" ? [...base, "within"] : reads === "inciso before" ? [...base, "level"] : base;
  const c = objectOf(value, path, fields);
  const common = {
    name: textField(c, "name", path),
    pattern: patternField(c, "pattern", path, pieces),
    examples: listField(c, "examples", path, exampleOf),
  };
  switch (reads) {
    case "incisos here":
      return {
        name: common.name,
        reads,
        ...optional(c, "within", path, (v, at) => choiceOf(v, at, ["provision", "inciso"] as const)),
        pattern: common.pattern,
        examples: common.examples,
      };
    case "inciso before":
      return { name: common.name, reads, level: wholeField(c, "level", path), pattern: common.pattern, examples: common.examples };
    default:
      return { name: common.name, reads, pattern: common.pattern, examples: common.examples };
  }
}

function exampleOf(value: unknown, path: string): CrossReferenceExample {
  const e = objectOf(value, path, ["phrase", "names", "body"]);
  return {
    phrase: textField(e, "phrase", path),
    names: listField(e, "names", path, textOf),
    ...optional(e, "body", path, textOf),
  };
}

// ---------------------------------------------------------------------------
// The agent's reading.

function readingOf(value: unknown): AgentsReading {
  if (!isRecord(value)) wrongKind("the reading", "an object", value);
  // As for an amendment record: the lawyer reads these words on a page and in the check report.
  const unshowable = unshowableIn(value);
  if (unshowable !== undefined) throw new Refusal(`it holds ${UNSHOWABLE_SAYS} (${unshowable}).`);
  const r = objectOf(value, "", ["writtenBy", "writtenOn", "definedTerms", "governedTerms", "notDefinitions", "concepts", "impliedMeanings"]);
  const writtenOn = required(r, "writtenOn", "");
  if (!isCalendarDate(writtenOn)) throw new Refusal(`"writtenOn" must be a day written as 2026-12-02.`);
  return {
    writtenBy: lineOf(required(r, "writtenBy", ""), "writtenBy"),
    writtenOn,
    definedTerms: listField(r, "definedTerms", "", definedTermOf),
    // A reading written before governed terms (issue #161) has none.
    governedTerms: r.governedTerms === undefined ? [] : listField(r, "governedTerms", "", governedTermOf),
    notDefinitions: listField(r, "notDefinitions", "", notADefinitionOf),
    // A reading written before concepts and implied meanings (issue #163) has neither.
    concepts: r.concepts === undefined ? [] : listField(r, "concepts", "", conceptOf),
    impliedMeanings: r.impliedMeanings === undefined ? [] : listField(r, "impliedMeanings", "", impliedMeaningOf),
  };
}

function conceptOf(value: unknown, path: string): ConceptRule {
  const c = objectOf(value, path, ["name", "description", "provisions"]);
  const provisions = listField(c, "provisions", path, (p, at) => quotedOf(objectOf(p, at, ["provision", "quote"]), at));
  if (provisions.length === 0) throw new Refusal(`"${fieldPath(path, "provisions")}" must name at least one provision.`);
  return { name: lineOf(required(c, "name", path), fieldPath(path, "name")), description: lineOf(required(c, "description", path), fieldPath(path, "description")), provisions };
}

function impliedMeaningOf(value: unknown, path: string): ImpliedMeaningRule {
  const m = objectOf(value, path, ["words", "meaning", "provision", "quote", "appliesIn"]);
  return {
    words: lineOf(required(m, "words", path), fieldPath(path, "words")),
    meaning: lineOf(required(m, "meaning", path), fieldPath(path, "meaning")),
    ...quotedOf(m, path),
    appliesIn: choiceField(m, "appliesIn", path, ["body of law", "its provision"] as const),
  };
}

/** Words quoted from a provision: the text's own, so up to the length of an explained sentence. */
function quotedOf(q: Record<string, unknown>, path: string): QuotedRule {
  return { provision: lineOf(required(q, "provision", path), fieldPath(path, "provision")), quote: lineOf(required(q, "quote", path), fieldPath(path, "quote"), LONGEST_SENTENCE) };
}

function definedTermOf(value: unknown, path: string): DefinedTermRule {
  const t = objectOf(value, path, ["term", "forms", "definedIn", "appliesIn"]);
  const rule = {
    term: lineOf(required(t, "term", path), fieldPath(path, "term")),
    forms: listField(t, "forms", path, lineOf),
    definedIn: lineOf(required(t, "definedIn", path), fieldPath(path, "definedIn")),
    appliesIn: choiceField(t, "appliesIn", path, ["body of law", "defining provision", "defining inciso"] as const),
  };
  if (rule.appliesIn === "defining inciso" && !rule.definedIn.includes("(")) {
    throw new Refusal(`"${fieldPath(path, "definedIn")}" names no inciso, as "34.2(b)" does, though the term applies in its defining inciso.`);
  }
  return rule;
}

function governedTermOf(value: unknown, path: string): GovernedTermRule {
  const t = objectOf(value, path, ["term", "forms", "governedBy"]);
  const governedBy = listField(t, "governedBy", path, lineOf);
  if (governedBy.length === 0) throw new Refusal(`"${fieldPath(path, "governedBy")}" must name at least one provision or rule group.`);
  return { term: lineOf(required(t, "term", path), fieldPath(path, "term")), forms: listField(t, "forms", path, lineOf), governedBy };
}

function notADefinitionOf(value: unknown, path: string): NotADefinition {
  const n = objectOf(value, path, ["provision", "words", "reason"]);
  return {
    provision: lineOf(required(n, "provision", path), fieldPath(path, "provision")),
    words: lineOf(required(n, "words", path), fieldPath(path, "words"), LONGEST_SENTENCE),
    reason: lineOf(required(n, "reason", path), fieldPath(path, "reason")),
  };
}

/** A short line of a reading: every text in it is one, so nothing it holds can swell a report or a build. */
function lineOf(value: unknown, path: string, longest = LONGEST_LINE): string {
  const line = textOf(value, path);
  if (line.trim() === "" || line.length > longest) throw new Refusal(`"${path}" must be one line of up to ${longest} characters.`);
  return line;
}

// ---------------------------------------------------------------------------
// Patterns and their pieces.

/** The named pieces of a definition's patterns, each as written. */
type Pieces = ReadonlyMap<string, string>;

const PIECE_NAME = /^[A-Za-z][A-Za-z0-9_]*$/u;

function piecesOf(value: unknown, path: string): Pieces {
  const pieces = new Map<string, string>();
  if (value === undefined) return pieces;
  if (!isRecord(value)) wrongKind(path, "an object that names each piece", value);
  for (const [name, piece] of Object.entries(value)) {
    const at = fieldPath(path, name);
    if (name === "note") {
      noteOf(piece, at);
      continue;
    }
    if (!PIECE_NAME.test(name)) throw new Refusal(`"${at}" is not a piece's name: a name is a letter, then letters, digits or "_".`);
    if (typeof piece === "string") {
      pieces.set(name, piece);
      continue;
    }
    if (!isRecord(piece)) wrongKind(at, "a pattern, or an object with a \"pattern\"", piece);
    const p = objectOf(piece, at, ["pattern"]);
    pieces.set(name, textField(p, "pattern", at));
  }
  return pieces;
}

/** A pattern written as a string, with its pieces put in, compiled with the build's flags. */
function patternOf(value: unknown, path: string, pieces: Pieces): RegExp {
  const written = textOf(value, path);
  if (/^\/.*\/[a-z]*$/su.test(written)) {
    throw new Refusal(`"${path}" is written between slashes, as a program writes a pattern with its flags; give the pattern alone. The build sets the flags.`);
  }
  const source = withPieces(written, path, pieces, []);
  const modifiers = flagsInside(source);
  if (modifiers !== undefined) {
    throw new Refusal(`"${path}" sets flags inside the pattern, with "${modifiers}"; a definition gives no flags. The build sets them.`);
  }
  try {
    return new RegExp(source, PATTERN_FLAGS);
  } catch (error) {
    throw new Refusal(`"${path}" is a pattern that does not compile: ${messageOf(error)}`);
  }
}

/** The pattern with each {{NAME}} replaced by the piece of that name, itself with its pieces put in. */
function withPieces(pattern: string, path: string, pieces: Pieces, using: string[]): string {
  let out = "";
  for (let i = 0; i < pattern.length; i++) {
    if (pattern[i] === "\\") {
      out += pattern.slice(i, i + 2);
      i++;
      continue;
    }
    const name = pattern.startsWith("{{", i) ? /^\{\{([^{}]*)\}\}/u.exec(pattern.slice(i))?.[1] : undefined;
    if (name === undefined) {
      out += pattern[i];
      continue;
    }
    const piece = pieces.get(name);
    if (piece === undefined) throw new Refusal(`"${path}" uses the pattern piece "{{${name}}}", which patternPieces does not name.`);
    if (using.includes(name)) throw new Refusal(`"${path}" uses the pattern piece "{{${name}}}", which uses itself through ${[...using, name].join(", ")}.`);
    out += withPieces(piece, path, pieces, [...using, name]);
    i += name.length + 3;
  }
  return out;
}

/** The opening of a group that sets flags inside a pattern, as "(?i:", if the pattern has one. */
function flagsInside(source: string): string | undefined {
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === "\\") {
      i++;
    } else if (inClass) {
      if (c === "]") inClass = false;
    } else if (c === "[") {
      inClass = true;
    } else if (c === "(" && source[i + 1] === "?" && /[A-Za-z-]/u.test(source[i + 2] ?? "")) {
      return /^\(\?[A-Za-z-]*:?/u.exec(source.slice(i))?.[0];
    }
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Kinds of value.

function objectOf(value: unknown, path: string, fields: readonly string[] | null): Record<string, unknown> {
  if (!isRecord(value)) wrongKind(path === "" ? "the definition" : path, "an object", value);
  if (fields !== null) {
    for (const field of Object.keys(value)) {
      if (field === "note") noteOf(value.note, fieldPath(path, "note"));
      else if (!fields.includes(field)) throw new Refusal(`"${fieldPath(path, field)}" is a field the schema does not know.`);
    }
  }
  return value;
}

/** A note is for the people who read the file: text, or a list of lines of text. The build reads nothing from it. */
function noteOf(value: unknown, path: string): void {
  if (typeof value === "string") return;
  if (Array.isArray(value) && value.every((line) => typeof line === "string")) return;
  wrongKind(path, "text or a list of lines of text", value);
}

function required(record: Record<string, unknown>, field: string, path: string): unknown {
  if (record[field] === undefined) throw new Refusal(`"${fieldPath(path, field)}" is missing.`);
  return record[field];
}

function optional<K extends string, T>(record: Record<string, unknown>, field: K, path: string, read: (value: unknown, path: string) => T): { [key in K]?: T } {
  if (record[field] === undefined) return {};
  return { [field]: read(record[field], fieldPath(path, field)) } as { [key in K]?: T };
}

function textField(record: Record<string, unknown>, field: string, path: string): string {
  return textOf(required(record, field, path), fieldPath(path, field));
}

/** The build divides by the indent step, so a step of 0 is refused. */
function indentStepOf(record: Record<string, unknown>, path: string): number {
  const step = wholeField(record, "indentStep", path);
  if (step === 0) wrongKind(fieldPath(path, "indentStep"), "a whole number above 0", step);
  return step;
}

function wholeField(record: Record<string, unknown>, field: string, path: string): number {
  return wholeNumberOf(required(record, field, path), fieldPath(path, field));
}

function patternField(record: Record<string, unknown>, field: string, path: string, pieces: Pieces): RegExp {
  return patternOf(required(record, field, path), fieldPath(path, field), pieces);
}

function listField<T>(record: Record<string, unknown>, field: string, path: string, item: (value: unknown, path: string) => T): T[] {
  return listOf(required(record, field, path), fieldPath(path, field), item);
}

function choiceField<T extends string>(record: Record<string, unknown>, field: string, path: string, choices: readonly T[]): T {
  return choiceOf(required(record, field, path), fieldPath(path, field), choices);
}

function textOf(value: unknown, path: string): string {
  if (typeof value !== "string") wrongKind(path, "text", value);
  return value;
}

function booleanOf(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") wrongKind(path, "true or false", value);
  return value;
}

function wholeNumberOf(value: unknown, path: string): number {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0) wrongKind(path, "a whole number", value);
  return value;
}

function choiceOf<T extends string>(value: unknown, path: string, choices: readonly T[]): T {
  const choice = choices.find((c) => c === value);
  if (choice === undefined) wrongKind(path, `one of ${choices.map((c) => `"${c}"`).join(", ")}`, value);
  return choice;
}

function listOf<T>(value: unknown, path: string, item: (value: unknown, path: string) => T): T[] {
  if (!Array.isArray(value)) wrongKind(path, "a list", value);
  return value.map((v, i) => item(v, `${path}[${i}]`));
}

function wrongKind(path: string, kind: string, value: unknown): never {
  if (value === undefined) throw new Refusal(`"${path}" is missing.`);
  throw new Refusal(`"${path}" must be ${kind}, but it is ${kindOf(value)}.`);
}

function kindOf(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "a list";
  if (typeof value === "string") return `the text ${JSON.stringify(value.length > 40 ? `${value.slice(0, 40)}…` : value)}`;
  if (typeof value === "number") return `the number ${value}`;
  if (typeof value === "boolean") return String(value);
  return "an object";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fieldPath(path: string, field: string): string {
  return path === "" ? field : `${path}.${field}`;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// ---------------------------------------------------------------------------
// A field given twice. JSON.parse keeps the last and says nothing, so a reader
// of the file could see one value and the build use another.

/** The path of the first field an object of the JSON gives twice, if any. The JSON has already parsed. */
function fieldGivenTwice(json: string): string | undefined {
  type Frame = { kind: "object"; path: string; keys: Set<string>; key?: string } | { kind: "array"; path: string; index: number };
  const stack: Frame[] = [];
  const pathOfValue = (): string => {
    const top = stack.at(-1);
    if (top === undefined) return "";
    return top.kind === "object" ? fieldPath(top.path, top.key ?? "") : `${top.path}[${top.index}]`;
  };
  let i = 0;
  while (i < json.length) {
    const c = json[i];
    if (c === "{" || c === "[") {
      const path = pathOfValue();
      stack.push(c === "{" ? { kind: "object", path, keys: new Set() } : { kind: "array", path, index: 0 });
      i++;
    } else if (c === "}" || c === "]") {
      stack.pop();
      i++;
    } else if (c === ",") {
      const top = stack.at(-1);
      if (top?.kind === "array") top.index++;
      else if (top?.kind === "object") top.key = undefined;
      i++;
    } else if (c === '"') {
      let end = i + 1;
      while (json[end] !== '"') end += json[end] === "\\" ? 2 : 1;
      const top = stack.at(-1);
      if (top?.kind === "object" && top.key === undefined) {
        const key = JSON.parse(json.slice(i, end + 1)) as string;
        if (top.keys.has(key)) return fieldPath(top.path, key);
        top.keys.add(key);
        top.key = key;
      }
      i = end + 1;
    } else {
      i++;
    }
  }
  return undefined;
}
