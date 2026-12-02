// A body of law's amendment register (GLOSSARY.md; ADR 0004; issue #11): the
// lawyer's signed list of every law known to amend the body of law, with the
// provisions each one touches and, for each language held, whether that
// language's base text already includes it. It names the base text it speaks
// about by its fingerprint, carries a number that rises at each signing and
// the day it was signed, and holds the identity history: the identities of
// the provisions found in the first base text (ADR 0003).
//
// It lives at <library>/registers/<short name>.json. The lawyer creates it on
// the definition's review page, where the signature also names the
// definition's fingerprint (ADR 0007, issues #90 and #92): the build serves no
// text of a body of law whose definition.json is not the one its register
// names. The lawyer (or an agent for the lawyer) adds a law by editing the
// file; the file then no longer verifies, and serves no text, until the lawyer
// signs it again, with `npm run passphrase -- register <short name>` while the
// definition and base text are the ones the last signing names, or on the
// review page.
//
// The signature covers a fixed statement made from the register's fields in a
// fixed order, under words that say what is signed, so it can never be taken
// for the lawyer's signature on a base text or an approval. A field the
// statement does not hold is never read.

import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";

import { isCalendarDate } from "./calendar.ts";
import { baseTextAddresses, checkHistory } from "./history.ts";
import type { VerificationKeyOutcome } from "./keys.ts";
import { signStatement, unlockSigningKey, verifyStatement } from "./keys.ts";
import { UNSHOWABLE_SAYS, unshowableIn } from "./showable.ts";

export const REGISTERS_FOLDER = "registers";

/** The languages a base text can be in: the language a body of law is officially enacted in (ADR 0006). */
export type Language = "es" | "en";
export const LANGUAGES: readonly Language[] = ["es", "en"];

/** The languages a register names a base text in, in a fixed order. */
export function languagesOf(register: Pick<RegisterContents, "baseTexts">): Language[] {
  return LANGUAGES.filter((language) => register.baseTexts[language] !== undefined);
}

/** A value for each of these languages. A register over only a Spanish text is signed exactly as before English was held. */
function perLanguage<T>(languages: readonly Language[], value: (language: Language) => T | undefined): Partial<Record<Language, T>> {
  return Object.fromEntries(languages.flatMap((language) => {
    const held = value(language);
    return held === undefined ? [] : [[language, held]];
  }));
}

/** One provision a law touches, named by its provision identity and the address it had when the law was entered. */
export type Touch =
  | { operation: "replace"; identity: string; addressAtTheTime: string }
  | {
      operation: "renumber";
      identity: string;
      addressAtTheTime: string;
      becomes: string;
      /** Where the law places it, when it moves it elsewhere in the text: the identity of the provision it then follows. Absent, it keeps its place. */
      after?: string;
    }
  | {
      operation: "add";
      /** The new provision's identity, which names the law as its source. */
      identity: string;
      addressAtTheTime: string;
      /** The identity of the provision it follows. */
      after: string;
    };

export interface RegisterLaw {
  /** The law as it is cited: "Ley 22-2026". */
  law: string;
  /** A link to the law. */
  link: string;
  /** For each language held, whether that language's base text already includes the law. */
  includedInBaseText: Partial<Record<Language, boolean>>;
  touches: Touch[];
}

/** What the lawyer signs. */
export interface RegisterContents {
  bodyOfLaw: string;
  /** Rises by one at each signing. */
  number: number;
  signedOn: string;
  /** For each language held, the base text the register speaks about: one, in its body of law's language. */
  baseTexts: Partial<Record<Language, { file: string; sha256: string }>>;
  /**
   * The definition the lawyer reviewed on the review page, by the fingerprint of its file's bytes (ADR 0007, issue #90).
   * A register signed before registers named a definition has none, and still verifies.
   */
  definition?: { file: string; sha256: string };
  /** Every law known to amend the body of law, in the order entered. A law is never removed. */
  laws: RegisterLaw[];
  /** The identities of the provisions and rule groups found in the first base text, in its order. */
  identities: string[];
}

export function registerFileOf(libraryDir: string, shortName: string): string {
  return join(libraryDir, REGISTERS_FOLDER, `${shortName}.json`);
}

/** The register's file as a lawyer names it: "registers/rpc.json". */
function named(shortName: string): string {
  return `${REGISTERS_FOLDER}/${shortName}.json`;
}

/** The command that signs a body of law's register. */
export function signCommandFor(shortName: string): string {
  return `npm run passphrase -- register ${shortName}`;
}

/** The latest law in a register: the last one entered. */
export function latestLawOf(register: RegisterContents): string | undefined {
  return register.laws.at(-1)?.law;
}

/** What the lawyer signs: the register's fields in a fixed order, under words that say what they vouch for. */
function statement(register: RegisterContents): string {
  const held = languagesOf(register);
  const fixed: RegisterContents = {
    bodyOfLaw: register.bodyOfLaw,
    number: register.number,
    signedOn: register.signedOn,
    baseTexts: perLanguage(held, (l) => {
      const text = register.baseTexts[l];
      return text && { file: text.file, sha256: text.sha256 };
    }),
    // A definition is signed only where the register names one, so a register signed before definitions were named still verifies.
    ...(register.definition === undefined ? {} : { definition: { file: register.definition.file, sha256: register.definition.sha256 } }),
    laws: register.laws.map((law) => ({
      law: law.law,
      link: law.link,
      includedInBaseText: perLanguage(held, (l) => law.includedInBaseText[l]),
      touches: law.touches.map((touch): Touch => {
        switch (touch.operation) {
          case "replace":
            return { operation: "replace", identity: touch.identity, addressAtTheTime: touch.addressAtTheTime };
          case "renumber":
            // A placement is signed only where the law gives one, so a register signed before placements existed still verifies.
            return {
              operation: "renumber",
              identity: touch.identity,
              addressAtTheTime: touch.addressAtTheTime,
              becomes: touch.becomes,
              ...(touch.after === undefined ? {} : { after: touch.after }),
            };
          case "add":
            return { operation: "add", identity: touch.identity, addressAtTheTime: touch.addressAtTheTime, after: touch.after };
        }
      }),
    })),
    identities: [...register.identities],
  };
  return `lex-workbench: the lawyer signs this amendment register\n${JSON.stringify(fixed)}\n`;
}

export type RegisterVerdict = { kind: "verified"; register: RegisterContents } | { kind: "problem"; problem: string };

/**
 * The body of law's register, if the lawyer signed it: it must verify against
 * the committed verification key, name this body of law, and be readable.
 * Whether it names the base text and agrees with its provisions is checked
 * by `checkAgainstBaseText`.
 */
export async function checkRegister(key: VerificationKeyOutcome, libraryDir: string, shortName: string): Promise<RegisterVerdict> {
  const file = named(shortName);
  if (key.kind === "problem") return { kind: "problem", problem: `The amendment register (${file}) cannot be checked. ${key.problem}` };
  const read = await readRegisterFile(libraryDir, shortName);
  if (read.kind === "missing") {
    return { kind: "problem", problem: `There is no amendment register (${file}). The lawyer creates and signs it on the definition's review page, ${reviewPageFor(shortName)} in the Reader.` };
  }
  if (read.kind === "problem") return read;
  const signed = parseSigned(read.value);
  if (typeof signed === "string") return { kind: "problem", problem: `The amendment register (${file}) could not be read: ${signed}` };
  if (!verifyStatement(key.key, statement(signed.register), signed.signature)) {
    return {
      kind: "problem",
      problem: `The amendment register (${file}) was not signed with the lawyer's passphrase: its signature does not verify against the verification key. If the lawyer added a law, they sign it again with: ${signCommandFor(shortName)}; otherwise on the definition's review page, ${reviewPageFor(shortName)} in the Reader.`,
    };
  }
  if (signed.register.bodyOfLaw !== shortName) {
    return { kind: "problem", problem: `The amendment register in ${file} is the register of ${signed.register.bodyOfLaw}, not of ${shortName}.` };
  }
  return { kind: "verified", register: signed.register };
}

/**
 * Whether a verified register speaks about this base text: it must name the
 * fingerprint of exactly the bytes the build read for that language. An older
 * base text the lawyer once signed therefore cannot be paired with a newer
 * register (ADR 0004).
 */
export function checkBaseTextNamed(register: RegisterContents, language: Language, file: string, sha256: string): string | undefined {
  const expected = register.baseTexts[language];
  if (expected === undefined) return `The amendment register (no. ${register.number}, signed on ${register.signedOn}) names no ${language} base text, so it does not speak about ${file}.`;
  if (expected.sha256 === sha256) return undefined;
  return `${file} is not the base text that the amendment register (no. ${register.number}, signed on ${register.signedOn}) names for ${language}. The register names the file with SHA-256 fingerprint ${expected.sha256}; this file's is ${sha256}.`;
}

/** Where the lawyer reviews a body of law's definition and base PDF and signs its register (ADR 0007, issue #90). */
export function reviewPageFor(shortName: string): string {
  return `/definition-review/${shortName}`;
}

/** What the lawyer is told to do when a register does not cover the definition: review it and sign again on the review page. */
function signAgainOnReviewPage(shortName: string): string {
  return `The lawyer reviews the definition and signs the register again on its review page, ${reviewPageFor(shortName)} in the Reader.`;
}

/**
 * Whether a verified register covers this definition: it must name the
 * fingerprint of exactly the bytes the build parsed (ADR 0007, issue #92). A
 * register that names no definition covers none, so a definition changed
 * since the lawyer signed serves no text until the lawyer signs again.
 */
export function checkDefinitionNamed(register: RegisterContents, file: string, sha256: string): string | undefined {
  const signed = `the amendment register (no. ${register.number}, signed on ${register.signedOn})`;
  if (register.definition === undefined) {
    return `${upperFirst(signed)} names no definition, so it does not cover ${file}, which says how the base text is split. ${signAgainOnReviewPage(register.bodyOfLaw)}`;
  }
  if (register.definition.sha256 === sha256) return undefined;
  return `${file} has changed since the lawyer signed ${signed}: the register names the definition with SHA-256 fingerprint ${register.definition.sha256}; this file's is ${sha256}. ${signAgainOnReviewPage(register.bodyOfLaw)}`;
}

function upperFirst(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The last register the lawyer signed, as its file still shows it: the
 * register on disk whose signature verifies once the laws entered since are
 * left out (a law is only ever added, after the others). The register command
 * signs only over the definition and base text this names (ADR 0007), so an
 * edit to the file's other fields, which anything on this computer can make,
 * cannot bring a new pair to the terminal (ADR 0004).
 */
export async function lastSignedRegister(key: VerificationKeyOutcome, libraryDir: string, shortName: string): Promise<RegisterVerdict> {
  const file = named(shortName);
  if (key.kind === "problem") return { kind: "problem", problem: `The amendment register (${file}) cannot be checked. ${key.problem}` };
  const read = await readRegisterFile(libraryDir, shortName);
  if (read.kind === "missing") return { kind: "problem", problem: `There is no signed amendment register (${file}) yet.` };
  if (read.kind === "problem") return read;
  const signed = parseSigned(read.value);
  if (typeof signed === "string") return { kind: "problem", problem: `The amendment register (${file}) could not be read as a signed register: ${signed}` };
  if (signed.register.bodyOfLaw !== shortName) {
    return { kind: "problem", problem: `The amendment register in ${file} is the register of ${signed.register.bodyOfLaw}, not of ${shortName}.` };
  }
  const { laws } = signed.register;
  for (let count = laws.length; count >= 0; count--) {
    const register = { ...signed.register, laws: laws.slice(0, count) };
    if (verifyStatement(key.key, statement(register), signed.signature)) return { kind: "verified", register };
  }
  return {
    kind: "problem",
    problem: `The last signing of the amendment register (${file}) cannot be found: its signature does not verify, even leaving out the laws entered last. Only laws added after the others keep it.`,
  };
}

/**
 * Whether the provisions found in a base text are the register's identity
 * history, read through the laws the register enters as included in that
 * language's base text, and the history itself can be followed (history.ts).
 * A difference no law explains fails the body of law (issue #1, "Addresses
 * and provision identity"). Returns each found address's identity, in the
 * order found, or what is wrong.
 */
export function readThroughHistory(
  register: Pick<RegisterContents, "bodyOfLaw" | "laws" | "identities">,
  language: Language,
  found: string[],
  source: string,
): { kind: "read"; identities: string[] } | { kind: "problem"; problem: string } {
  const problem = checkHistory(register);
  if (problem !== undefined) return { kind: "problem", problem };
  const expected = baseTextAddresses(register, language);
  if (typeof expected === "string") return { kind: "problem", problem: expected };
  const foundSet = new Set(found);
  // A provision the history does not expect is named by the identity it would take as a new provision of this base text.
  const notInHistory = found.filter((address) => !expected.has(address)).map((address) => `${address} from ${source}`);
  const notFound = [...expected].filter(([address]) => !foundSet.has(address)).map(([, identity]) => identity);
  if (notInHistory.length > 0 || notFound.length > 0) {
    const parts = [];
    if (notInHistory.length > 0) parts.push(`found but not in the history: ${notInHistory.join(", ")}`);
    if (notFound.length > 0) parts.push(`in the history but not found: ${notFound.join(", ")}`);
    return {
      kind: "problem",
      problem: `The provisions found in the base text differ from the identity history in the amendment register, and no law in the register explains it (${parts.join("; ")}).`,
    };
  }
  return { kind: "read", identities: found.map((address) => expected.get(address) ?? `${address} from ${source}`) };
}

/** What is on disk before signing: the laws, and what an earlier signing left, read only as far as the lawyer is shown it. */
export interface RegisterDraft {
  laws: RegisterLaw[];
  /** The number of the register on disk, whether or not it still verifies. */
  number?: number;
  /** The identity history on disk, kept for good once written. */
  identities?: string[];
  /** The definition the register on disk names, as one signed on the review page does (issue #90). */
  definition?: { file: string; sha256: string };
}

/** The register's file as it stands, to be signed: no file is a register with no laws yet. */
export async function readRegisterDraft(libraryDir: string, shortName: string, language: Language): Promise<{ kind: "draft"; draft: RegisterDraft } | { kind: "problem"; problem: string }> {
  const read = await readRegisterFile(libraryDir, shortName);
  if (read.kind === "missing") return { kind: "draft", draft: { laws: [] } };
  if (read.kind === "problem") return read;
  const value = read.value;
  if (!isObject(value)) return { kind: "problem", problem: `${named(shortName)} is not a JSON object.` };
  const laws = parseLaws(value.laws ?? [], [language]);
  if (typeof laws === "string") return { kind: "problem", problem: `${named(shortName)}: ${laws}` };
  const draft: RegisterDraft = { laws };
  if (value.definition !== undefined) {
    if (!isFileFingerprint(value.definition)) return { kind: "problem", problem: `${named(shortName)}: "definition" does not name the definition by its file and SHA-256 fingerprint.` };
    draft.definition = { file: value.definition.file, sha256: value.definition.sha256 };
  }
  if (value.number !== undefined) {
    if (!isCount(value.number)) return { kind: "problem", problem: `${named(shortName)}: "number" is not a whole number of 1 or more.` };
    draft.number = value.number;
  }
  if (value.identities !== undefined) {
    if (!isIdentityList(value.identities)) return { kind: "problem", problem: `${named(shortName)}: "identities" is not a list of provision identities.` };
    draft.identities = value.identities;
  }
  return { kind: "draft", draft };
}

/**
 * The register as it will be signed: the laws in its file as it now stands,
 * the base text's fingerprint, the identity history and the next number. The
 * register command and the review page (issue #88) both show it.
 */
/** A body of law's base text as a register is signed over it: its file and fingerprint, and the provisions found in it, in order, with the source that brought them in. */
export interface SplitBaseText {
  language: Language;
  file: string;
  sha256: string;
  addresses: string[];
  source: string;
}

export function registerToSign(draft: RegisterDraft, shortName: string, split: SplitBaseText, signedOn: string): RegisterContents {
  return {
    bodyOfLaw: shortName,
    number: (draft.number ?? 0) + 1,
    signedOn,
    baseTexts: perLanguage([split.language], () => ({ file: split.file, sha256: split.sha256 })),
    laws: draft.laws,
    // The identity history is kept for good once written (issue #1, "Addresses and provision identity").
    identities: draft.identities ?? split.addresses.map((address) => `${address} from ${split.source}`),
  };
}

/**
 * The fingerprint of a register as the review page shows it before signing:
 * everything signed but the day, so a page opened before midnight can still
 * sign after it. A register changed since the page was shown has another.
 */
export function shownFingerprintOf(register: RegisterContents): string {
  return createHash("sha256").update(statement({ ...register, signedOn: "" })).digest("hex");
}

/** A law in a register as the lawyer is shown it before signing: what it touches, then its link. */
export function describeLaw(law: RegisterLaw, language: Language): { touches: string; link: string } {
  const included = law.includedInBaseText[language] ? `in the ${language} base text` : `not in the ${language} base text`;
  return { touches: `${law.law}, ${included}: ${law.touches.map(describeTouch).join("; ")}`, link: law.link };
}

/** Signs the register with the signing key made from the passphrase, and writes it. A passphrase that does not unlock the key is refused. */
export async function signRegister(
  libraryDir: string,
  register: RegisterContents,
  passphrase: string,
): Promise<{ kind: "signed"; path: string } | { kind: "refused"; reason: string }> {
  const unlocked = await unlockSigningKey(libraryDir, passphrase);
  if (unlocked.kind === "refused") return unlocked;
  const path = registerFileOf(libraryDir, register.bodyOfLaw);
  const signature = signStatement(unlocked.signingKey, statement(register));
  await mkdir(join(libraryDir, REGISTERS_FOLDER), { recursive: true });
  await writeFile(path, JSON.stringify({ ...register, signature }, null, 2) + "\n");
  return { kind: "signed", path };
}

/** A touch as the lawyer reads it: "replaces rpc 9.3", "adds rpc 57.5 after rpc 57.4". */
export function describeTouch(touch: Touch): string {
  switch (touch.operation) {
    // Each names the provision identity the build acts on, beside the address.
    case "replace":
      return `replaces ${touch.addressAtTheTime} [${touch.identity}]`;
    case "renumber":
      return `renumbers ${touch.addressAtTheTime} [${touch.identity}] as ${touch.becomes}${touch.after === undefined ? "" : `, placed after [${touch.after}]`}`;
    case "add":
      return `adds ${touch.addressAtTheTime} [${touch.identity}] after [${touch.after}]`;
  }
}

async function readRegisterFile(
  libraryDir: string,
  shortName: string,
): Promise<{ kind: "value"; value: unknown } | { kind: "missing" } | { kind: "problem"; problem: string }> {
  let text: string;
  try {
    text = await readFile(registerFileOf(libraryDir, shortName), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { kind: "missing" };
    return { kind: "problem", problem: `The amendment register (${named(shortName)}) could not be read: ${error instanceof Error ? error.message : error}` };
  }
  try {
    return { kind: "value", value: JSON.parse(text) };
  } catch {
    return { kind: "problem", problem: `The amendment register (${named(shortName)}) could not be read: it is not JSON.` };
  }
}

/** A signed register's fields, or what is wrong with them. Anything on this computer may have written the file (ADR 0004). */
function parseSigned(value: unknown): { register: RegisterContents; signature: string } | string {
  if (!isObject(value)) return "it is not a JSON object.";
  const { bodyOfLaw, number, signedOn, baseTexts, definition, identities, signature } = value;
  // A register that could have shown the lawyer other words than it holds is never read as signed.
  for (const [field, held] of Object.entries({ bodyOfLaw, signedOn, baseTexts, definition, identities })) {
    const found = unshowableIn(held);
    if (found !== undefined) return `"${field}" has ${UNSHOWABLE_SAYS} (${found}).`;
  }
  if (typeof signature !== "string" || !/^[A-Za-z0-9+/]{86}==$/.test(signature)) return "it has no signature.";
  if (!isShortLine(bodyOfLaw, 40)) return `"bodyOfLaw" is not a short name.`;
  if (!isCount(number)) return `"number" is not a whole number of 1 or more.`;
  if (!isCalendarDate(signedOn)) return `"signedOn" is not a date written as 2026-11-28.`;
  if (!isObject(baseTexts)) return `"baseTexts" does not name a base text.`;
  const held = LANGUAGES.filter((language) => baseTexts[language] !== undefined);
  if (held.length !== 1) return `"baseTexts" does not name exactly one base text, in ${LANGUAGES.join(" or ")}.`;
  let texts: RegisterContents["baseTexts"];
  try {
    texts = perLanguage(held, (language) => {
      const text = baseTexts[language];
      if (!isFileFingerprint(text)) {
        throw new Unreadable(`"baseTexts" does not name the ${language} base text by its file and SHA-256 fingerprint.`);
      }
      return { file: text.file, sha256: text.sha256 };
    });
  } catch (error) {
    if (error instanceof Unreadable) return error.message;
    throw error;
  }
  if (definition !== undefined && !isFileFingerprint(definition)) return `"definition" does not name the definition by its file and SHA-256 fingerprint.`;
  if (!isIdentityList(identities)) return `"identities" is not a list of provision identities.`;
  const laws = parseLaws(value.laws, held);
  if (typeof laws === "string") return laws;
  const named = definition === undefined ? {} : { definition: { file: definition.file, sha256: definition.sha256 } };
  return { register: { bodyOfLaw, number, signedOn, baseTexts: texts, ...named, laws, identities }, signature };
}

function parseLaws(value: unknown, languages: readonly Language[]): RegisterLaw[] | string {
  if (!Array.isArray(value)) return `"laws" is not a list.`;
  const laws: RegisterLaw[] = [];
  const names = new Set<string>();
  for (const [i, law] of value.entries()) {
    const where = `law ${i + 1} in "laws"`;
    if (!isObject(law)) return `${where} is not an object.`;
    // Checked first: the register command prints each law before asking for the passphrase.
    const hiding = unshowableIn(law);
    if (hiding !== undefined) return `${where} has ${UNSHOWABLE_SAYS} (${hiding}).`;
    if (!isShortLine(law.law, 60)) return `${where} has no "law" of one short line.`;
    if (names.has(law.law)) return `${law.law} is entered twice.`;
    names.add(law.law);
    if (typeof law.link !== "string" || !/^https:\/\/[^\s"<>]+$/.test(law.link) || law.link.length > 500) return `${law.law} has no "link" starting https://.`;
    if (!isObject(law.includedInBaseText)) return `${law.law} does not say, in "includedInBaseText", whether each language's base text includes it.`;
    const says = law.includedInBaseText;
    const unsaid = languages.find((language) => typeof says[language] !== "boolean");
    if (unsaid !== undefined) return `${law.law} does not say, in "includedInBaseText", whether the ${unsaid} base text includes it.`;
    const included = perLanguage(languages, (language) => says[language] === true);
    if (!Array.isArray(law.touches) || law.touches.length === 0) return `${law.law} names no provision in "touches".`;
    const touches: Touch[] = [];
    for (const touch of law.touches) {
      if (!isObject(touch) || !isIdentity(touch.identity) || !isShortLine(touch.addressAtTheTime, 60)) {
        return `${law.law} has an entry in "touches" without an "identity" and an "addressAtTheTime".`;
      }
      const { identity, addressAtTheTime } = touch;
      if (touch.operation === "replace") touches.push({ operation: "replace", identity, addressAtTheTime });
      else if (touch.operation === "renumber" && isShortLine(touch.becomes, 60) && (touch.after === undefined || isIdentity(touch.after))) {
        touches.push({ operation: "renumber", identity, addressAtTheTime, becomes: touch.becomes, ...(touch.after === undefined ? {} : { after: touch.after }) });
      }
      else if (touch.operation === "add" && isIdentity(touch.after)) touches.push({ operation: "add", identity, addressAtTheTime, after: touch.after });
      else return `${law.law} has an entry in "touches" whose operation is not "replace", "renumber" with "becomes" (and perhaps "after"), or "add" with "after".`;
    }
    laws.push({ law: law.law, link: law.link, includedInBaseText: included, touches });
  }
  return laws;
}

class Unreadable extends Error {}

function isFileFingerprint(value: unknown): value is { file: string; sha256: string } {
  return isObject(value) && isShortLine(value.file, 200) && typeof value.sha256 === "string" && /^[0-9a-f]{64}$/.test(value.sha256);
}

function isIdentity(value: unknown): value is string {
  return isShortLine(value, 120) && /^\S+ \S+ from \S+$/.test(value);
}

function isIdentityList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isIdentity) && new Set(value).size === value.length;
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 1_000_000;
}

function isShortLine(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= max && !/[\r\n]/.test(value);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
