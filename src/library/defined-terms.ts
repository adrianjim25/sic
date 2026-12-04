// Defined terms (issue #26): the words a body of law itself gives a meaning
// to, from the list in its agent's reading (reading.json, issue #160; ADR
// 0008). The reading is outside the lawyer's signature, so nothing in it is
// taken on trust: the build checks the list against the text at every build
// and keeps it with the body of law; the Reader and
// agent access then ask here where a provision's words use a term and what
// its definition is, so neither has logic of its own for them (issue #1,
// "One store, two ways in").
//
// A definition is never written by the tool: it is the paragraphs of the
// defining provision whose words use the term, exactly as the Library holds
// them (ADR 0002). No model takes part in finding a use of a term.
//
// The sweep (issue #160) shows what a list misses: every sentence a fixed
// defining phrase of the base text's language matches, which no declared term
// accounts for and the reading does not explain. It stops nothing.

import type { ProvisionIdentity } from "./address.ts";
import { formatAddress, formatIdentity } from "./address.ts";
import type { BuiltBodyOfLaw, NumberedText, Paragraph } from "./build.ts";
import { BuildError } from "./build.ts";
import { sameQuoted } from "./quote.ts";
import { fingerprintOf, type ConceptRule, type ImpliedMeaningRule } from "./inferred.ts";
import type { Language } from "./register.ts";

/** Where a defined term has its meaning: everywhere in the body of law, only in the provision that defines it, or only in the inciso that defines it. */
export type WhereItApplies = "body of law" | "defining provision" | "defining inciso";

/**
 * A defined term, as the agent's reading gives it. Its definition is the
 * paragraphs of the defining provision whose words use it, shown verbatim; the
 * build checks that there is at least one.
 */
export interface DefinedTermRule {
  /** The term as the defining provision prints it: "sentencia". It must be one of its forms. */
  term: string;
  /**
   * Every form coloured where it appears, exactly as printed, singular and
   * plural: ["sentencia", "sentencias"]. Capital letters and accents count;
   * how much space there is between words does not. A form is found only as
   * whole words.
   */
  forms: readonly string[];
  /**
   * The provision that defines it, by the number it had when it entered the
   * Library from this base text: "42.1". It is part of the provision's
   * identity, so a renumbering does not move the definition (ADR 0003). It
   * may go on to name an inciso by its full label: "34.2(b)".
   */
  definedIn: string;
  appliesIn: WhereItApplies;
}

/** A sentence a defining phrase matches that the agent says defines no term. */
export interface NotADefinition {
  /** The provision it is in, by its number on entry: "12.1". */
  provision: string;
  /** The sentence's exact words, as the sweep lists them. */
  words: string;
  /** Why it defines no term: one line, the agent's own. */
  reason: string;
}

/**
 * A governed term (issue #161), as the agent's reading gives it: a phrase the
 * body of law regulates in a provision or rule group of its own without
 * defining it in a sentence. Which provision governs it is the agent's
 * judgment, never the text's.
 */
export interface GovernedTermRule {
  /** The phrase: "sentencia sumaria". It must be one of its forms. */
  term: string;
  /** Every form coloured where it appears, exactly as printed, found as whole words as a defined term's are. */
  forms: readonly string[];
  /** Each governing provision or rule group, by its number on entry: ["36"]. Its title or words must use the term. */
  governedBy: readonly string[];
}

/** The agent's reading of one body of law (GLOSSARY.md), as reading.json gives it. */
export interface AgentsReading {
  /** The agent that wrote it: "Claude Code". */
  writtenBy: string;
  /** The day it was written: "2026-12-02". */
  writtenOn: string;
  definedTerms: readonly DefinedTermRule[];
  governedTerms: readonly GovernedTermRule[];
  notDefinitions: readonly NotADefinition[];
  /** The concepts it places provisions under (issue #163). The file may leave them out. */
  concepts: readonly ConceptRule[];
  /** The meanings it reads into words the text does not define (issue #163). The file may leave them out. */
  impliedMeanings: readonly ImpliedMeaningRule[];
}

/** A defined term as the Library keeps it, once the build has found its defining provision. */
export interface DefinedTerm {
  /** The term as the defining provision prints it: "sentencia". */
  term: string;
  /** Every form coloured where it appears, exactly as printed. */
  forms: string[];
  /** The provision that defines it. */
  definedIn: ProvisionIdentity;
  /** The inciso of that provision that defines it, by its full label, when the reading names one: "(b)". */
  inciso?: string;
  appliesIn: WhereItApplies;
}

/** A governed term as the Library keeps it, once the build has found each governing provision using it. */
export interface GovernedTerm {
  /** What a dismissal names it by (issue #169): the same term written again has the same one. */
  fingerprint: string;
  term: string;
  forms: string[];
  /** Each governing provision or rule group, by its identity. */
  governedBy: ProvisionIdentity[];
}

/** What the build did with a body of law's list of defined terms, for the check report. */
export interface DefinedTermsReport {
  /** Each term kept, with where it is defined and where it applies. */
  terms: { term: string; definedIn: string; inciso?: string; appliesIn: WhereItApplies }[];
  /** Each term left out, and why. A term left out is not coloured and has no definition. */
  problems: string[];
}

/** What the build did with a body of law's list of governed terms, for the check report (issue #161). */
export interface GovernedTermsReport {
  /** Each term kept, with the address of each governing provision. */
  terms: { term: string; governedBy: string[] }[];
  /** Each term left out, and why. A term left out is not coloured. */
  problems: string[];
}

/** What the build did with a body of law's agent's reading beyond its list of terms, for the check report and the trial build's. */
export interface ReadingReport {
  /** Who wrote the reading and when, when there is one and it was read. */
  written?: { by: string; on: string };
  /** Why reading.json is refused, when it is. The body of law is then served without a reading. */
  refused?: string;
  /** Each term kept, with the number of provisions whose title or words use it. */
  uses: { term: string; provisions: number }[];
  /** Each explained sentence left out, and why. */
  problems: string[];
  /** The number of concepts and of implied meanings kept (issue #163). */
  inferred?: { concepts: number; impliedMeanings: number };
  /** Each concept and implied meaning left out, and why: a provision it names is not held, or its quoted words are not the served words. */
  inferredLeftOut?: string[];
  /** Each sentence a defining phrase matches that no declared term accounts for and the reading does not explain. */
  unaccounted: { provision: string; words: string }[];
}

/** A place in a provision's words where a form of a defined or governed term appears: [start, end) in the paragraph's words. */
export interface TermPlace {
  term: DefinedTerm | GovernedTerm;
  paragraph: number;
  start: number;
  end: number;
}

export function isGoverned(term: DefinedTerm | GovernedTerm): term is GovernedTerm {
  return "governedBy" in term;
}

/**
 * Checks the shape of a reading's lists, which needs no text: each term is one
 * of its own forms, and no form belongs to two terms of either kind. A wrong
 * list refuses the reading, and its body of law is served without one.
 */
export function checkDefinedTermRules(shortName: string, rules: readonly DefinedTermRule[], governed: readonly GovernedTermRule[] = []): void {
  const owner = new Map<string, { term: string; kind: string }>();
  for (const rule of [...rules, ...governed]) {
    const kind = "governedBy" in rule ? "governed term" : "defined term";
    const problem = (what: string) => new BuildError(`The reading of ${shortName}, ${kind} "${rule.term}": ${what}`);
    if (!rule.forms.includes(rule.term)) throw problem("the term must be one of its forms.");
    for (const form of rule.forms) {
      if (form.trim() === "" || form !== form.trim()) throw problem(`the form "${form}" is empty or has spaces at its ends.`);
      const other = owner.get(form);
      if (other !== undefined) throw problem(`the form "${form}" is also a form of "${other.term}"${other.kind === kind ? "" : `, a ${other.kind}`}.`);
      owner.set(form, { term: rule.term, kind });
    }
  }
}

/**
 * The defined terms of a built body of law, from its agent's reading. A term
 * is kept only when its defining provision is in the body of law and its
 * words use the term, so every term served has a definition taken from the
 * text; any other is left out and reported.
 */
export function findDefinedTerms(body: BuiltBodyOfLaw, source: string, rules: readonly DefinedTermRule[]): { terms: DefinedTerm[]; report: DefinedTermsReport } {
  const terms: DefinedTerm[] = [];
  const report: DefinedTermsReport = { terms: [], problems: [] };
  for (const rule of rules) {
    // "34.2(b)" names the inciso (b) of 34.2: a provision's number on entry has no bracket.
    const bracket = rule.definedIn.indexOf("(");
    const inciso = bracket === -1 ? undefined : rule.definedIn.slice(bracket);
    const term: DefinedTerm = {
      term: rule.term,
      forms: [...rule.forms],
      definedIn: { bodyOfLaw: body.shortName, numberOnEntry: bracket === -1 ? rule.definedIn : rule.definedIn.slice(0, bracket), source },
      ...(inciso === undefined ? {} : { inciso }),
      appliesIn: rule.appliesIn,
    };
    const defining = definingProvisionOf(body, term);
    if (!defining) {
      report.problems.push(`"${rule.term}" is not served: no provision entered the Library as ${formatIdentity(term.definedIn)}.`);
      continue;
    }
    if (inciso !== undefined && incisoParagraphs(defining, inciso).length === 0) {
      report.problems.push(`"${rule.term}" is not served: ${formatAddress(defining.address)}, which the list says defines it, has no inciso ${inciso}.`);
      continue;
    }
    if (paragraphsUsing(defining, term).length === 0) {
      const where = inciso === undefined ? formatAddress(defining.address) : `inciso ${inciso} of ${formatAddress(defining.address)}`;
      report.problems.push(`"${rule.term}" is not served: the words of ${where}, which the list says defines it, do not use it.`);
      continue;
    }
    terms.push(term);
    report.terms.push({ term: rule.term, definedIn: formatAddress(defining.address), ...(inciso === undefined ? {} : { inciso }), appliesIn: rule.appliesIn });
  }
  return { terms, report };
}

/**
 * The governed terms of a built body of law, from its agent's reading. A term
 * is kept only when every provision or rule group the reading says governs it
 * is in the body of law and its title or words (a rule group's members'
 * included) use the term; any other is left out and reported.
 */
export function findGovernedTerms(body: BuiltBodyOfLaw, source: string, rules: readonly GovernedTermRule[]): { terms: GovernedTerm[]; report: GovernedTermsReport } {
  const numbered = [...body.ruleGroups, ...body.provisions];
  const report: GovernedTermsReport = { terms: [], problems: [] };
  const candidates = rules.map((rule): GovernedTerm => ({
    fingerprint: fingerprintOf("governed term", rule),
    term: rule.term,
    forms: [...rule.forms],
    governedBy: rule.governedBy.map((n) => ({ bodyOfLaw: body.shortName, numberOnEntry: n, source })),
  }));
  // A use is what the finder finds, every term of the list in it: one printed only inside a longer term is not a use.
  const withAll: BuiltBodyOfLaw = { ...body, governedTerms: candidates };
  const terms = candidates.filter((candidate) => {
    const { term, governedBy } = candidate;
    const addresses: string[] = [];
    for (const identity of governedBy) {
      const governing = numbered.find((n) => sameIdentity(n.identity, identity));
      if (!governing) {
        report.problems.push(`"${term}" is not served: no provision or rule group entered the Library as ${formatIdentity(identity)}.`);
        return false;
      }
      if (![governing, ...membersOf(body, governing)].some((n) => governedTermsUsedIn(withAll, n).includes(candidate))) {
        report.problems.push(`"${term}" is not served: the title and words of ${formatAddress(governing.address)}, which the list says governs it, do not use it.`);
        return false;
      }
      addresses.push(formatAddress(governing.address));
    }
    report.terms.push({ term, governedBy: addresses });
    return true;
  });
  return { terms, report };
}

/**
 * A body of law as the lawyer is shown it: without the governed terms the
 * lawyer dismissed (issue #169), so no word is coloured for them and a shorter
 * term inside their words is found as if they had never been read.
 */
export function withoutDismissed(body: BuiltBodyOfLaw, dismissed: (fingerprint: string) => boolean): BuiltBodyOfLaw {
  const governedTerms = body.governedTerms.filter((t) => !dismissed(t.fingerprint));
  return governedTerms.length === body.governedTerms.length ? body : { ...body, governedTerms };
}

/** A rule group's members as the Library holds them, in order; none for a provision. */
export function membersOf(body: BuiltBodyOfLaw, numbered: NumberedText): NumberedText[] {
  const group = body.ruleGroups.find((g) => g === numbered);
  if (!group) return [];
  const members = new Set(group.members);
  return body.provisions.filter((p) => members.has(p.address.number));
}

/** A governing provision's mentions (issue #161): for each term it governs, every provision outside it (and outside its members) that uses the term, in the order of the text. */
export function mentionsOf(body: BuiltBodyOfLaw, governing: NumberedText): { term: GovernedTerm; provisions: NumberedText[] }[] {
  return body.governedTerms
    .filter((term) => term.governedBy.some((identity) => sameIdentity(identity, governing.identity)))
    .map((term) => {
      const inside = new Set(term.governedBy.flatMap((identity) => {
        const g = [...body.ruleGroups, ...body.provisions].find((n) => sameIdentity(n.identity, identity));
        return g ? [g, ...membersOf(body, g)] : [];
      }));
      return { term, provisions: body.provisions.filter((p) => !inside.has(p) && governedTermsUsedIn(body, p).includes(term)) };
    });
}

/**
 * A starting list for governed terms (issue #161), for the trial build's
 * report: each provision's and rule group's title whose words other
 * provisions' titles or words use, capitals aside, with the number of those
 * provisions, the most used first. It is a hint, never a rule.
 */
export function titlesUsedElsewhere(body: BuiltBodyOfLaw): { address: string; title: string; provisions: number }[] {
  return [...body.ruleGroups, ...body.provisions]
    .flatMap((numbered) => {
      const title = numbered.title.replace(/[\s.:;,]+$/u, "").trim();
      if (title === "") return [];
      const pattern = new RegExp(patternOf([spaced(title)]).source, "iu");
      const own = new Set([numbered, ...membersOf(body, numbered)]);
      const provisions = body.provisions.filter((p) => !own.has(p) && [p.title, ...p.text.map((t) => t.words)].some((words) => pattern.test(words))).length;
      return provisions === 0 ? [] : [{ address: formatAddress(numbered.address), title, provisions }];
    })
    .sort((a, b) => b.provisions - a.provisions);
}

/**
 * The strong defining phrases of each base-text language (issue #160). They
 * belong to the language, never to one body of law. Weak ones ("incluye", "se
 * considerará") are left out: they match dozens of sentences that define
 * nothing.
 */
const DEFINING_PHRASES: Record<Language, RegExp> = {
  es: /(?<![\p{L}\p{N}])(?:(?:significa|se\s+denomina(?:n|rán?)?|la\s+palabra|la\s+frase|según\s+se\s+usa|definid[ao]s?\s+como)(?![\p{L}\p{N}])|el\s+término\s+["“”„‟«»])/iu,
  en: /(?<![\p{L}\p{N}])(?:(?:shall\s+mean|means|as\s+used\s+in|defined\s+as)(?![\p{L}\p{N}])|the\s+term\s+["“”„‟«»])/iu,
};

// shortcut: a sentence ends at a full stop before a capital, so an abbreviation ("Art. V") cuts one in two; the
// reading explains each piece as listed. Upgrade to the definition's sentenceEnd and abbreviations if the lists get noisy.
const BETWEEN_SENTENCES = /(?<=\.["”»]?)\s+(?=["“«¿¡(]?\p{Lu})/u;

/**
 * The sweep, and the rest of what the build reports on an agent's reading:
 * each kept term with the number of provisions that use it, and every
 * sentence a defining phrase matches, unless it is in a kept term's defining
 * provision and uses that term, or the reading explains it with its exact
 * words (spacing and the style of quotation marks aside). An explanation that
 * matches no such sentence is left out and reported. `body` holds the terms
 * kept.
 */
export function sweepForDefinitions(body: BuiltBodyOfLaw, language: Language, notDefinitions: readonly NotADefinition[]): Pick<ReadingReport, "uses" | "problems" | "unaccounted"> {
  const numbered = [...body.ruleGroups, ...body.provisions];
  const uses = [...provisionsUsingEach(body)].map(([term, provisions]) => ({ term: term.term, provisions: provisions.length }));
  const used = new Set<NotADefinition>();
  const unaccounted: ReadingReport["unaccounted"] = [];
  for (const n of numbered) {
    const declared = body.definedTerms.filter((t) => sameIdentity(t.definedIn, n.identity)).map((t) => patternOf(t.forms.map(spaced)));
    const explained = notDefinitions.filter((e) => e.provision === n.identity.numberOnEntry);
    for (const sentence of n.text.flatMap((p) => p.words.split(BETWEEN_SENTENCES))) {
      if (!DEFINING_PHRASES[language].test(sentence)) continue;
      const explanation = explained.find((e) => sameQuoted(e.words, sentence));
      if (explanation) used.add(explanation);
      else if (!declared.some((pattern) => sentence.search(pattern) !== -1)) unaccounted.push({ provision: formatAddress(n.address), words: sentence });
    }
  }
  const problems = notDefinitions
    .filter((e) => !used.has(e))
    .map((e) => `An explained sentence is left out: no sentence of ${body.shortName} ${e.provision} that a defining phrase matches reads "${e.words}".`);
  return { uses, problems, unaccounted };
}

/** Each defined and governed term, with the provisions whose title or words use it with its meaning there, in the order of the text. */
export function provisionsUsingEach(body: BuiltBodyOfLaw): Map<DefinedTerm | GovernedTerm, NumberedText[]> {
  const using = new Map<DefinedTerm | GovernedTerm, NumberedText[]>([...body.definedTerms, ...body.governedTerms].map((term) => [term, []]));
  for (const p of body.provisions) for (const term of [...termsUsedIn(body, p), ...governedTermsUsedIn(body, p)]) using.get(term)?.push(p);
  return using;
}

/**
 * Every place a provision's or rule group's words use a defined term that has
 * its meaning there, or a governed term, in the order of the text. Places
 * never overlap: where two forms of either kind could start together the
 * longer is taken.
 */
export function termPlacesIn(body: BuiltBodyOfLaw, numbered: NumberedText): TermPlace[] {
  const find = finderFor(body, numbered);
  return numbered.text.flatMap((paragraph, index) => find(paragraph.words, index).map((place) => ({ ...place, paragraph: index })));
}

/** Every place a provision's or rule group's title uses a defined term that has its meaning there, or a governed term. The title is the text's too. */
export function termPlacesInTitle(body: BuiltBodyOfLaw, numbered: NumberedText): Omit<TermPlace, "paragraph">[] {
  return finderFor(body, numbered)(numbered.title);
}

/**
 * The defined terms a provision's or rule group's title and words use, each
 * once, in the order of first use; a defined term inside a governed term's
 * words counts ("sentencia" in "sentencia sumaria").
 */
export function termsUsedIn(body: BuiltBodyOfLaw, numbered: NumberedText): DefinedTerm[] {
  const find = finderFor(body, numbered);
  const inside = finderFor(body, numbered, false);
  const used = [numbered.title, ...numbered.text.map((p) => p.words)].flatMap((words, i) => {
    const paragraph = i === 0 ? undefined : i - 1;
    return find(words, paragraph).flatMap((place) =>
      isGoverned(place.term) ? inside(words.slice(place.start, place.end), paragraph).map((p) => p.term) : [place.term],
    );
  });
  return [...new Set(used.filter((t): t is DefinedTerm => !isGoverned(t)))];
}

/** The governed terms a provision's or rule group's title and words use, each once, in the order of first use. */
export function governedTermsUsedIn(body: BuiltBodyOfLaw, numbered: NumberedText): GovernedTerm[] {
  return [...new Set([...termPlacesInTitle(body, numbered), ...termPlacesIn(body, numbered)].map((p) => p.term).filter(isGoverned))];
}

/**
 * What finds, in some words of a provision, the places that use a term with
 * its meaning there. `paragraph` says which paragraph the words are: a term
 * with the inciso scope is found in its inciso's paragraphs only, and never
 * in the title.
 */
function finderFor(body: BuiltBodyOfLaw, numbered: NumberedText, governed = true): (words: string, paragraph?: number) => Omit<TermPlace, "paragraph">[] {
  const here = body.definedTerms.filter((t) => t.appliesIn === "body of law" || sameIdentity(t.definedIn, numbered.identity));
  const everywhere: (DefinedTerm | GovernedTerm)[] = [...here.filter((t) => t.appliesIn !== "defining inciso"), ...(governed ? body.governedTerms : [])];
  const narrow = here.filter((t) => t.appliesIn === "defining inciso").map((term) => ({ term, paragraphs: incisoParagraphs(numbered, term.inciso ?? "") }));
  const base = finderOf(everywhere);
  return (words, paragraph) => {
    const inInciso = paragraph === undefined ? [] : narrow.filter((n) => n.paragraphs.includes(paragraph)).map((n) => n.term);
    return (inInciso.length === 0 ? base : finderOf([...everywhere, ...inInciso]))(words);
  };
}

function finderOf(terms: (DefinedTerm | GovernedTerm)[]): (words: string) => Omit<TermPlace, "paragraph">[] {
  if (terms.length === 0) return () => [];
  const byForm = new Map(terms.flatMap((t) => t.forms.map((form) => [spaced(form), t] as const)));
  const pattern = patternOf([...byForm.keys()]);
  return (words) =>
    [...words.matchAll(pattern)].flatMap((match) => {
      const term = byForm.get(spaced(match[0]));
      return term ? [{ term, start: match.index, end: match.index + match[0].length }] : [];
    });
}

/**
 * The paragraphs of an inciso, by their place in the provision's text: the
 * one that opens it, then each one after it that opens an inciso inside it or
 * has no label and is indented further.
 */
function incisoParagraphs(numbered: NumberedText, inciso: string): number[] {
  const opens = numbered.text.findIndex((p) => p.inciso === inciso);
  if (opens === -1) return [];
  const paragraphs = [opens];
  for (let i = opens + 1; i < numbered.text.length; i++) {
    const p = numbered.text[i];
    // An unlabelled paragraph indented no further may close the provision, not the inciso: the narrower reading is taken.
    if (p.inciso === undefined ? p.depth <= numbered.text[opens].depth : !p.inciso.startsWith(inciso)) break;
    paragraphs.push(i);
  }
  return paragraphs;
}

/** A term's definition: the provision that defines it, and its paragraphs whose words use the term, in order. */
export function definitionOf(body: BuiltBodyOfLaw, term: DefinedTerm): { source: NumberedText; paragraphs: Paragraph[] } | undefined {
  const source = definingProvisionOf(body, term);
  return source && { source, paragraphs: paragraphsUsing(source, term).map((index) => source.text[index]) };
}

/** Where a term has its meaning, as the lawyer reads it: "for the whole body of law", "for rpc 20.6 only", "for inciso (b) of rpc 34.2 only". */
export function describeWhereItApplies(term: { appliesIn: WhereItApplies; inciso?: string }, definingProvision: string): string {
  if (term.appliesIn === "body of law") return "for the whole body of law";
  return term.appliesIn === "defining inciso" ? `for inciso ${term.inciso ?? ""} of ${definingProvision} only` : `for ${definingProvision} only`;
}

function definingProvisionOf(body: BuiltBodyOfLaw, term: DefinedTerm): NumberedText | undefined {
  return [...body.ruleGroups, ...body.provisions].find((n) => sameIdentity(n.identity, term.definedIn));
}

/** The paragraphs of the defining provision whose words use the term; of its defining inciso only, when the reading names one. */
function paragraphsUsing(source: NumberedText, term: DefinedTerm): number[] {
  const pattern = patternOf(term.forms.map(spaced));
  const within = term.inciso === undefined ? undefined : incisoParagraphs(source, term.inciso);
  return source.text.flatMap((p, index) => (within?.includes(index) === false || p.words.search(pattern) === -1 ? [] : [index]));
}

function sameIdentity(a: ProvisionIdentity, b: ProvisionIdentity): boolean {
  return formatIdentity(a) === formatIdentity(b);
}

/** A form with each run of spaces made one, as it is looked up once found. */
function spaced(form: string): string {
  return form.replace(/\s+/gu, " ");
}

/** The forms as whole words, the longest first, with any run of spaces between their words. */
function patternOf(forms: string[]): RegExp {
  const alternatives = [...forms]
    .sort((a, b) => b.length - a.length)
    .map((form) => form.split(" ").map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(String.raw`\s+`));
  return new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${alternatives.join("|")})(?![\p{L}\p{N}])`, "gu");
}
