// What the tool serves from a build, read the same way by the Reader and by
// agent access (issue #1, "One store, two ways in"): each body of law's
// register, the provisions that refer to each one, and each provision's text
// status. Neither way in keeps its own copy of the text or its own logic for
// links or status.

import { createHash } from "node:crypto";

import { formatAddress, formatIdentity, type Address } from "./address.ts";
import type { BuiltBodyOfLaw, LibraryBuild, NumberedText, Target } from "./build.ts";
import { renumberingsInEffect, type Renumbering } from "./history.ts";
import { latestLawOf, type RegisterContents } from "./register.ts";
import { textStatusOf, type TextStatus } from "./status.ts";
import type { Watch } from "./watch.ts";
import type { Additions } from "./additions.ts";

/** A body of law's amendment register, as every page and every agent answer shows it. */
export interface RegisterLine {
  shortName: string;
  title: string;
  number: number;
  signedOn: string;
  latestLaw: string | undefined;
}

/** The register of every body of law whose text is served. */
export function registersOf({ checkReport }: LibraryBuild): RegisterLine[] {
  return checkReport.bodiesOfLaw.flatMap((report) =>
    report.register && report.problem === undefined
      ? [{ shortName: report.shortName, title: report.title, number: report.register.number, signedOn: report.register.signedOn, latestLaw: latestLawOf(report.register) }]
      : [],
  );
}

/** The register a served body of law is served under. Every body of law in the Library has one (build.ts). */
export function registerOf({ checkReport }: LibraryBuild, shortName: string): RegisterContents | undefined {
  const report = checkReport.bodiesOfLaw.find((r) => r.shortName === shortName);
  return report?.problem === undefined ? report?.register : undefined;
}

/** A provision's or rule group's text status, under its body of law's register, the amendment watch and the lawyer's comparison record. */
export function statusOf(build: LibraryBuild, watch: Watch, additions: Additions, body: BuiltBodyOfLaw, numbered: NumberedText): TextStatus | undefined {
  const register = registerOf(build, body.shortName);
  const applied = build.checkReport.bodiesOfLaw.find((r) => r.shortName === body.shortName)?.amendments?.applied ?? [];
  return register && textStatusOf(body, numbered, watch.get(body.shortName), register, applied, additions.comparisonOf(formatIdentity(numbered.identity)));
}

/**
 * A fingerprint of the Library's numbering: which provision or rule group
 * holds each address. A form that turns a typed number into a provision
 * identity carries it, so a number a renumbering gave to another provision
 * since the page was shown is never read as the one the lawyer saw (ADR 0003).
 */
export function numberingFingerprintOf({ library }: LibraryBuild): string {
  const numbering = library.bodiesOfLaw.flatMap((body) =>
    [...body.ruleGroups, ...body.provisions].map((numbered) => [formatAddress(numbered.address), formatIdentity(numbered.identity)]),
  );
  numbering.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return createHash("sha256").update(JSON.stringify(numbering)).digest("hex");
}

/** A provision or rule group that refers to another, with the words that make each reference. */
export interface Referring {
  from: NumberedText;
  body: BuiltBodyOfLaw;
  words: string[];
}

/**
 * For each provision and rule group, by its address, every provision or rule
 * group that refers to it, in the Library's order. A reference to an inciso
 * counts as one to its provision. A provision naming its own incisos is not
 * counted as referring to itself, and a missing target is referred to by
 * nothing.
 */
export function referredToByOf(bodies: BuiltBodyOfLaw[], counts: (target: Target) => boolean = () => true): Map<string, Referring[]> {
  const referredToBy = new Map<string, Referring[]>();
  for (const body of bodies) {
    for (const from of [...body.ruleGroups, ...body.provisions]) {
      for (const reference of from.crossReferences) {
        if (reference.kind !== "refers") continue;
        for (const target of reference.targets) {
          const key = formatAddress(wholeOf(target.address));
          if (target.status === "missing" || key === formatAddress(from.address) || !counts(target)) continue;
          const entries = referredToBy.get(key) ?? [];
          let entry = entries.find((e) => e.from === from);
          if (!entry) entries.push((entry = { from, body, words: [] }));
          if (!entry.words.includes(reference.words)) entry.words.push(reference.words);
          referredToBy.set(key, entries);
        }
      }
    }
  }
  return referredToBy;
}

/**
 * For each address, every provision or rule group that names it as a whole:
 * no inciso of it, and no inciso it lacks (issue #19). A rule group's members
 * show these references as made to the whole rule.
 */
export function referredToAsWholeOf(bodies: BuiltBodyOfLaw[]): Map<string, Referring[]> {
  return referredToByOf(bodies, (target) => target.status === "found" && target.address.inciso === undefined);
}

/**
 * What the lawyer and agents are told about a target the words name only in
 * part: an inciso its provision lacks, or an inciso of a rule group whose
 * member is not determined (issue #19). Nothing for a target found whole.
 */
export function flagOf(target: Target, name: (address: Address) => string = formatAddress): string | undefined {
  const whole = name(wholeOf(target.address));
  if (target.status === "inciso not found") return `${whole} has no inciso ${target.inciso}.`;
  if (target.status === "member not determined") return `${whole} is a rule group: which of its members has the inciso ${target.inciso} is not determined.`;
  return undefined;
}

/** The address of the provision or rule group itself, without any inciso. */
export function wholeOf(address: Address): Address {
  return { bodyOfLaw: address.bodyOfLaw, number: address.number };
}

/** A provision a law in the register adds, where the base text does not include that law: it has a place, and no wording. */
export interface AddedNotApproved {
  /** The address the law gives it: "huertos 5-A". */
  address: string;
  identity: string;
  /** The identity of the provision it follows. */
  after: string;
  law: string;
  link: string;
}

export function isAddedNotApproved(item: NumberedText | AddedNotApproved): item is AddedNotApproved {
  return !("structure" in item);
}

/** Each provision added by a law the base text does not include, by the identity of the provision it follows. */
export function addedNotApprovedOf(body: BuiltBodyOfLaw, register: RegisterContents): Map<string, AddedNotApproved[]> {
  const addedAfter = new Map<string, AddedNotApproved[]>();
  // A provision whose addition was approved is held, with its wording.
  const held = new Set([...body.ruleGroups, ...body.provisions].map((n) => formatIdentity(n.identity)));
  for (const law of register.laws) {
    if (law.includedInBaseText[body.baseText.language]) continue;
    for (const touch of law.touches) {
      if (touch.operation !== "add" || held.has(touch.identity)) continue;
      const added = { address: touch.addressAtTheTime, identity: touch.identity, after: touch.after, law: law.law, link: law.link };
      addedAfter.set(touch.after, [...(addedAfter.get(touch.after) ?? []), added]);
    }
  }
  return addedAfter;
}

/**
 * A body of law in the order of its text: each rule group just before its
 * first member, and each provision added without approval just after the
 * provision or rule group it follows, which may itself be one so added.
 */
export function inTextOrder(body: BuiltBodyOfLaw, register: RegisterContents): (NumberedText | AddedNotApproved)[] {
  const groupStartingAt = new Map(body.ruleGroups.map((group) => [group.members[0], group]));
  const addedAfter = addedNotApprovedOf(body, register);
  const order: (NumberedText | AddedNotApproved)[] = [];
  const follow = (identity: string) => {
    for (const added of addedAfter.get(identity) ?? []) {
      order.push(added);
      follow(added.identity);
    }
  };
  for (const provision of body.provisions) {
    const group = groupStartingAt.get(provision.address.number);
    if (group) {
      order.push(group);
      follow(formatIdentity(group.identity));
    }
    order.push(provision);
    follow(formatIdentity(provision.identity));
  }
  return order;
}

/** A provision or rule group, with its body of law. */
export interface Held {
  body: BuiltBodyOfLaw;
  numbered: NumberedText;
}

/** Each renumbering in the served text of every body of law: in its base text, or approved and applied. */
export function servedRenumberingsOf(build: LibraryBuild): { body: BuiltBodyOfLaw; renumbering: Renumbering }[] {
  return build.library.bodiesOfLaw.flatMap((body) => {
    const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === body.shortName);
    if (!report?.register || report.problem !== undefined) return [];
    return renumberingsInEffect(report.register, body.baseText.language, report.amendments?.applied ?? []).map((renumbering) => ({ body, renumbering }));
  });
}

/** The provision or rule group with an identity, in any body of law. */
export function heldWithIdentity(build: LibraryBuild, identity: string): Held | undefined {
  for (const body of build.library.bodiesOfLaw) {
    const numbered = [...body.ruleGroups, ...body.provisions].find((n) => formatIdentity(n.identity) === identity);
    if (numbered) return { body, numbered };
  }
  return undefined;
}

/** The provision or rule group with an address today, in any body of law. */
export function heldAt(build: LibraryBuild, address: string): Held | undefined {
  for (const body of build.library.bodiesOfLaw) {
    const numbered = [...body.ruleGroups, ...body.provisions].find((n) => formatAddress(n.address) === address);
    if (numbered) return { body, numbered };
  }
  return undefined;
}

/**
 * What a link to a provision names: the identity and the address at the time
 * for a link the tool made, or an address alone. A quote link (issue #20) also
 * names the language of the words and the words quoted.
 */
export interface ProvisionLink {
  identity?: string;
  address?: string;
  language?: string;
  quote?: string;
}

/**
 * What the Reader says when a link or jump opens a provision (ADR 0003):
 * - `renumbered`: a link made before a renumbering, which names the
 *   provision by an address it had then, gives each law that has renumbered
 *   it since;
 * - `formerHolders`: a link or jump by number alone gives each provision that
 *   held the number before a law renumbered it away.
 * Both are made from the Library alone, never from the link's own words.
 */
export function openedBy(
  build: LibraryBuild,
  { identity, address }: ProvisionLink,
): { held: Held; renumbered: Renumbering[] } | { address: string; held: Held | undefined; formerHolders: { renumbering: Renumbering; held: Held }[] } | undefined {
  const renumberings = servedRenumberingsOf(build).map(({ renumbering }) => renumbering);
  if (identity !== undefined) {
    const held = heldWithIdentity(build, identity);
    if (!held) return undefined;
    const own = renumberings.filter((r) => r.identity === identity);
    const since = own.findIndex((r) => r.from === address);
    return { held, renumbered: since === -1 ? [] : own.slice(since) };
  }
  if (address === undefined) return undefined;
  const held = heldAt(build, address);
  const formerHolders = renumberings.flatMap((renumbering) => {
    if (renumbering.from !== address || (held && formatIdentity(held.numbered.identity) === renumbering.identity)) return [];
    const former = heldWithIdentity(build, renumbering.identity);
    return former ? [{ renumbering, held: former }] : [];
  });
  return { address: held ? formatAddress(held.numbered.address) : address, held, formerHolders };
}
