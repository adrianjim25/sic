// Cross-references: places where a provision's text names another provision
// (issue #14). They are found by the fixed patterns each body of law's
// definition gives, never by a model (ADR 0002), and resolved against the
// Library itself. This module knows no body of law's wording: every word it
// matches comes from a definition.
//
// A reference may name another body of law the Library holds (issue #60).
// Its numbers and inciso labels are then read as that body numbers them, with
// its own definition; only the words around them, such as a range's "a",
// are the referring body's. A name of a body whose text is set aside leads
// nowhere and says so; one of a body not held is an outside reference.
//
// What the build stores for each one is the naming words exactly as printed,
// where they sit, and what they name. It never labels a reference as an
// exception, a condition or anything else; the lawyer reads the words and
// judges.

import type { Address } from "./address.ts";
import { formatAddress } from "./address.ts";
import type { BuiltBodyOfLaw, NumberedText } from "./build.ts";
import { BuildError } from "./build.ts";
import type { BodyOfLawDefinition, CrossReferenceExample, CrossReferencePattern, IncisoForm } from "./definition.ts";
import { tooSlowProblem, withinTimeLimit } from "./time-limit.ts";
import type { CiteNumbers } from "./second-cite.ts";
import { citeNumbersIn, findByCite, isCiteIn, numberRunsInto, numberRunsOn, spacedCites } from "./second-cite.ts";

/** Where words sit in a provision: the paragraph, counted from 0 in its text, and the words' offsets in that paragraph. */
export interface Place {
  paragraph: number;
  start: number;
  end: number;
}

/** One place where a provision's text names something. */
export type CrossReference = {
  /** The naming words, exactly as the text prints them. */
  words: string;
  /** Where they sit. */
  at: Place;
  /** The name of the definition's pattern that found them. */
  pattern: string;
} & (
  | {
      /** The words name provisions, rule groups or incisos the Library holds, or would hold if they existed. */
      kind: "refers";
      /** Each one named, in the order of the text; each provision covered by a range is one. */
      targets: Target[];
      /**
       * Set on a range a renumbering left behind (issue #15): each provision
       * the range covered when its words were written, which a law has since
       * moved outside it. The range as read today does not name it.
       */
      leftOut?: LeftOut[];
    }
  | {
      /** The words name a body of law the Library does not hold. They lead nowhere inside the Library. */
      kind: "outside";
      /** The body of law's name, as printed. */
      body: string;
    }
  | {
      /** The words name another body of law the Library holds, as a whole. */
      kind: "body of law";
      bodyOfLaw: string;
    }
  | {
      /**
       * The words name a body of law the Library holds whose text is set aside
       * (issue #60), as a whole or by number. What they name cannot be looked
       * up, so they lead nowhere, and are neither an outside reference nor a
       * missing target.
       */
      kind: "set aside";
      bodyOfLaw: string;
    }
  | {
      /** The words point back to an earlier reference, such as "the said provision". They are listed and never linked. */
      kind: "points back";
    }
  | {
      /**
       * The words name a provision by a second cite that no provision the
       * Library holds carries, in any written style declared (issue #61).
       * They lead nowhere, and the build reports them.
       */
      kind: "cite not held";
      /** The cite, as printed. */
      cite: string;
    }
);

/** One provision, rule group or inciso that a cross-reference names. */
export type Target = Resolved & {
  /** Its own words inside the naming words, such as "47" in "Reglas 43.1, 47 y 52.2". A range's provisions share the range's words. */
  words: string;
  at: Place;
  /**
   * Set when a renumbering left the reference behind (issue #15): a law moved
   * another provision off the number named, after the words were written. Each
   * names the law, and the provision that held the number, at its address
   * today. The lawyer decides which provision the words mean.
   */
  leftBehind?: LeftBehind[];
};

/** A provision a range covered when its words were written, which a law then renumbered out of it. */
export interface LeftOut {
  law: string;
  identity: string;
  /** Its address inside the range, before the law. */
  from: string;
  /** Its address today. */
  now: Address;
}

/** A provision that held a number before a law renumbered it away. */
export interface LeftBehind {
  law: string;
  identity: string;
  /** Its address today. */
  formerly: Address;
}

/** What a name resolves to. */
export type Resolved =
  | {
      /** A provision or rule group, with its inciso where the inciso is found. */
      address: Address;
      status: "found";
    }
  | {
      /** The provision itself: the inciso named is not in it. */
      address: Address;
      status: "inciso not found";
      /** What named the inciso: its label as written, or the words of a positional reference. */
      inciso: string;
    }
  | {
      /**
       * The rule group itself: the words name an inciso of the group, and which
       * of its members holds that inciso is not determined (issue #19). The
       * build lists it for the lawyer to read.
       */
      address: Address;
      status: "member not determined";
      /** The inciso's label as written. */
      inciso: string;
    }
  | {
      /** The address as written. No provision or rule group has it, and the build reports it. */
      address: Address;
      status: "missing";
    };

/** What the check report says about one body of law's cross-references. */
export interface CrossReferenceReport {
  /** Each pattern, with every example phrase the build ran through it. */
  patterns: { name: string; reads: CrossReferencePattern["reads"]; examples: string[] }[];
  /** Each phrase declared not to be a cross-reference, checked against every pattern. */
  notCrossReferences: string[];
  /** Each address named that the Library does not hold. */
  missingTargets: { from: string; words: string; address: string }[];
  /** Each inciso named that its provision does not have. */
  incisosNotFound: { from: string; words: string; provision: string; inciso: string }[];
  /** Each inciso named of a rule group, whose member is not determined. */
  membersNotDetermined: { from: string; words: string; ruleGroup: string; inciso: string }[];
  /** Each place words point back to an earlier reference. */
  pointsBack: { from: string; words: string }[];
  /** Each reference to a body of law the Library does not hold. */
  outside: { from: string; words: string; body: string }[];
  /** Each second cite named that no provision the Library holds carries; listed only where a pattern reads a second cite. */
  citesNotHeld?: { from: string; words: string }[];
}

/**
 * Runs every example phrase of a definition through its pattern, and every
 * phrase declared not to be a cross-reference through all of them. A
 * definition that fails is refused, and its body of law alone set aside.
 */
export function checkPatterns(definition: BodyOfLawDefinition): Pick<CrossReferenceReport, "patterns" | "notCrossReferences"> {
  const rules = definition.crossReferences;
  const fail = (problem: string): never => {
    throw new BuildError(`The definition of ${definition.shortName}: ${problem}`);
  };
  for (const pattern of rules.patterns) {
    if (pattern.examples.length === 0) fail(`the cross-reference pattern "${pattern.name}" has no example phrase.`);
    if (pattern.reads === "body of law" && pattern.examples.some((e) => e.body === undefined)) {
      fail(`the cross-reference pattern "${pattern.name}" names a body of law, so each of its examples must give the body's name.`);
    }
    if (pattern.reads === "second cite" && pattern.examples.some((e) => e.names.length !== 1)) {
      fail(`the cross-reference pattern "${pattern.name}" names a provision by its second cite, so each of its examples must give the one cite it names.`);
    }
    for (const example of pattern.examples) {
      const matches = matchesOf(pattern, example.phrase);
      const whole = matches.length === 1 && matches[0].start === 0 && matches[0].end === example.phrase.length;
      if (!whole) {
        fail(`the cross-reference pattern "${pattern.name}" does not match the whole of its example "${example.phrase}".`);
      }
      // A pattern that reads a second cite names the cite, as written (issue #61).
      if (pattern.reads === "second cite") {
        const cite = matches[0].groups.cite?.text;
        const body = readMatch(definition, matches[0]).body;
        if (cite !== example.names[0] || body !== example.body) {
          const said = JSON.stringify({ names: example.names, body: example.body });
          const read = JSON.stringify({ names: cite === undefined ? [] : [cite], body });
          fail(`the cross-reference pattern "${pattern.name}" reads its example "${example.phrase}" as ${read}, not as it says, ${said}.`);
        }
        continue;
      }
      // An example naming another body of law is read as that body numbers it, once every definition is known, if the Library holds it (checkExamplesOfOtherBodies).
      if (namesAnotherBody(definition, pattern, example.body)) {
        if (matches[0].groups.body?.text !== example.body) fail(misread(pattern, example, readMatch(definition, matches[0])));
        continue;
      }
      const reading = readMatch(definition, matches[0]);
      if (!readsAsSaid(reading, example)) fail(misread(pattern, example, reading));
    }
  }
  for (const pattern of rules.patterns) {
    if (pattern.reads === "second cite") checkCitePattern(definition, pattern, fail);
  }
  for (const phrase of rules.notCrossReferences) {
    for (const pattern of rules.patterns) {
      const found = matchesOf(pattern, phrase)[0];
      if (found) fail(`"${phrase}" is declared not to be a cross-reference, but the pattern "${pattern.name}" finds "${found.words}" in it.`);
    }
  }
  return {
    patterns: rules.patterns.map((p) => ({ name: p.name, reads: p.reads, examples: p.examples.map((e) => e.phrase) })),
    notCrossReferences: [...rules.notCrossReferences],
  };
}

/** Sentence punctuation that may follow a cite, and is no part of it. */
const AFTER_A_CITE = [".", ",", ";", ")"];
/** What runs into a cite's title, making it the end of another number: a digit, a letter, or "." or "-" joined to one. */
const RUNS_INTO_A_TITLE = ["1", "A", "a", "1.", "1-", "A.", "A-", "a.", "a-"];
/** What runs on from a cite's section, making it the start of another number: a letter, a digit, or "." or "-" joined to one. */
const RUNS_ON_FROM_A_SECTION = ["A", "a", "1", ".1", "-1", ".A", "-A", ".a", "-a"];

/**
 * Tests a pattern that reads a second cite against the written styles its
 * definition declares (issue #116), with the numbers of each example's cite.
 * A definition that declares no second cite declares no style to test
 * against: its patterns name other bodies' cites, which are tested against
 * those bodies' styles once every definition is known (checkCitesOfOtherBodies).
 */
function checkCitePattern(definition: BodyOfLawDefinition, pattern: CrossReferencePattern, fail: (problem: string) => never): void {
  const styles = definition.secondCite?.styles;
  if (styles === undefined) return;
  for (const example of pattern.examples) {
    // checkPatterns has found the one cite each example names, where it names it.
    const match = matchesOf(pattern, example.phrase)[0];
    if (match === undefined) continue;
    const cite = citeOf(match).text;
    const numbers = citeNumbersIn(styles, cite);
    if (numbers === undefined) {
      fail(`the cross-reference pattern "${pattern.name}" names a provision by its second cite, but its example's cite, ${shown(cite)}, is written in no style the definition declares.`);
    }
    checkCiteExample(pattern, example.phrase, match, styles, numbers, undefined, fail);
  }
}

/**
 * Tests a pattern that reads a second cite against written styles, with the
 * numbers of an example's cite, in the example's own words. The pattern must
 * read, as a whole cite, the cite in each style, with each spacing the cite
 * matcher forgives, and before a sentence's punctuation; what it takes must
 * be what the cite matcher reads as that cite; and it must take no cite out
 * of a number that runs on at either end. `of` names the body of law whose
 * styles they are, where it is not the pattern's own.
 */
function checkCiteExample(
  pattern: CrossReferencePattern,
  phrase: string,
  match: Match,
  styles: readonly string[],
  numbers: CiteNumbers,
  of: string | undefined,
  fail: (problem: string) => never,
): void {
  const named = `the cross-reference pattern "${pattern.name}"`;
  const cite = citeOf(match);
  const before = phrase.slice(0, cite.start);
  const after = phrase.slice(cite.start + cite.text.length);

  /**
   * The pattern reads the cite written between the example's words before it and `following` as a whole cite, with
   * its numbers; or, with nothing `said`, takes nothing else there if it takes anything.
   */
  const readsWhole = (written: string, following: string, said?: string): void => {
    const phrase = `${before}${written}${following}`;
    const taken = citesTaken(pattern, phrase, before.length, before.length + written.length);
    if (taken.length === 0 && said !== undefined) fail(`${named} does not read ${shown(written)} as a whole cite: ${said}`);
    for (const text of taken) {
      if (!isCiteIn(styles, text, numbers)) {
        fail(`${named} takes ${shown(text)} as a cite from ${shown(phrase)}, which the cite matcher does not read as title ${numbers.title}, section ${numbers.section}, the cite written there.`);
      }
    }
  };
  /** The pattern takes no cite that stops short of either end of a number, from words whose number runs on. */
  const takesNoCut = (runningOn: string): void => {
    const phrase = `${before}${runningOn}${after}`;
    for (const found of matchesOf(pattern, phrase)) {
      const taken = citeOf(found);
      const end = taken.start + taken.text.length;
      if (end <= before.length || taken.start >= before.length + runningOn.length) continue;
      if (numberRunsInto(phrase.slice(0, taken.start)) !== undefined || numberRunsOn(phrase.slice(end)) !== undefined) {
        fail(`${named} takes ${shown(taken.text)} as a cite from ${shown(phrase)}, where it stops short of a number: a pattern that reads a number checks both of its ends.`);
      }
    }
  };

  for (const style of styles) {
    const [asWritten, ...respaced] = spacedCites(style, numbers);
    const said = `it is its example's cite, ${shown(cite.text)}, in the written style "${style}"${of === undefined ? "" : ` of ${of}`}`;
    readsWhole(asWritten, after, `${said}.`);
    for (const written of respaced) readsWhole(written, after, `${said} with other spacing, which the cite matcher forgives.`);
    // A sentence's punctuation after a cite is no part of it. A cite that ends its example is read before each mark;
    // one the example has words after need not be, where the pattern needs those words, but nothing else is taken.
    for (const mark of AFTER_A_CITE) {
      if (after === "") readsWhole(asWritten, mark, `${said}, before a sentence's "${mark}".`);
      else for (const following of [`${mark}${after}`, mark]) readsWhole(asWritten, following);
    }
    for (const runsInto of RUNS_INTO_A_TITLE) takesNoCut(`${runsInto}${asWritten}`);
    for (const runsOn of RUNS_ON_FROM_A_SECTION) takesNoCut(`${asWritten}${runsOn}`);
  }
}

/** The cites a pattern takes from words that overlap the place from `start` to `end`. */
function citesTaken(pattern: CrossReferencePattern, phrase: string, start: number, end: number): string[] {
  return matchesOf(pattern, phrase).flatMap((match) => {
    const cite = citeOf(match);
    return cite.start < end && cite.start + cite.text.length > start ? [cite.text] : [];
  });
}

/** The words of a match that name a cite: its "cite" group, or the whole match where the pattern has none. */
function citeOf(match: Match): { text: string; start: number } {
  return match.groups.cite ?? { text: match.words, start: match.start };
}

/** Words in quotation marks, with any space other than a plain one written so that it shows. */
function shown(words: string): string {
  return JSON.stringify(words).replace(/[\u00a0\u2000-\u200b\u202f\u205f\u3000\ufeff]/gu, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

/** Whether an example's words name a body of law other than the one whose definition gives it, by number: those are read with the other body's numbering. */
function namesAnotherBody(definition: BodyOfLawDefinition, pattern: CrossReferencePattern, body: string | undefined): boolean {
  if (body === undefined || pattern.reads === "body of law" || pattern.reads === "second cite") return false;
  return ![definition.title, ...definition.citedAs].some((name) => nameKey(name) === nameKey(body));
}

function readsAsSaid(reading: Reading, example: CrossReferenceExample): boolean {
  const names = reading.pieces.map((piece) => writePiece(piece));
  return JSON.stringify(names) === JSON.stringify(example.names) && reading.body === example.body;
}

function misread(pattern: CrossReferencePattern, example: CrossReferenceExample, reading: Reading): string {
  const said = JSON.stringify({ names: example.names, body: example.body });
  const read = JSON.stringify({ names: reading.pieces.map((piece) => writePiece(piece)), body: reading.body });
  return `the cross-reference pattern "${pattern.name}" reads its example "${example.phrase}" as ${read}, not as it says, ${said}.`;
}

/** A fault between two definitions, and the bodies of law it sets aside. */
export interface DefinitionFault {
  shortNames: string[];
  problem: string;
}

/**
 * Checks what no one definition can show alone, and gives each fault with
 * the bodies of law it sets aside (issue #119). Each fault refuses only the
 * bodies it involves; every other body of law is still built, as with every
 * other definition fault ("One bad input fails alone").
 *
 * - Two served bodies of law cited by the same name: a reference could not
 *   tell which is meant, so both are set aside, as with second-cite clashes
 *   (issue #61).
 * - An example that names another body of law the Library holds, read with
 *   that body's numbering, that does not read as it says: one of the two
 *   definitions is wrong, and nothing can say which, so both are set aside.
 *
 * An example naming a body the Library does not hold is not read here: how
 * that body numbers is unknown, and reading its numbers as the referring body
 * numbers would hold it to the wrong numbering. What can be known of it is
 * checked by checkPatterns: the pattern matches the whole phrase and captures
 * the body's name as the example gives it. Words naming such a body are an
 * outside reference, whatever their numbers.
 *
 * Setting a body aside can only take a name away from what examples are read
 * against, never give one, so one pass finds every fault.
 */
export function definitionFaults(served: BodyOfLawDefinition[], setAside: BodyOfLawDefinition[], timeLimitMs: number): DefinitionFault[] {
  const faults: DefinitionFault[] = [];
  const firstCitedAs = new Map<string, string>();
  const clashing = new Set<string>();
  const pairs = new Set<string>();
  for (const definition of served) {
    for (const name of namesOf(definition)) {
      const other = firstCitedAs.get(nameKey(name));
      if (other === undefined) {
        firstCitedAs.set(nameKey(name), definition.shortName);
        continue;
      }
      if (other === definition.shortName || pairs.has(`${other}\u0000${definition.shortName}`)) continue;
      pairs.add(`${other}\u0000${definition.shortName}`);
      clashing.add(other).add(definition.shortName);
      faults.push({
        shortNames: [other, definition.shortName],
        problem: `The definitions of ${other} and ${definition.shortName} are both cited as "${name}"; a cross-reference could not tell them apart.`,
      });
    }
  }
  const stillServed = served.filter((d) => !clashing.has(d.shortName));
  const names = namesHeld(stillServed, [...setAside, ...served.filter((d) => clashing.has(d.shortName))]);
  for (const definition of [...served, ...setAside]) {
    for (const pattern of definition.crossReferences.patterns) {
      for (const example of pattern.examples) {
        if (!namesAnotherBody(definition, pattern, example.body)) continue;
        const match = matchesOf(pattern, example.phrase)[0];
        if (!match) continue;
        const numbering = names.definitionNamed(example.body ?? "");
        if (!numbering) continue;
        // The other body's patterns have never run on this phrase: a slow one sets aside both bodies, under a time limit.
        const read = withinTimeLimit(timeLimitMs, () => readMatch(numbering, match, definition.crossReferences.range));
        if (read.kind === "too slow") {
          faults.push({
            shortNames: [...new Set([definition.shortName, numbering.shortName])],
            problem: tooSlowProblem(timeLimitMs, `reading the example "${example.phrase}" of ${definition.shortName} with the numbering of ${numbering.shortName}`),
          });
          continue;
        }
        const reading = read.value;
        if (readsAsSaid(reading, example)) continue;
        faults.push({
          shortNames: [...new Set([definition.shortName, numbering.shortName])],
          problem: `The definition of ${definition.shortName}: ${misread(pattern, example, reading)} Read with the numbering of ${numbering.shortName}, one of the two definitions is wrong.`,
        });
      }
    }
  }
  return faults;
}

/** The title and every name a definition says its body of law is cited by. */
function namesOf(definition: BodyOfLawDefinition): string[] {
  return [definition.title, ...definition.citedAs];
}

/**
 * Who each name a held body of law is cited by names, matched without regard
 * to case or runs of spaces (issue #60). A served body's name is always its
 * own; no two served bodies share one (definitionFaults sets both aside). A
 * name only set-aside bodies share names none of them: which one is meant
 * cannot be told.
 */
function namesHeld(served: BodyOfLawDefinition[], setAside: BodyOfLawDefinition[]) {
  const held = new Map<string, string>();
  for (const definition of served) {
    for (const name of namesOf(definition)) {
      const other = held.get(nameKey(name));
      // definitionFaults has set aside every pair of served bodies that share a name.
      if (other !== undefined && other !== definition.shortName) throw new Error(`${other} and ${definition.shortName} are both served and both cited as "${name}".`);
      held.set(nameKey(name), definition.shortName);
    }
  }
  const setAsideNames = new Map<string, string | undefined>();
  for (const definition of setAside) {
    for (const name of namesOf(definition)) {
      if (held.has(nameKey(name))) continue;
      const other = setAsideNames.get(nameKey(name));
      setAsideNames.set(nameKey(name), setAsideNames.has(nameKey(name)) && other !== definition.shortName ? undefined : definition.shortName);
    }
  }
  const definitionOf = new Map([...served, ...setAside].map((d) => [d.shortName, d]));
  return {
    /** The served body of law a name is cited by, if any. */
    served: (name: string) => held.get(nameKey(name)),
    /** The set-aside body of law a name names, if one alone. */
    setAside: (name: string) => setAsideNames.get(nameKey(name)),
    /** The definition of the held body of law a name names, served or set aside. */
    definitionNamed: (name: string) => {
      const shortName = held.get(nameKey(name)) ?? setAsideNames.get(nameKey(name));
      return shortName === undefined ? undefined : definitionOf.get(shortName);
    },
  };
}

/**
 * Tests each pattern that reads a second cite, in a definition that declares
 * no second cite of its own, against the written styles of each of the given
 * definitions whose styles read its example's cite: one law's pattern may
 * name another law's cites (issue #122). A cite no given definition's styles
 * read is not tested: how that body writes its cites is unknown. Returns the
 * first problem, for the build to set this definition's body of law aside
 * with; undefined when there is none.
 */
export function checkCitesOfOtherBodies(definition: BodyOfLawDefinition, definitions: readonly BodyOfLawDefinition[]): string | undefined {
  if (definition.secondCite !== undefined) return undefined;
  const fail = (problem: string): never => {
    throw new BuildError(`The definition of ${definition.shortName}: ${problem}`);
  };
  try {
    for (const pattern of definition.crossReferences.patterns) {
      if (pattern.reads !== "second cite") continue;
      for (const example of pattern.examples) {
        const match = matchesOf(pattern, example.phrase)[0];
        if (match === undefined) continue;
        for (const other of definitions) {
          const styles = other.secondCite?.styles;
          const numbers = styles && citeNumbersIn(styles, citeOf(match).text);
          if (styles && numbers) checkCiteExample(pattern, example.phrase, match, styles, numbers, other.shortName, fail);
        }
      }
    }
  } catch (error) {
    if (error instanceof BuildError) return error.message;
    throw error;
  }
  return undefined;
}

/** What the check report lists from the references found, apart from the patterns. */
export type FoundReport = Omit<CrossReferenceReport, "patterns" | "notCrossReferences">;

/**
 * Finds and resolves every cross-reference in the given bodies of law, which
 * are the whole Library, and stores each on the provision or rule group whose
 * text holds it. Returns what each body of law's check report should list, and
 * the bodies whose references took longer than the time limit to find: the
 * build sets those aside and links again without them. definitionFaults has
 * already set aside every fault between two definitions.
 */
export function linkCrossReferences(
  bodies: { body: BuiltBodyOfLaw; definition: BodyOfLawDefinition }[],
  setAside: BodyOfLawDefinition[],
  timeLimitMs: number,
): { reports: Map<string, FoundReport>; tooSlow: string[] } {
  const names = namesHeld(
    bodies.map((b) => b.definition),
    setAside,
  );
  const libraries = new Map(bodies.map(({ body, definition }) => [body.shortName, new HeldBody(body, definition)]));
  const heldBodies = bodies.map(({ body }) => body);

  const reports = new Map<string, FoundReport>();
  const tooSlow: string[] = [];
  // Each body of law's references are found under a time limit of their own: a pattern that runs too slowly stops
  // only its own body's (issue #119).
  const linkOne = (body: BuiltBodyOfLaw, definition: BodyOfLawDefinition) => {
    const report: FoundReport = {
      missingTargets: [],
      incisosNotFound: [],
      membersNotDetermined: [],
      pointsBack: [],
      outside: [],
      ...(definition.crossReferences.patterns.some((p) => p.reads === "second cite") ? { citesNotHeld: [] } : {}),
    };
    reports.set(body.shortName, report);
    const own = libraries.get(body.shortName);
    if (!own) return;
    for (const numbered of own.inOrder) {
      const from = formatAddress(numbered.address);
      numbered.crossReferences = [];
      for (const [paragraph, { words: text }] of numbered.text.entries()) {
        for (const match of findIn(definition, text)) {
          const named = match.groups.body?.text;
          const bodyNamed = named === undefined ? body.shortName : names.served(named);
          // Another body's numbers are read as that body numbers them; the words around them are this body's.
          const numbering = (bodyNamed !== undefined && bodyNamed !== body.shortName ? libraries.get(bodyNamed)?.definition : undefined) ?? definition;
          const reading = readMatch(numbering, match, definition.crossReferences.range);
          const at = { paragraph, start: match.start, end: match.end };
          const base = { words: match.words, at, pattern: match.pattern.name };
          const setAsideNamed = named === undefined ? undefined : names.setAside(named);
          // Numbers the text runs on, as "2.5" of "2.5-A", "2.5A" or "2.5.1", name another number, with or without incisos before them.
          const numbers = match.groups.numbers;
          const numbersEnd = numbers && numbers.start + numbers.text.length;
          if (numbersEnd !== undefined && /[\p{L}\p{N}]$/u.test(numbers?.text ?? "") && numberRunsOn(text.slice(numbersEnd)) !== undefined) continue;

          let reference: CrossReference | undefined;
          if (match.pattern.reads === "second cite") {
            reference = byCite(match, base, paragraph, text, heldBodies);
            if (reference.kind === "cite not held") report.citesNotHeld?.push({ from, words: match.words });
          } else if (match.pattern.reads === "points back") {
            reference = { ...base, kind: "points back" };
            report.pointsBack.push({ from, words: match.words });
          } else if (bodyNamed === undefined && setAsideNamed !== undefined) {
            reference = { ...base, kind: "set aside", bodyOfLaw: setAsideNamed };
          } else if (bodyNamed === undefined) {
            reference = { ...base, kind: "outside", body: reading.body ?? "" };
            report.outside.push({ from, words: match.words, body: reading.body ?? "" });
          } else if (match.pattern.reads === "body of law") {
            // The body of law the words are in, named as a whole, is no cross-reference.
            if (bodyNamed !== body.shortName) reference = { ...base, kind: "body of law", bodyOfLaw: bodyNamed };
          } else {
            const target = libraries.get(bodyNamed);
            if (!target) continue;
            const targets = resolve(match, reading, target, own, numbered, paragraph, text);
            reference = { ...base, kind: "refers", targets };
            for (const t of targets) {
              if (t.status === "missing") report.missingTargets.push({ from, words: match.words, address: formatAddress(t.address) });
              if (t.status === "inciso not found") {
                report.incisosNotFound.push({ from, words: match.words, provision: formatAddress(t.address), inciso: t.inciso });
              }
              if (t.status === "member not determined") {
                report.membersNotDetermined.push({ from, words: match.words, ruleGroup: formatAddress(t.address), inciso: t.inciso });
              }
            }
          }
          if (reference) numbered.crossReferences.push(reference);
        }
      }
    }
  };
  for (const { body, definition } of bodies) {
    if (withinTimeLimit(timeLimitMs, () => linkOne(body, definition)).kind === "too slow") {
      reports.delete(body.shortName);
      tooSlow.push(body.shortName);
    }
  }
  return { reports, tooSlow };
}

/** A pattern's match in a text. */
interface Match {
  pattern: CrossReferencePattern;
  start: number;
  end: number;
  words: string;
  groups: Partial<Record<"numbers" | "incisos" | "body" | "cite", { text: string; start: number }>>;
}

/** A number, perhaps with labels, or labels alone, where the text names it. */
interface Item {
  number?: string;
  labels: string[];
  start: number;
  end: number;
}

/** One thing named: an item, or the two ends of a range. */
interface Piece {
  from: Item;
  to?: Item;
}

interface Reading {
  pieces: Piece[];
  body?: string;
}

/** Every match of one pattern in a text, left to right. */
function matchesOf(pattern: CrossReferencePattern, text: string): Match[] {
  const matches: Match[] = [];
  for (const m of text.matchAll(new RegExp(pattern.pattern.source, "dgu"))) {
    if (m[0] === "") continue;
    const start = m.index;
    const groups: Match["groups"] = {};
    for (const name of ["numbers", "incisos", "body", "cite"] as const) {
      const span = m.indices?.groups?.[name];
      if (span) groups[name] = { text: text.slice(span[0], span[1]), start: span[0] };
    }
    matches.push({ pattern, start, end: start + m[0].length, words: m[0], groups });
  }
  return matches;
}

/** The matches of every pattern in a text that do not overlap: the one that starts first wins, and of two that start together the longer, then the earlier pattern. */
function findIn(definition: BodyOfLawDefinition, text: string): Match[] {
  const all = definition.crossReferences.patterns.flatMap((pattern, order) => matchesOf(pattern, text).map((m) => ({ m, order })));
  all.sort((a, b) => a.m.start - b.m.start || b.m.end - a.m.end || a.order - b.order);
  const kept: Match[] = [];
  let reached = 0;
  for (const { m } of all) {
    if (m.start < reached) continue;
    kept.push(m);
    reached = m.end;
  }
  return kept;
}

/**
 * What a match names, as written, before anything is resolved: its numbers
 * and labels read as `definition` numbers them, and ranges told apart by
 * `range`, the referring body's word for one.
 */
function readMatch(definition: BodyOfLawDefinition, match: Match, range: RegExp = definition.crossReferences.range): Reading {
  const body = match.groups.body?.text;
  const numbers = match.groups.numbers ? itemsIn(definition, match.groups.numbers, range) : [];
  const incisos = match.groups.incisos ? itemsIn(definition, match.groups.incisos, range) : [];
  if (numbers.length > 0 && incisos.length > 0) {
    // Incisos of the one provision the numbers name.
    const provision = numbers[0].from;
    const of = (item: Item): Item => ({ ...item, number: provision.number, labels: [...provision.labels, ...item.labels] });
    return { body, pieces: incisos.map((p) => ({ from: of(p.from), to: p.to && of(p.to) })) };
  }
  return { body, pieces: numbers.length > 0 ? numbers : incisos };
}

/** The items a group of a match lists, with ranges told apart. A label standing alone continues the number before it. */
function itemsIn(definition: BodyOfLawDefinition, group: { text: string; start: number }, range: RegExp): Piece[] {
  const label = labelPattern(definition.incisos);
  const token = itemPattern(definition);
  const pieces: Piece[] = [];
  let previous: Item | undefined;
  let gapStart = 0;
  for (const m of group.text.matchAll(token)) {
    const start = group.start + m.index;
    const gap = group.text.slice(gapStart, m.index).trim();
    gapStart = m.index + m[0].length;
    const labelsIn = (text: string) => [...text.matchAll(new RegExp(label, "gu"))].map((l) => l[0].replace(/\s+/g, ""));
    let item: Item;
    if (m.groups?.number !== undefined) {
      item = { number: m.groups.number, labels: labelsIn(m.groups.labels ?? ""), start, end: start + m[0].length };
    } else {
      const own = labelsIn(m.groups?.bare ?? "");
      item = previous
        ? { number: previous.number, labels: [...previous.labels.slice(0, -1), ...own], start, end: start + m[0].length }
        : { labels: own, start, end: start + m[0].length };
    }
    const last = pieces.at(-1);
    if (last && !last.to && range.test(gap)) last.to = item;
    else pieces.push({ from: item });
    previous = item;
  }
  return pieces;
}

/** One item a cross-reference lists: a provision's number, perhaps with labels, or labels standing alone. */
export function itemPattern(definition: BodyOfLawDefinition): RegExp {
  const label = labelPattern(definition.incisos);
  return new RegExp(`(?<number>${definition.provision.number.source})(?<labels>(?:\\s?${label})*)|(?<bare>${label}(?:\\s?${label})*)`, "gu");
}

/** An inciso label as the definition prints it, with no groups: "\(\s*[0-9\p{L}]+\s*\)", as the build accepts "(ñ)" and "(A)". A body of law without incisos has a pattern that matches nothing. */
function labelPattern(incisos: false | IncisoForm): string {
  if (!incisos) return "(?!)";
  return `${escapeRegExp(incisos.open)}\\s*[0-9\\p{L}]+\\s*${escapeRegExp(incisos.close)}`;
}

/** A piece as an example writes it: "52.2(e)", "(a)", "2.1 to 2.12". */
function writePiece(piece: Piece): string {
  const item = (i: Item) => `${i.number ?? ""}${i.labels.join("")}`;
  return piece.to ? `${item(piece.from)} to ${item(piece.to)}` : item(piece.from);
}

/** A body of law the Library holds, with its provisions and rule groups in the order of the text, a rule group just before its first member. */
class HeldBody {
  readonly inOrder: NumberedText[] = [];
  private readonly byNumber = new Map<string, NumberedText>();
  private readonly ruleGroups: Set<NumberedText>;

  readonly body: BuiltBodyOfLaw;
  readonly definition: BodyOfLawDefinition;

  constructor(body: BuiltBodyOfLaw, definition: BodyOfLawDefinition) {
    this.body = body;
    this.definition = definition;
    this.ruleGroups = new Set<NumberedText>(body.ruleGroups);
    const groupStartingAt = new Map(body.ruleGroups.map((group) => [group.members[0], group]));
    for (const provision of body.provisions) {
      const group = groupStartingAt.get(provision.address.number);
      if (group) this.inOrder.push(group);
      this.inOrder.push(provision);
    }
    for (const numbered of this.inOrder) this.byNumber.set(numbered.address.number, numbered);
  }

  isRuleGroup(numbered: NumberedText): boolean {
    return this.ruleGroups.has(numbered);
  }

  get(number: string): NumberedText | undefined {
    return this.byNumber.get(number);
  }

  /** The labels of an inciso's full label: "(c)(i)" is ["(c)", "(i)"]. */
  labelsOf(chain: string): string[] {
    return [...chain.matchAll(new RegExp(labelPattern(this.definition.incisos), "gu"))].map((m) => m[0]);
  }
}

/**
 * What words naming a provision by its second cite refer to: the provision
 * of any held body of law that carries the cite, in a written style its
 * definition declares, on the cite's own words (issue #61); or that no held
 * provision carries it.
 */
function byCite(match: Match, base: { words: string; at: Place; pattern: string }, paragraph: number, text: string, bodies: readonly BuiltBodyOfLaw[]): CrossReference {
  const cite = citeOf(match);
  // A pattern that starts after the start of a number, as at "99" of "1.99", or stops short of its end, as at "103" of
  // "103A", names no provision that carries 99 or 103: the words write other numbers.
  const runsInto = numberRunsInto(text.slice(0, cite.start));
  const runsOn = numberRunsOn(text.slice(cite.start + cite.text.length));
  if (runsInto !== undefined || runsOn !== undefined) return { ...base, kind: "cite not held", cite: `${runsInto ?? ""}${cite.text}${runsOn ?? ""}` };
  const found = findByCite(bodies, cite.text);
  if (found?.kind !== "found") return { ...base, kind: "cite not held", cite: cite.text };
  const at = { paragraph, start: cite.start, end: cite.start + cite.text.length };
  return { ...base, kind: "refers", targets: [{ address: found.found.numbered.address, status: "found", words: cite.text, at }] };
}

/** Resolves what a match names against the Library. Each target sits on its own piece's words, or on the whole match where it has none. */
function resolve(
  match: Match,
  reading: Reading,
  target: HeldBody,
  own: HeldBody,
  numbered: NumberedText,
  paragraph: number,
  text: string,
): Target[] {
  const placed = (resolved: Resolved, piece?: Piece): Target => {
    const span = piece ? { start: piece.from.start, end: (piece.to ?? piece.from).end } : { start: match.start, end: match.end };
    return { ...resolved, at: { paragraph, ...span }, words: text.slice(span.start, span.end) };
  };
  const { pattern } = match;
  if (pattern.reads === "incisos here") {
    // A pattern may say the incisos are counted from the provision's top level, or stay inside the incisos that hold the words.
    const [context, scope]: [string[], Scope] =
      pattern.within === "provision" ? [[], "exact"] : [contextOf(own, numbered, paragraph), pattern.within === "inciso" ? "inside" : "nearest"];
    return reading.pieces.flatMap((piece) => resolveIncisos(numbered, own, piece, context, scope).map((r) => placed(r, piece)));
  }
  if (pattern.reads === "inciso before") {
    const before = incisoBefore(numbered, own, contextOf(own, numbered, paragraph), pattern.level);
    if (before === undefined) return [placed({ address: numbered.address, status: "inciso not found", inciso: match.words })];
    if (reading.pieces.length === 0) return [placed({ address: { ...numbered.address, inciso: before.join("") }, status: "found" })];
    return reading.pieces.flatMap((piece) => resolveIncisos(numbered, own, piece, before, "exact").map((r) => placed(r, piece)));
  }
  return reading.pieces.flatMap((piece) => resolveNumbered(target, piece).map((r) => placed(r, piece)));
}

/** Provisions named by number, perhaps with incisos, one item or a range. */
function resolveNumbered(body: HeldBody, piece: Piece): Resolved[] {
  const { from, to } = piece;
  if (!to) return [resolveItem(body, from)];
  const sameNumber = to.number === undefined || to.number === from.number;
  const numbered = from.number === undefined ? undefined : body.get(from.number);
  if (sameNumber && numbered) {
    // A range of incisos inside one provision: "63.1(a) a (i)".
    return resolveIncisos(numbered, body, piece, [], "exact");
  }
  // A range of provisions, expanded against the Library's order and never by arithmetic.
  const first = from.number === undefined ? -1 : body.inOrder.findIndex((n) => n.address.number === from.number);
  const last = to.number === undefined ? -1 : body.inOrder.findIndex((n) => n.address.number === to.number);
  if (first === -1 || last === -1 || last < first) return [resolveItem(body, from), resolveItem(body, to)];
  // A rule group's heading inside the range is not one of the provisions it covers; an end that names a group is.
  const ends = new Set([first, last]);
  return body.inOrder
    .slice(first, last + 1)
    .filter((n, i) => ends.has(first + i) || !body.isRuleGroup(n))
    .map((n) => ({ address: n.address, status: "found" as const }));
}

/** One provision or rule group by number, with its inciso where one is named. */
function resolveItem(body: HeldBody, item: Item): Resolved {
  const address: Address = { bodyOfLaw: body.body.shortName, number: item.number ?? "" };
  const chain = item.labels.join("");
  const numbered = item.number === undefined ? undefined : body.get(item.number);
  if (!numbered) return { address: chain === "" ? address : { ...address, inciso: chain }, status: "missing" };
  if (chain === "") return { address, status: "found" };
  if (numbered.text.some((p) => p.inciso === chain)) return { address: { ...address, inciso: chain }, status: "found" };
  // An inciso of a rule group is one of its members', and the words do not say which.
  if (body.isRuleGroup(numbered)) return { address, status: "member not determined", inciso: chain };
  return { address, status: "inciso not found", inciso: chain };
}

/**
 * Where labels are looked for, against `context`, the labels of an inciso:
 * - `exact`: right inside `context` and nowhere else.
 * - `inside`: inside the incisos `context` names, innermost first, never at the provision's top level or elsewhere.
 * - `nearest`: inside the incisos `context` names, innermost first, so that
 *   "(5)" in 4.5(b) is 4.5(b)(5); then at the top level; then anywhere in the
 *   provision.
 */
type Scope = "exact" | "inside" | "nearest";

/** Incisos named by label inside one provision, one or a range, looked for as `scope` says. A label not found there is flagged. */
function resolveIncisos(numbered: NumberedText, body: HeldBody, piece: Piece, context: string[], scope: Scope): Resolved[] {
  const chains = numbered.text.map((p) => p.inciso);
  const find = (labels: string[]): string | undefined => {
    const has = (chain: string) => chains.includes(chain);
    const shallowest = scope === "exact" ? context.length : scope === "inside" ? 1 : 0;
    for (let depth = context.length; depth >= shallowest; depth--) {
      const chain = [...context.slice(0, depth), ...labels].join("");
      if (has(chain)) return chain;
    }
    if (scope !== "nearest") return undefined;
    const suffix = labels.join("");
    return chains.find((c): c is string => c !== undefined && c.endsWith(suffix) && body.labelsOf(c).length >= labels.length);
  };
  const one = (item: Item): Resolved => {
    const chain = find(item.labels);
    const written = item.labels.join("");
    return chain === undefined
      ? { address: numbered.address, status: "inciso not found", inciso: written }
      : { address: { ...numbered.address, inciso: chain }, status: "found" };
  };
  if (!piece.to) return [one(piece.from)];
  const [first, last] = [find(piece.from.labels), find(piece.to.labels)];
  const firstAt = first === undefined ? -1 : chains.indexOf(first);
  const lastAt = last === undefined ? -1 : chains.indexOf(last);
  if (first === undefined || last === undefined || lastAt < firstAt) return [one(piece.from), one(piece.to)];
  // Every inciso between the two ends at the same level, in the order of the text.
  const parent = body.labelsOf(first).slice(0, -1).join("");
  const depth = body.labelsOf(first).length;
  const between = chains
    .slice(firstAt, lastAt + 1)
    .filter((c): c is string => c !== undefined && c.startsWith(parent) && body.labelsOf(c).length === depth);
  return [...new Set(between)].map((chain) => ({ address: { ...numbered.address, inciso: chain }, status: "found" as const }));
}

/** The labels of the inciso that holds a paragraph: its own, or those of the nearest labelled paragraph before it. */
function contextOf(body: HeldBody, numbered: NumberedText, paragraph: number): string[] {
  for (let i = paragraph; i >= 0; i--) {
    const chain = numbered.text[i]?.inciso;
    if (chain !== undefined) return body.labelsOf(chain);
  }
  return [];
}

/** The inciso at the given level that comes just before the one holding the words, or undefined when there is none. */
function incisoBefore(numbered: NumberedText, body: HeldBody, context: string[], level: number): string[] | undefined {
  if (context.length < level) return undefined;
  const holding = context.slice(0, level).join("");
  const parent = context.slice(0, level - 1).join("");
  const siblings: string[] = [];
  for (const p of numbered.text) {
    if (p.inciso === undefined || !p.inciso.startsWith(parent) || body.labelsOf(p.inciso).length !== level) continue;
    if (p.inciso === holding) break;
    siblings.push(p.inciso);
  }
  const before = siblings.at(-1);
  return before === undefined ? undefined : body.labelsOf(before);
}

/** A body of law's name as names are compared: without regard to case or runs of spaces. */
export function nameKey(name: string): string {
  return name.replace(/\s+/g, " ").trim().toLocaleLowerCase();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
