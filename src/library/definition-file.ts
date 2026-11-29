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
// While the Rules still have only a TypeScript definition, a folder with no
// definition.json is read from its definition.ts (issue #86 removes that).

import { access, readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type {
  BaseTextSource,
  BodyOfLawDefinition,
  CompilersNoteMarks,
  CrossReferenceExample,
  CrossReferencePattern,
  CrossReferenceRules,
  DefinedTermRule,
  HeadingForm,
  IncisoForm,
  IncisoSequence,
  ParagraphRule,
  SecondCiteForm,
  SetAsideRule,
  SpacingFix,
  StructureLevel,
} from "./definition.ts";

/** The file that holds a body of law's definition, in its folder. */
export const DEFINITION_FILE = "definition.json";
/** The file a body of law's definition was a program in, before definitions were data. */
const OLD_DEFINITION_FILE = "definition.ts";
/** The flags every pattern of a definition is compiled with. */
export const PATTERN_FLAGS = "u";

export type DefinitionRead = { kind: "read"; definition: BodyOfLawDefinition } | { kind: "refused"; problem: string };

/** Reads the definition in a body of law's folder, or says why it is refused. */
export async function readDefinition(bodyDir: string): Promise<DefinitionRead> {
  let bytes: Buffer;
  try {
    bytes = await readFile(join(bodyDir, DEFINITION_FILE));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      return { kind: "refused", problem: `${DEFINITION_FILE} could not be read: ${messageOf(error)}` };
    }
    return readOldDefinition(bodyDir);
  }
  try {
    return { kind: "read", definition: parseDefinition(bytes) };
  } catch (error) {
    if (error instanceof Refusal) return { kind: "refused", problem: `${DEFINITION_FILE} is refused: ${error.message}` };
    throw error;
  }
}

/** A definition still written as TypeScript, as the Rules' is until issue #86. */
async function readOldDefinition(bodyDir: string): Promise<DefinitionRead> {
  const path = join(bodyDir, OLD_DEFINITION_FILE);
  try {
    await access(path);
  } catch {
    return { kind: "refused", problem: `There is no ${DEFINITION_FILE} in its folder.` };
  }
  try {
    const module = await import(pathToFileURL(path).href);
    return { kind: "read", definition: module.default as BodyOfLawDefinition };
  } catch (error) {
    return { kind: "refused", problem: `${OLD_DEFINITION_FILE} could not be loaded: ${messageOf(error)}` };
  }
}

/** A definition from the bytes of its file, checked against the schema. */
export function parseDefinition(bytes: Uint8Array): BodyOfLawDefinition {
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
  return definitionOf(value);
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
    "crossReferences",
    "definedTerms",
    "measureTitles",
  ];
  const d = objectOf(value, "", fields);
  const pieces = piecesOf(d.patternPieces, "patternPieces");
  return {
    shortName: textOf(required(d, "shortName", ""), "shortName"),
    title: textOf(required(d, "title", ""), "title"),
    citedAs: listOf(required(d, "citedAs", ""), "citedAs", textOf),
    baseText: baseTextOf(required(d, "baseText", ""), "baseText"),
    provision: headingFormOf(required(d, "provision", ""), "provision", pieces),
    structure: listOf(required(d, "structure", ""), "structure", (v, path) => structureLevelOf(v, path, pieces)),
    ruleGroups: ruleGroupsOf(required(d, "ruleGroups", ""), "ruleGroups", pieces),
    paragraphs: paragraphsOf(required(d, "paragraphs", ""), "paragraphs"),
    sentenceEnd: patternOf(required(d, "sentenceEnd", ""), "sentenceEnd", pieces),
    ...optional(d, "secondCite", "", (v, path) => secondCiteOf(v, path, pieces)),
    ...optional(d, "abbreviations", "", (v, path) => listOf(v, path, textOf)),
    incisos: incisosOf(required(d, "incisos", ""), "incisos"),
    exclusions: setAsideRulesOf(required(d, "exclusions", ""), "exclusions", pieces),
    compilersNotes: setAsideRulesOf(required(d, "compilersNotes", ""), "compilersNotes", pieces),
    ...optional(d, "markedCompilersNotes", "", (v, path) => listOf(v, path, marksOf)),
    frontMatter: setAsideRulesOf(required(d, "frontMatter", ""), "frontMatter", pieces),
    spacingFixes: listOf(required(d, "spacingFixes", ""), "spacingFixes", spacingFixOf),
    crossReferences: crossReferencesOf(required(d, "crossReferences", ""), "crossReferences", pieces),
    definedTerms: listOf(required(d, "definedTerms", ""), "definedTerms", definedTermOf),
    ...optional(d, "measureTitles", "", (v, path) => listOf(v, path, textOf)),
  };
}

function baseTextOf(value: unknown, path: string): BodyOfLawDefinition["baseText"] {
  const b = objectOf(value, path, ["language", "file", "source", "compilation", "publisher", "upToDate", "official"]);
  return {
    language: choiceOf(required(b, "language", path), join_(path, "language"), ["es"] as const),
    file: textOf(required(b, "file", path), join_(path, "file")),
    source: textOf(required(b, "source", path), join_(path, "source")),
    compilation: textOf(required(b, "compilation", path), join_(path, "compilation")),
    publisher: textOf(required(b, "publisher", path), join_(path, "publisher")),
    upToDate: textOf(required(b, "upToDate", path), join_(path, "upToDate")),
    official: officialOf(required(b, "official", path), join_(path, "official")),
  };
}

function officialOf(value: unknown, path: string): BaseTextSource["official"] {
  const says = choiceOf(objectOf(value, path, ["says", "words"]).says, join_(path, "says"), ["official", "not official", "nothing"] as const);
  if (says === "nothing") {
    objectOf(value, path, ["says"]);
    return { says };
  }
  const o = objectOf(value, path, ["says", "words"]);
  return { says, words: textOf(required(o, "words", path), join_(path, "words")) };
}

function headingFormOf(value: unknown, path: string, pieces: Pieces): HeadingForm {
  const h = objectOf(value, path, ["word", "number", "separator"]);
  return {
    word: textOf(required(h, "word", path), join_(path, "word")),
    number: patternOf(required(h, "number", path), join_(path, "number"), pieces),
    separator: textOf(required(h, "separator", path), join_(path, "separator")),
  };
}

function structureLevelOf(value: unknown, path: string, pieces: Pieces): StructureLevel {
  const s = objectOf(value, path, ["name", "word", "number", "separator"]);
  return {
    name: textOf(required(s, "name", path), join_(path, "name")),
    word: textOf(required(s, "word", path), join_(path, "word")),
    number: patternOf(required(s, "number", path), join_(path, "number"), pieces),
    separator: textOf(required(s, "separator", path), join_(path, "separator")),
  };
}

function ruleGroupsOf(value: unknown, path: string, pieces: Pieces): BodyOfLawDefinition["ruleGroups"] {
  if (value === false) return false;
  if (!isRecord(value)) wrongKind(path, "false or an object", value);
  const r = objectOf(value, path, ["member"]);
  return { member: patternOf(required(r, "member", path), join_(path, "member"), pieces) };
}

function paragraphsOf(value: unknown, path: string): ParagraphRule {
  const startsAt = choiceOf(objectOf(value, path, null).startsAt, join_(path, "startsAt"), ["blank line", "indent"] as const);
  if (startsAt === "blank line") {
    objectOf(value, path, ["startsAt"]);
    return { startsAt };
  }
  const p = objectOf(value, path, ["startsAt", "headingNameIndent", "paragraphIndent", "indentStep", "indentTolerance", "hangingIncisos"]);
  const whole = (field: string) => wholeNumberOf(required(p, field, path), join_(path, field));
  return {
    startsAt,
    headingNameIndent: whole("headingNameIndent"),
    paragraphIndent: whole("paragraphIndent"),
    indentStep: whole("indentStep"),
    indentTolerance: whole("indentTolerance"),
    ...optional(p, "hangingIncisos", path, (v, at) => {
      const h = objectOf(v, at, ["hang"]);
      return { hang: wholeNumberOf(required(h, "hang", at), join_(at, "hang")) };
    }),
  };
}

function secondCiteOf(value: unknown, path: string, pieces: Pieces): SecondCiteForm {
  const s = objectOf(value, path, ["name", "pattern", "styles"]);
  const pattern = join_(path, "pattern");
  return {
    name: textOf(required(s, "name", path), join_(path, "name")),
    // The build compiles a second cite's pattern into patterns of its own.
    pattern: patternOf(required(s, "pattern", path), pattern, pieces).source,
    styles: listOf(required(s, "styles", path), join_(path, "styles"), textOf),
  };
}

function incisosOf(value: unknown, path: string): false | IncisoForm {
  if (value === false) return false;
  if (!isRecord(value)) wrongKind(path, "false or an object", value);
  const i = objectOf(value, path, ["open", "close", "sequences"]);
  return {
    open: textOf(required(i, "open", path), join_(path, "open")),
    close: textOf(required(i, "close", path), join_(path, "close")),
    sequences: listOf(required(i, "sequences", path), join_(path, "sequences"), sequenceOf),
  };
}

function sequenceOf(value: unknown, path: string): IncisoSequence {
  if (typeof value === "string") return choiceOf(value, path, ["a", "1", "i"] as const);
  if (!isRecord(value)) wrongKind(path, `"a", "1", "i" or an object with "labels"`, value);
  const s = objectOf(value, path, ["labels"]);
  return { labels: listOf(required(s, "labels", path), join_(path, "labels"), textOf) };
}

function setAsideRulesOf(value: unknown, path: string, pieces: Pieces): SetAsideRule[] {
  return listOf(value, path, (v, at) => {
    const r = objectOf(v, at, ["name", "pages", "line", "from"]);
    if (r.line !== undefined && r.from !== undefined) {
      throw new Refusal(`"${at}" gives both "line" and "from"; a rule gives at most one.`);
    }
    return {
      name: textOf(required(r, "name", at), join_(at, "name")),
      ...optional(r, "pages", at, (p, pagesAt) => {
        const pages = objectOf(p, pagesAt, ["first", "last"]);
        return {
          first: wholeNumberOf(required(pages, "first", pagesAt), join_(pagesAt, "first")),
          last: wholeNumberOf(required(pages, "last", pagesAt), join_(pagesAt, "last")),
        };
      }),
      ...optional(r, "line", at, (p, lineAt) => patternOf(p, lineAt, pieces)),
      ...optional(r, "from", at, (p, fromAt) => patternOf(p, fromAt, pieces)),
    };
  });
}

function marksOf(value: unknown, path: string): CompilersNoteMarks {
  const m = objectOf(value, path, ["name", "opens", "closes"]);
  return {
    name: textOf(required(m, "name", path), join_(path, "name")),
    opens: textOf(required(m, "opens", path), join_(path, "opens")),
    closes: textOf(required(m, "closes", path), join_(path, "closes")),
  };
}

function spacingFixOf(value: unknown, path: string): SpacingFix {
  const f = objectOf(value, path, ["page", "printed", "reads"]);
  return {
    page: wholeNumberOf(required(f, "page", path), join_(path, "page")),
    printed: textOf(required(f, "printed", path), join_(path, "printed")),
    reads: textOf(required(f, "reads", path), join_(path, "reads")),
  };
}

function crossReferencesOf(value: unknown, path: string, pieces: Pieces): CrossReferenceRules {
  const c = objectOf(value, path, ["range", "patterns", "notCrossReferences"]);
  return {
    range: patternOf(required(c, "range", path), join_(path, "range"), pieces),
    patterns: listOf(required(c, "patterns", path), join_(path, "patterns"), (v, at) => crossReferencePatternOf(v, at, pieces)),
    notCrossReferences: listOf(required(c, "notCrossReferences", path), join_(path, "notCrossReferences"), textOf),
  };
}

const READS = ["provisions", "incisos here", "inciso before", "body of law", "points back", "second cite"] as const;

function crossReferencePatternOf(value: unknown, path: string, pieces: Pieces): CrossReferencePattern {
  const reads = choiceOf(objectOf(value, path, null).reads, join_(path, "reads"), READS);
  const base = ["name", "reads", "pattern", "examples"];
  const fields = reads === "incisos here" ? [...base, "within"] : reads === "inciso before" ? [...base, "level"] : base;
  const c = objectOf(value, path, fields);
  const common = {
    name: textOf(required(c, "name", path), join_(path, "name")),
    pattern: patternOf(required(c, "pattern", path), join_(path, "pattern"), pieces),
    examples: listOf(required(c, "examples", path), join_(path, "examples"), exampleOf),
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
      return { name: common.name, reads, level: wholeNumberOf(required(c, "level", path), join_(path, "level")), pattern: common.pattern, examples: common.examples };
    default:
      return { name: common.name, reads, pattern: common.pattern, examples: common.examples };
  }
}

function exampleOf(value: unknown, path: string): CrossReferenceExample {
  const e = objectOf(value, path, ["phrase", "names", "body"]);
  return {
    phrase: textOf(required(e, "phrase", path), join_(path, "phrase")),
    names: listOf(required(e, "names", path), join_(path, "names"), textOf),
    ...optional(e, "body", path, textOf),
  };
}

function definedTermOf(value: unknown, path: string): DefinedTermRule {
  const t = objectOf(value, path, ["term", "forms", "definedIn", "appliesIn"]);
  return {
    term: textOf(required(t, "term", path), join_(path, "term")),
    forms: listOf(required(t, "forms", path), join_(path, "forms"), textOf),
    definedIn: textOf(required(t, "definedIn", path), join_(path, "definedIn")),
    appliesIn: choiceOf(required(t, "appliesIn", path), join_(path, "appliesIn"), ["body of law", "defining provision"] as const),
  };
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
    const at = join_(path, name);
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
    pieces.set(name, textOf(required(p, "pattern", at), join_(at, "pattern")));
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
      if (field === "note") noteOf(value.note, join_(path, "note"));
      else if (!fields.includes(field)) throw new Refusal(`"${join_(path, field)}" is a field the schema does not know.`);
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
  if (record[field] === undefined) throw new Refusal(`"${join_(path, field)}" is missing.`);
  return record[field];
}

function optional<K extends string, T>(record: Record<string, unknown>, field: K, path: string, read: (value: unknown, path: string) => T): { [key in K]?: T } {
  if (record[field] === undefined) return {};
  return { [field]: read(record[field], join_(path, field)) } as { [key in K]?: T };
}

function textOf(value: unknown, path: string): string {
  if (typeof value !== "string") wrongKind(path, "text", value);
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

function join_(path: string, field: string): string {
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
    return top.kind === "object" ? join_(top.path, top.key ?? "") : `${top.path}[${top.index}]`;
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
        if (top.keys.has(key)) return join_(top.path, key);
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
