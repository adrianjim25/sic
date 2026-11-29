// Defined terms (issue #26): the words a body of law itself gives a meaning
// to, from the short hand-kept list in its definition. The build checks the
// list against the text and keeps it with the body of law; the Reader and
// agent access then ask here where a provision's words use a term and what
// its definition is, so neither has logic of its own for them (issue #1,
// "One store, two ways in").
//
// A definition is never written by the tool: it is the paragraphs of the
// defining provision whose words use the term, exactly as the Library holds
// them (ADR 0002). No model takes part in finding a term.

import type { ProvisionIdentity } from "./address.ts";
import { formatAddress, formatIdentity } from "./address.ts";
import type { BuiltBodyOfLaw, NumberedText, Paragraph } from "./build.ts";
import { BuildError } from "./build.ts";
import type { BodyOfLawDefinition, WhereItApplies } from "./definition.ts";

/** A defined term as the Library keeps it, once the build has found its defining provision. */
export interface DefinedTerm {
  /** The term as the defining provision prints it: "sentencia". */
  term: string;
  /** Every form coloured where it appears, exactly as printed. */
  forms: string[];
  /** The provision that defines it. */
  definedIn: ProvisionIdentity;
  appliesIn: WhereItApplies;
}

/** What the build did with a body of law's list of defined terms, for the check report. */
export interface DefinedTermsReport {
  /** Each term kept, with where it is defined and where it applies. */
  terms: { term: string; definedIn: string; appliesIn: WhereItApplies }[];
  /** Each term left out, and why. A term left out is not coloured and has no definition. */
  problems: string[];
}

/** A place in a provision's words where a form of a defined term appears: [start, end) in the paragraph's words. */
export interface TermPlace {
  term: DefinedTerm;
  paragraph: number;
  start: number;
  end: number;
}

/**
 * Checks the shape of a definition's list, which needs no text: each term is
 * one of its own forms, and no form belongs to two terms. A wrong list refuses
 * its definition, and its body of law alone is set aside.
 */
export function checkDefinedTermRules(definition: BodyOfLawDefinition): void {
  const owner = new Map<string, string>();
  for (const rule of definition.definedTerms) {
    const problem = (what: string) => new BuildError(`The definition of ${definition.shortName}, defined term "${rule.term}": ${what}`);
    if (!rule.forms.includes(rule.term)) throw problem("the term must be one of its forms.");
    for (const form of rule.forms) {
      if (form.trim() === "" || form !== form.trim()) throw problem(`the form "${form}" is empty or has spaces at its ends.`);
      const other = owner.get(form);
      if (other !== undefined) throw problem(`the form "${form}" is also a form of "${other}".`);
      owner.set(form, rule.term);
    }
  }
}

/**
 * The defined terms of a built body of law. A term is kept only when its
 * defining provision is in the body of law and its words use the term, so
 * every term served has a definition taken from the text; any other is left
 * out and reported.
 */
export function findDefinedTerms(body: BuiltBodyOfLaw, definition: BodyOfLawDefinition): { terms: DefinedTerm[]; report: DefinedTermsReport } {
  const terms: DefinedTerm[] = [];
  const report: DefinedTermsReport = { terms: [], problems: [] };
  for (const rule of definition.definedTerms) {
    const term: DefinedTerm = {
      term: rule.term,
      forms: [...rule.forms],
      definedIn: { bodyOfLaw: body.shortName, numberOnEntry: rule.definedIn, source: definition.baseText.source },
      appliesIn: rule.appliesIn,
    };
    const source = definingProvisionOf(body, term);
    if (!source) {
      report.problems.push(`"${rule.term}" is not served: no provision entered the Library as ${formatIdentity(term.definedIn)}.`);
      continue;
    }
    if (paragraphsUsing(source, term).length === 0) {
      report.problems.push(`"${rule.term}" is not served: the words of ${formatAddress(source.address)}, which the list says defines it, do not use it.`);
      continue;
    }
    terms.push(term);
    report.terms.push({ term: rule.term, definedIn: formatAddress(source.address), appliesIn: rule.appliesIn });
  }
  return { terms, report };
}

/**
 * Every place a provision's or rule group's words use a defined term that has
 * its meaning there, in the order of the text. Places never overlap: where two
 * forms could start together the longer is taken.
 */
export function termPlacesIn(body: BuiltBodyOfLaw, numbered: NumberedText): TermPlace[] {
  const find = finderFor(body, numbered);
  return numbered.text.flatMap((paragraph, index) => find(paragraph.words).map((place) => ({ ...place, paragraph: index })));
}

/** Every place a provision's or rule group's title uses a defined term that has its meaning there. The title is the text's too. */
export function termPlacesInTitle(body: BuiltBodyOfLaw, numbered: NumberedText): Omit<TermPlace, "paragraph">[] {
  return finderFor(body, numbered)(numbered.title);
}

/** The defined terms a provision's or rule group's title and words use, each once, in the order of first use. */
export function termsUsedIn(body: BuiltBodyOfLaw, numbered: NumberedText): DefinedTerm[] {
  return [...new Set([...termPlacesInTitle(body, numbered), ...termPlacesIn(body, numbered)].map((p) => p.term))];
}

/** What finds, in some words of a provision, the places that use a term with its meaning there. */
function finderFor(body: BuiltBodyOfLaw, numbered: NumberedText): (words: string) => Omit<TermPlace, "paragraph">[] {
  const terms = body.definedTerms.filter((t) => t.appliesIn === "body of law" || sameIdentity(t.definedIn, numbered.identity));
  if (terms.length === 0) return () => [];
  const byForm = new Map(terms.flatMap((t) => t.forms.map((form) => [spaced(form), t] as const)));
  const pattern = patternOf([...byForm.keys()]);
  return (words) =>
    [...words.matchAll(pattern)].flatMap((match) => {
      const term = byForm.get(spaced(match[0]));
      return term ? [{ term, start: match.index, end: match.index + match[0].length }] : [];
    });
}

/** A term's definition: the provision that defines it, and its paragraphs whose words use the term, in order. */
export function definitionOf(body: BuiltBodyOfLaw, term: DefinedTerm): { source: NumberedText; paragraphs: Paragraph[] } | undefined {
  const source = definingProvisionOf(body, term);
  return source && { source, paragraphs: paragraphsUsing(source, term).map((index) => source.text[index]) };
}

/** Where a term has its meaning, as the lawyer reads it: "for the whole body of law", "for rpc 20.6 only". */
export function describeWhereItApplies(term: { appliesIn: WhereItApplies }, definingProvision: string): string {
  return term.appliesIn === "body of law" ? "for the whole body of law" : `for ${definingProvision} only`;
}

function definingProvisionOf(body: BuiltBodyOfLaw, term: DefinedTerm): NumberedText | undefined {
  return [...body.ruleGroups, ...body.provisions].find((n) => sameIdentity(n.identity, term.definedIn));
}

function paragraphsUsing(source: NumberedText, term: DefinedTerm): number[] {
  const pattern = patternOf(term.forms.map(spaced));
  return source.text.flatMap((p, index) => (p.words.search(pattern) === -1 ? [] : [index]));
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
