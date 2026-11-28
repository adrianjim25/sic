// The history of provision identities (ADR 0003; issue #1, "Addresses and
// provision identity"; issue #15). A body of law's signed amendment register
// holds it for good: the identities of the provisions found in the first base
// text, each at the number it entered with, and each law's touches in the
// order entered, among them every provision a law adds and every renumbering
// map. Walking the laws in order gives each identity's address at any point.
//
// A base text is read through that history: a base text that includes some
// laws prints each provision at the address those laws gave it, so the
// provision printed there is given that identity. A replaced source therefore
// never moves an addition or a link. A provision no law in the register
// explains fails the body of law.

import { formatAddress, formatIdentity } from "./address.ts";
import type { AppliedOperation } from "./amendments.ts";
import type { BuiltBodyOfLaw, NumberedText } from "./build.ts";
import type { BodyOfLawDefinition } from "./definition.ts";
import type { Language, RegisterContents, RegisterLaw } from "./register.ts";

/** One provision a law renumbered: its identity, and the addresses before and after. */
export interface Renumbering {
  law: string;
  /** The law's place in the register, counted from 0. */
  lawIndex: number;
  identity: string;
  from: string;
  to: string;
}

/** The parts of a provision identity written as one string: "rpc 57.5 from compilacion-2023". */
export function parseIdentity(identity: string): { bodyOfLaw: string; numberOnEntry: string; source: string } | undefined {
  const match = /^(\S+) (\S+) from (\S+)$/.exec(identity);
  return match ? { bodyOfLaw: match[1], numberOnEntry: match[2], source: match[3] } : undefined;
}

/** The address a provision had when it entered the Library: "rpc 57.5". */
export function entryAddressOf(identity: string): string {
  return identity.replace(/ from \S+$/, "");
}

/**
 * Whether the register's history is one the build can follow: each law names
 * provisions by the address they had when it was entered, adds only new
 * identities after ones that exist, renumbers each provision once, and leaves
 * no two provisions with one address. A law's touches all speak about the
 * addresses before it, so a renumbering map is applied at once, as a whole.
 */
export function checkHistory(register: Pick<RegisterContents, "bodyOfLaw" | "laws" | "identities">): string | undefined {
  const walked = walk(register, () => true, true);
  return typeof walked === "string" ? walked : undefined;
}

/**
 * The address each identity has in a base text that includes exactly the laws
 * the register enters as included in that language: address → identity. The
 * history must have passed `checkHistory`.
 */
export function baseTextAddresses(register: Pick<RegisterContents, "bodyOfLaw" | "laws" | "identities">, language: Language): Map<string, string> | string {
  const walked = walk(register, (law) => law.includedInBaseText[language], false);
  if (typeof walked === "string") return walked;
  return new Map([...walked].map(([identity, address]) => [address, identity]));
}

/** Every renumbering in the register, in the order of its laws. */
export function renumberingsOf(register: Pick<RegisterContents, "laws">): Renumbering[] {
  return register.laws.flatMap((law, lawIndex) =>
    law.touches.flatMap((touch) => (touch.operation === "renumber" ? [{ law: law.law, lawIndex, identity: touch.identity, from: touch.addressAtTheTime, to: touch.becomes }] : [])),
  );
}

/** Each renumbering that is in a served text: its law is in the base text, or its renumbering was approved and applied. */
export function renumberingsInEffect(register: RegisterContents, language: Language, applied: readonly AppliedOperation[]): Renumbering[] {
  return renumberingsOf(register).filter(
    (r) =>
      register.laws[r.lawIndex]?.includedInBaseText[language] === true ||
      applied.some((a) => a.operation === "renumber" && a.law === r.law && a.identity === r.identity && a.language === language),
  );
}

/** A served body of law, with what the flags need: its definition, its register and the operations applied to it. */
export interface ServedBody {
  body: BuiltBodyOfLaw;
  definition: BodyOfLawDefinition;
  register: RegisterContents;
  applied: readonly AppliedOperation[];
}

/**
 * Flags each cross-reference a renumbering left behind (issue #1, "Text").
 * A reference that names a number by number is left behind when a law in
 * effect moved another provision off that number, and the referring
 * provision's words were written before it: no law from that one on, in the
 * register's order, replaced them. Such words stay as enacted, so the lawyer
 * is shown both the provision that holds the number today and the one that
 * held it. A reference to the provision's own incisos is not by number.
 */
export function flagReferencesLeftBehind(served: ServedBody[]): void {
  const moves = new Map<string, { renumbering: Renumbering; formerly: NumberedText }[]>();
  for (const { body, register, applied } of served) {
    const byIdentity = new Map([...body.ruleGroups, ...body.provisions].map((n) => [formatIdentity(n.identity), n]));
    for (const renumbering of renumberingsInEffect(register, body.baseText.language, applied)) {
      const formerly = byIdentity.get(renumbering.identity);
      if (!formerly || formatAddress(formerly.address) === renumbering.from) continue;
      moves.set(renumbering.from, [...(moves.get(renumbering.from) ?? []), { renumbering, formerly }]);
    }
  }
  if (moves.size === 0) return;
  for (const { body, definition, register, applied } of served) {
    const byNumber = new Set(definition.crossReferences.patterns.filter((p) => p.reads === "provisions").map((p) => p.name));
    const language = body.baseText.language;
    for (const numbered of [...body.ruleGroups, ...body.provisions]) {
      const identity = formatIdentity(numbered.identity);
      // The laws whose wording of this provision is served, in the base text or applied by hand: one that replaced its words, or added it.
      const replacedBy = register.laws.flatMap((law, index) =>
        law.touches.some((t) => (t.operation === "replace" || t.operation === "add") && t.identity === identity) &&
        (law.includedInBaseText[language] || applied.some((a) => a.operation !== "renumber" && a.law === law.law && a.identity === identity))
          ? [{ law: law.law, index }]
          : [],
      );
      for (const reference of numbered.crossReferences) {
        if (reference.kind !== "refers" || !byNumber.has(reference.pattern)) continue;
        for (const target of reference.targets) {
          const named = `${target.address.bodyOfLaw} ${target.address.number}`;
          const leftBehind = (moves.get(named) ?? []).filter(({ renumbering }) =>
            target.address.bodyOfLaw === body.shortName
              ? !replacedBy.some((r) => r.index >= renumbering.lawIndex)
              : !replacedBy.some((r) => r.law === renumbering.law),
          );
          if (leftBehind.length > 0) {
            target.leftBehind = leftBehind.map(({ renumbering, formerly }) => ({ law: renumbering.law, identity: renumbering.identity, formerly: { ...formerly.address } }));
          }
        }
      }
    }
  }
}

/**
 * Walks the laws the filter takes, from the first base text's identities.
 * With `check`, every touch is checked against the addresses of its time.
 * Returns each identity's address at the end, or what is wrong.
 */
function walk(
  register: Pick<RegisterContents, "bodyOfLaw" | "laws" | "identities">,
  takes: (law: RegisterLaw) => boolean,
  check: boolean,
): Map<string, string> | string {
  const addresses = new Map<string, string>();
  for (const identity of register.identities) addresses.set(identity, entryAddressOf(identity));
  const shared = sharedAddress(addresses);
  if (shared !== undefined) return `The identity history gives two provisions the address ${shared}.`;
  for (const law of register.laws) {
    // A law the walk does not take is skipped whole: a later law that it does
    // not take either may name a provision this one adds, which the walk never
    // holds. The full walk, which takes every law, checks every touch.
    if (!takes(law)) continue;
    const moves = new Map<string, string>();
    const added = new Map<string, string>();
    const known = (identity: string) => addresses.has(identity) || added.has(identity);
    for (const touch of law.touches) {
      if (touch.operation === "add") {
        if (known(touch.identity)) return `${law.law} adds ${touch.identity}, which is already a provision identity.`;
        if (!known(touch.after)) return `${law.law} names ${touch.after}, which is not in the identity history.`;
        if (check && touch.addressAtTheTime !== entryAddressOf(touch.identity)) {
          return `${law.law} adds ${touch.identity} as ${touch.addressAtTheTime}, which is not the address it enters with.`;
        }
        added.set(touch.identity, entryAddressOf(touch.identity));
        continue;
      }
      const now = addresses.get(touch.identity);
      if (now === undefined) return `${law.law} names ${touch.identity}, which is not in the identity history.`;
      // The address shown to the lawyer must be the provision's own at the time; otherwise the lawyer could read one provision and sign another.
      const itsOwn = touch.addressAtTheTime === now || (touch.operation === "replace" && touch.addressAtTheTime.startsWith(`${now}(`));
      if (check && !itsOwn) return `${law.law} names ${touch.identity} as ${touch.addressAtTheTime}, which is not that provision's address.`;
      if (touch.operation === "renumber") {
        if (moves.has(touch.identity)) return `${law.law} renumbers ${touch.identity} twice.`;
        if (!new RegExp(`^${escapeRegExp(register.bodyOfLaw)} \\S+$`).test(touch.becomes)) {
          return `${law.law} renumbers ${touch.identity} as ${touch.becomes}, which is not an address in ${register.bodyOfLaw}.`;
        }
        moves.set(touch.identity, touch.becomes);
      }
    }
    for (const [identity, to] of moves) addresses.set(identity, to);
    for (const [identity, at] of added) addresses.set(identity, at);
    const clash = sharedAddress(addresses);
    if (clash !== undefined) return `After ${law.law}, two provisions would share the address ${clash}; a law's renumbering is applied as a whole or not at all.`;
  }
  return addresses;
}

/** An address two identities share, if there is one. */
function sharedAddress(addresses: Map<string, string>): string | undefined {
  const seen = new Set<string>();
  for (const address of addresses.values()) {
    if (seen.has(address)) return address;
    seen.add(address);
  }
  return undefined;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
