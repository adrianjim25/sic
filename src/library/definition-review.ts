// What the review page for a definition shows (issue #88, ADR 0007): the trial
// build of one body of law, run again each time the page is opened and never
// read from its report file, with the fingerprints of the definition and the
// base PDF it was made from and the amendment register as it will be signed.
//
// The page is offered for a body of law whose definition or base PDF is new,
// or differs from the one its signed amendment register names: an unchanged
// definition over a new base PDF can set aside different lines, so the pair is
// what is reviewed. It stays offered for every body of law, so a register can
// always be signed again on it: the build serves no text of a body of law
// whose register does not name its definition (issue #92), and the register
// command signs only over the pair the last signing names.
//
// Reading it writes nothing. Pages of the base PDF are rendered on request
// only from bytes that still have the fingerprint the page showed and that
// the lawyer signed (ADR 0004), or that have no signature yet. The lawyer
// signs the register on the page (issue #90) only over the definition and
// base PDF it showed, and a base PDF not signed yet by the same passphrase
// entry, first (issue #192).

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { addressesOf, BODIES_FOLDER } from "./build.ts";
import { calendarDate } from "./calendar.ts";
import { nameKey } from "./cross-references.ts";
import { DEFINITION_FILE, readDefinition } from "./definition-file.ts";
import { readVerificationKey } from "./keys.ts";
import type { Language, RegisterContents } from "./register.ts";
import { checkBaseTextNamed, checkRegister, readRegisterDraft, registerFileHeld, readThroughHistory, registerToSign, shownFingerprintOf } from "./register.ts";
import { pagesSetAsideWhole, type PagesSetAsideWhole } from "./page-check.ts";
import { pagesOf } from "./review.ts";
import { checkSignedBaseText, hasSignatureFile, sha256Of } from "./signed-base-text.ts";
import type { TrialBuild } from "./trial.ts";
import { isShortName } from "./review.ts";
import { trialBuild } from "./trial.ts";

/** The amendment register as it will be signed, or why it cannot be shown yet. */
export type RegisterToSign =
  | {
      kind: "to sign";
      register: RegisterContents;
      language: Language;
      /** The register as shown, without the day: the page sends it back, and a register changed since is not signed. */
      fingerprint: string;
      problem?: string;
    }
  | { kind: "problem"; problem: string };

export interface DefinitionUnderReview {
  shortName: string;
  /** Why the page is offered: the definition, the base PDF, or both, are new or differ from the ones the signed register names. */
  offeredBecause: string[];
  trial: TrialBuild;
  /** The fingerprint of the definition file's bytes the trial build parsed, when it could be read. */
  definitionSha256?: string;
  /**
   * The base text the trial build read, by the fingerprint of its bytes, and whether it is a PDF whose pages can be
   * shown. `signedOn` is the day the lawyer signed that fingerprint; without it, the base text has no signature file
   * yet, and is signed on this page with the register (issue #192).
   */
  baseText?: { file: string; sha256: string; signedOn?: string; isPdf: boolean; language: Language };
  register: RegisterToSign;
  /** Whether a signed amendment register of this body of law verifies, whatever it names. */
  registerSigned: boolean;
  /**
   * Whether the body of law has an amendment register file at all, signed, edited or not. Only one with none has never
   * been turned on, and only its unsigned base PDF is signed with the first register by one entry (issue #192).
   */
  registerHeld: boolean;
  /** The references to bodies of law the Library does not hold, counted by body of law, in the order first named. */
  outside: { body: string; count: number }[];
}

/** The bodies of law the review page is offered for, by short name, in a fixed order. */
export async function bodiesToReview(libraryDir: string): Promise<string[]> {
  let entries;
  try {
    entries = await readdir(join(libraryDir, BODIES_FOLDER), { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
  // Every body of law is offered, so a register can always be signed again here.
  return entries
    .filter((entry) => entry.isDirectory() && isShortName(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** Runs the trial build of one body of law and gathers what its review page shows, or says it is not offered. */
export async function readForDefinitionReview(libraryDir: string, shortName: string): Promise<{ kind: "review"; review: DefinitionUnderReview } | { kind: "not offered" }> {
  if (!(await bodiesToReview(libraryDir)).includes(shortName)) return { kind: "not offered" };
  const trial = await trialBuild(libraryDir, shortName);
  const report = trial.report;
  const signed = report?.signed;
  const sha256 = signed?.sha256 ?? report?.unsigned?.sha256;
  const baseText =
    report && sha256 !== undefined && report.language
      ? { file: report.file, sha256, ...(signed ? { signedOn: signed.signedOn } : {}), isPdf: report.file.toLowerCase().endsWith(".pdf"), language: report.language }
      : undefined;

  const offeredBecause: string[] = [];
  const verdict = await checkRegister(await readVerificationKey(libraryDir), libraryDir, shortName);
  if (verdict.kind === "problem") offeredBecause.push(`No signed amendment register names its definition or its base text. ${verdict.problem}`);
  else {
    const differs = baseText ? checkBaseTextNamed(verdict.register, baseText.language, baseText.file, baseText.sha256) : undefined;
    if (!baseText) offeredBecause.push("Its base text could not be read, so it was not compared with the one its signed amendment register names.");
    if (differs !== undefined) offeredBecause.push(`Its base text is new. ${differs}`);
    // Said only once both were compared: a trial build that could not read them compared nothing.
    if (offeredBecause.length === 0 && baseText) {
      offeredBecause.push("Its base text is the one its signed amendment register names. Its register can be signed again here.");
    }
  }

  const counts = new Map<string, { body: string; count: number }>();
  for (const { body } of report?.crossReferences?.outside ?? []) {
    // The same body named with other capitals or spacing is the same body, as cross-references compare names.
    const key = nameKey(body);
    const counted = counts.get(key) ?? { body, count: 0 };
    counted.count++;
    counts.set(key, counted);
  }

  return {
    kind: "review",
    review: {
      shortName,
      offeredBecause,
      trial,
      ...(report?.definitionSha256 !== undefined ? { definitionSha256: report.definitionSha256 } : {}),
      ...(baseText ? { baseText } : {}),
      register: await registerAsSigned(libraryDir, trial, baseText),
      registerSigned: verdict.kind === "verified",
      registerHeld: await registerFileHeld(libraryDir, shortName),
      outside: [...counts.values()],
    },
  };
}

/** The register as the register command would sign it today, from its file as it stands and the trial build's provisions. */
async function registerAsSigned(libraryDir: string, trial: TrialBuild, baseText: DefinitionUnderReview["baseText"]): Promise<RegisterToSign> {
  const body = trial.body;
  if (!body || !baseText) return { kind: "problem", problem: "The register is shown once the trial build passes: it holds the provisions the split finds." };
  const language = body.baseText.language;
  const read = await readRegisterDraft(libraryDir, trial.shortName, language);
  if (read.kind === "problem") return read;
  const addresses = addressesOf(body);
  const source = body.provisions[0]?.identity.source ?? "";
  const register = registerToSign(read.draft, trial.shortName, { language, file: baseText.file, sha256: baseText.sha256, addresses, source }, calendarDate(new Date()));
  // The register command refuses a register whose identity history the provisions found do not follow.
  const history = readThroughHistory(register, language, addresses, source);
  return { kind: "to sign", register, language, fingerprint: shownFingerprintOf(register), ...(history.kind === "problem" ? { problem: history.problem } : {}) };
}

/** What the review page showed and sends back when the lawyer signs: the base PDF's fingerprint, and the register's. */
export interface ShownForSigning {
  baseText: string;
  register: string;
}

/**
 * The register to sign on the review page (issue #90), with the definition's
 * fingerprint in it; or why nothing may be signed. The trial build is run
 * again now: the register is signed only if the base text it read still has
 * the fingerprint the page showed, and it passed. The definition may have
 * changed: it is recorded as it is now, and not signed for (ADR 0009). What is
 * signed names the fingerprints of exactly the bytes that trial build read,
 * whatever is on disk by the time the signature is written. Whether the page
 * check has finished, and every flagged page is compared, is the caller's to
 * check: it holds the page checks. It is given the pages that trial build sets
 * aside whole, which the page check asks nothing of (issue #195).
 */
export async function registerToSignFromReview(
  libraryDir: string,
  shortName: string,
  shown: ShownForSigning,
): Promise<{ kind: "to sign"; register: RegisterContents; isPdf: boolean; setAsideWhole: PagesSetAsideWhole[]; unsignedPdf?: string } | { kind: "not offered" } | { kind: "refused"; why: string }> {
  const read = await readForDefinitionReview(libraryDir, shortName);
  if (read.kind === "not offered") return read;
  const { review } = read;
  // A failed trial build may not have read the base text, so it is named first: nothing is signed either way.
  if (!review.trial.passed) return { kind: "refused", why: "The trial build failed, so the register cannot be signed. Correct the definition, then open the review page again." };
  // The definition is not signed for (ADR 0009): a definition changed since the page was shown is not refused. Its fingerprint is recorded as of now.
  if (review.definitionSha256 === undefined || review.baseText === undefined || review.baseText.sha256 !== shown.baseText) {
    return { kind: "refused", why: "The base PDF has changed since the review page showed it. Open the review page again and review it before signing." };
  }
  // shortcut: only a body of law not yet turned on; a newer compilation of one in force waits for its own review of what changes (issue #192, slice 5).
  if (review.baseText.signedOn === undefined && review.registerHeld) return { kind: "refused", why: "This body of law is already turned on, so a base PDF not signed yet is not signed here: replacing its base PDF is not supported yet." };
  const toSign = review.register;
  if (toSign.kind === "problem") return { kind: "refused", why: toSign.problem };
  if (toSign.problem !== undefined) return { kind: "refused", why: toSign.problem };
  if (toSign.fingerprint !== shown.register) {
    return { kind: "refused", why: "The amendment register has changed since the review page showed it. Open the review page again and read it before signing." };
  }
  const register = { ...toSign.register, definition: { file: DEFINITION_FILE, sha256: review.definitionSha256 } };
  // The pages this very trial build sets aside whole, which the page check asks nothing of (issue #195).
  const setAsideWhole = pagesSetAsideWhole(review.trial.report?.setAside ?? []);
  if (review.baseText.signedOn !== undefined) return { kind: "to sign", register, isPdf: review.baseText.isPdf, setAsideWhole };
  // A base PDF with no signature yet is signed first, by the fingerprint the page showed (issue #192).
  const unsignedPdf = review.trial.report?.pdf?.path;
  if (unsignedPdf === undefined) return { kind: "refused", why: "The base text is not a PDF and is not signed. Sign it at the terminal with npm run passphrase -- sign, then open the review page again." };
  return { kind: "to sign", register, isPdf: true, setAsideWhole, unsignedPdf };
}

/**
 * A body of law's base PDF, as bytes that still have the fingerprint the
 * review page showed and that verify against the lawyer's signature, or that
 * have no signature file yet (issue #192); or why there are none. The page
 * check reads only these (issue #89).
 */
export async function verifiedBasePdf(libraryDir: string, shortName: string, sha256: string): Promise<{ kind: "pdf"; bytes: Buffer } | { kind: "none"; why: string }> {
  if (!(await bodiesToReview(libraryDir)).includes(shortName)) return { kind: "none", why: "No such body of law." };
  const dir = join(libraryDir, BODIES_FOLDER, shortName);
  const read = await readDefinition(dir);
  if (read.kind === "refused" || !read.definition.baseText.file.toLowerCase().endsWith(".pdf")) return { kind: "none", why: "Its base text is not a PDF." };
  const path = join(dir, read.definition.baseText.file);
  let bytes: Buffer;
  try {
    bytes = await readFile(path);
  } catch {
    return { kind: "none", why: "Its base PDF could not be read." };
  }
  if (sha256Of(bytes) !== sha256) return { kind: "none", why: "The base PDF has changed since the review page was shown. Open the review page again." };
  // Not signed yet: the lawyer compares these very bytes before signing their fingerprint here. A signature file that is there must verify.
  if (!(await hasSignatureFile(path))) return { kind: "pdf", bytes };
  const verdict = await checkSignedBaseText(await readVerificationKey(libraryDir), path, bytes);
  if (verdict.kind === "problem") return { kind: "none", why: verdict.problem };
  return { kind: "pdf", bytes };
}

/** One page of a body of law's base PDF, from bytes verified as verifiedBasePdf verifies them; or why none is shown. */
export async function basePdfPage(libraryDir: string, shortName: string, sha256: string, page: number): Promise<{ kind: "pdf"; bytes: Buffer } | { kind: "none"; why: string }> {
  const read = await verifiedBasePdf(libraryDir, shortName, sha256);
  if (read.kind === "none") return read;
  if (page > (await pagesOf(read.bytes))) return { kind: "none", why: "No such page of the base PDF." };
  return read;
}
