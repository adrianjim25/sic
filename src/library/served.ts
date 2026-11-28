// What the tool serves from a build, read the same way by the Reader and by
// agent access (issue #1, "One store, two ways in"): each body of law's
// register, the provisions that refer to each one, and each provision's text
// status. Neither way in keeps its own copy of the text or its own logic for
// links or status.

import { formatAddress, formatIdentity, type Address } from "./address.ts";
import type { BuiltBodyOfLaw, LibraryBuild, NumberedText } from "./build.ts";
import { latestLawOf, type RegisterContents } from "./register.ts";
import { textStatusOf, type TextStatus } from "./status.ts";
import type { Watch } from "./watch.ts";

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

/** A provision's or rule group's text status, under its body of law's register and the amendment watch. */
export function statusOf(build: LibraryBuild, watch: Watch, body: BuiltBodyOfLaw, numbered: NumberedText): TextStatus | undefined {
  const register = registerOf(build, body.shortName);
  const applied = build.checkReport.bodiesOfLaw.find((r) => r.shortName === body.shortName)?.amendments?.applied ?? [];
  return register && textStatusOf(body, numbered, watch.get(body.shortName), register, applied);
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
export function referredToByOf(bodies: BuiltBodyOfLaw[]): Map<string, Referring[]> {
  const referredToBy = new Map<string, Referring[]>();
  for (const body of bodies) {
    for (const from of [...body.ruleGroups, ...body.provisions]) {
      for (const reference of from.crossReferences) {
        if (reference.kind !== "refers") continue;
        for (const target of reference.targets) {
          const key = formatAddress(wholeOf(target.address));
          if (target.status === "missing" || key === formatAddress(from.address)) continue;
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
  for (const law of register.laws) {
    if (law.includedInBaseText[body.baseText.language]) continue;
    for (const touch of law.touches) {
      if (touch.operation !== "add") continue;
      const added = { address: touch.addressAtTheTime, identity: touch.identity, after: touch.after, law: law.law, link: law.link };
      addedAfter.set(touch.after, [...(addedAfter.get(touch.after) ?? []), added]);
    }
  }
  return addedAfter;
}

/**
 * A body of law in the order of its text: each rule group just before its
 * first member, and each provision added without approval just after the one
 * it follows, which may itself be one so added.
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
    if (group) order.push(group);
    order.push(provision);
    follow(formatIdentity(provision.identity));
  }
  return order;
}
