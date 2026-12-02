// Concepts and implied meanings (issue #163): what an agent infers about a
// body of law's text, from its agent's reading (reading.json, ADR 0008). Each
// rests on words quoted from the provisions it names, and nothing in it is
// taken on trust: the build keeps an item only when every provision it names
// is in the body of law and every quote is in that provision's served words,
// checked as a quote link is. An item whose quoted words are superseded is
// left out as well. Each item left out is reported with the reason.
//
// They are the agent's, never the text: the Reader shows them apart from a
// provision's words, labelled as the agent's reading, and agent access gives
// them in fields marked so. The lawyer may dismiss one; a dismissal names the
// item by its fingerprint, so the same item written again stays dismissed.

import { createHash } from "node:crypto";

import type { ProvisionIdentity } from "./address.ts";
import { formatAddress, formatIdentity } from "./address.ts";
import type { BuiltBodyOfLaw, NumberedText } from "./build.ts";
import type { GovernedTermRule } from "./defined-terms.ts";
import { checkQuote } from "./quote.ts";

/** Words quoted from one provision, which it names by its number on entry: "36.1". */
export interface QuotedRule {
  provision: string;
  quote: string;
}

/** A concept as the agent's reading gives it: a name, a one-line description, and the provisions under it, each with words quoted from it. */
export interface ConceptRule {
  name: string;
  description: string;
  provisions: readonly QuotedRule[];
}

/** Where an implied meaning holds: wherever the body of law uses the words, or in the provision it is read from only. */
export type MeaningApplies = "body of law" | "its provision";

/** An implied meaning as the agent's reading gives it: words the text uses without defining them, the meaning read from it, and the quoted words it rests on. */
export interface ImpliedMeaningRule extends QuotedRule {
  words: string;
  meaning: string;
  appliesIn: MeaningApplies;
}

/** Words quoted from a provision the Library holds, checked to be in its served words. */
export interface Quoted {
  identity: ProvisionIdentity;
  quote: string;
}

/** A concept kept, with the fingerprint a dismissal names it by. */
export interface Concept {
  fingerprint: string;
  name: string;
  description: string;
  provisions: Quoted[];
}

/** An implied meaning kept, with the fingerprint a dismissal names it by. */
export interface ImpliedMeaning extends Quoted {
  fingerprint: string;
  words: string;
  meaning: string;
  appliesIn: MeaningApplies;
}

/** The fingerprint of an item as written, its note aside: the same item written again has the same one. */
export function fingerprintOf(kind: "concept", rule: ConceptRule): string;
export function fingerprintOf(kind: "implied meaning", rule: ImpliedMeaningRule): string;
export function fingerprintOf(kind: "governed term", rule: GovernedTermRule): string;
export function fingerprintOf(kind: string, rule: ConceptRule | ImpliedMeaningRule | GovernedTermRule): string {
  const fields =
    "name" in rule
      ? [rule.name, rule.description, rule.provisions.map((p) => [p.provision, p.quote])]
      : "governedBy" in rule
        ? [rule.term, rule.forms, rule.governedBy]
        : [rule.words, rule.meaning, rule.provision, rule.quote, rule.appliesIn];
  return createHash("sha256").update(JSON.stringify([kind, ...fields])).digest("hex");
}

/**
 * The concepts and implied meanings of a built body of law that its text
 * bears out, and each one left out with the reason. `superseded` says whether
 * a provision's words are known not to be current.
 */
export function findInferred(
  body: BuiltBodyOfLaw,
  source: string,
  concepts: readonly ConceptRule[],
  impliedMeanings: readonly ImpliedMeaningRule[],
  superseded: (numbered: NumberedText) => boolean,
): { concepts: Concept[]; impliedMeanings: ImpliedMeaning[]; problems: string[] } {
  const numbered = [...body.ruleGroups, ...body.provisions];
  /** The provision a quote is from, checked; or why it fails. */
  const check = ({ provision, quote }: QuotedRule, ...more: string[]): Quoted | string => {
    const identity: ProvisionIdentity = { bodyOfLaw: body.shortName, numberOnEntry: provision, source };
    const n = numbered.find((x) => formatIdentity(x.identity) === formatIdentity(identity));
    if (!n) return `no provision entered the Library as ${formatIdentity(identity)}.`;
    for (const words of [quote, ...more]) {
      if (checkQuote(n, words).places.length === 0) return `the words of ${formatAddress(n.address)} do not read “${words}”.`;
    }
    if (superseded(n)) return `the words of ${formatAddress(n.address)} it quotes are superseded: a law amends them, and its wording is not approved.`;
    return { identity: n.identity, quote };
  };
  const problems: string[] = [];
  const keptConcepts = concepts.flatMap((rule): Concept[] => {
    const provisions: Quoted[] = [];
    for (const p of rule.provisions) {
      const quoted = check(p);
      if (typeof quoted === "string") {
        problems.push(`The concept "${rule.name}" is left out: ${quoted}`);
        return [];
      }
      provisions.push(quoted);
    }
    return [{ fingerprint: fingerprintOf("concept", rule), name: rule.name, description: rule.description, provisions }];
  });
  const keptMeanings = impliedMeanings.flatMap((rule): ImpliedMeaning[] => {
    // The words it reads must be the provision's too.
    const quoted = check(rule, rule.words);
    if (typeof quoted === "string") {
      problems.push(`The implied meaning of "${rule.words}" is left out: ${quoted}`);
      return [];
    }
    return [{ fingerprint: fingerprintOf("implied meaning", rule), ...quoted, words: rule.words, meaning: rule.meaning, appliesIn: rule.appliesIn }];
  });
  return { concepts: keptConcepts, impliedMeanings: keptMeanings, problems };
}

/** The concepts a provision or rule group is under, and the implied meanings read from it, leaving out what the lawyer dismissed. */
export function inferredOn(body: BuiltBodyOfLaw, numbered: NumberedText, dismissed: (fingerprint: string) => boolean) {
  const here = (q: Quoted) => formatIdentity(q.identity) === formatIdentity(numbered.identity);
  return {
    concepts: body.concepts.filter((c) => !dismissed(c.fingerprint) && c.provisions.some(here)),
    impliedMeanings: body.impliedMeanings.filter((m) => !dismissed(m.fingerprint) && here(m)),
  };
}
