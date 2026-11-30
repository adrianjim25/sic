// What the review page for a definition shows (issue #88, ADR 0007): the trial
// build of one body of law, run again each time the page is opened and never
// read from its report file, with the fingerprints of the definition and the
// base PDF it was made from and the amendment register as it will be signed.
//
// The page is offered for a body of law whose definition or base PDF is new,
// or differs from the one its signed amendment register names: an unchanged
// definition over a new base PDF can set aside different lines, so the pair is
// what is reviewed. No register names a definition yet, so for now every body
// of law's definition counts as not yet named, and the page is offered for
// every one.
//
// It writes nothing. Pages of the base PDF are rendered on request only from
// bytes that still have the fingerprint the page showed and that the lawyer
// signed (ADR 0004).

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import { addressesOf, BODIES_FOLDER } from "./build.ts";
import { calendarDate } from "./calendar.ts";
import { nameKey } from "./cross-references.ts";
import { readDefinition } from "./definition-file.ts";
import { readVerificationKey } from "./keys.ts";
import type { RegisterContents } from "./register.ts";
import { checkBaseTextNamed, checkRegister, readRegisterDraft, readThroughHistory, registerToSign } from "./register.ts";
import { pagesOf } from "./review.ts";
import { checkSignedBaseText, sha256Of } from "./signed-base-text.ts";
import type { TrialBuild } from "./trial.ts";
import { isShortName, trialBuild } from "./trial.ts";

/** The amendment register as it will be signed, or why it cannot be shown yet. */
export type RegisterToSign = { kind: "to sign"; register: RegisterContents; language: "es"; problem?: string } | { kind: "problem"; problem: string };

export interface DefinitionUnderReview {
  shortName: string;
  /** Why the page is offered: the definition, the base PDF, or both, are new or differ from the ones the signed register names. */
  offeredBecause: string[];
  trial: TrialBuild;
  /** The fingerprint of the definition file's bytes the trial build parsed, when it could be read. */
  definitionSha256?: string;
  /** The base text the trial build read, with the fingerprint the lawyer signed, and whether it is a PDF whose pages can be shown. */
  baseText?: { file: string; sha256: string; signedOn: string; isPdf: boolean };
  register: RegisterToSign;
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
  // Until registers name a definition, every body of law's definition counts as not yet named.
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
  const baseText = report && signed ? { file: report.file, sha256: signed.sha256, signedOn: signed.signedOn, isPdf: report.file.toLowerCase().endsWith(".pdf") } : undefined;

  const offeredBecause = ["No signed amendment register names its definition: registers do not name a definition yet."];
  const verdict = await checkRegister(await readVerificationKey(libraryDir), libraryDir, shortName);
  if (verdict.kind === "problem") offeredBecause.push(`No signed amendment register names its base text. ${verdict.problem}`);
  else if (baseText) {
    const differs = checkBaseTextNamed(verdict.register, "es", baseText.file, baseText.sha256);
    if (differs !== undefined) offeredBecause.push(`Its base text is new. ${differs}`);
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
      outside: [...counts.values()],
    },
  };
}

/** The register as the register command would sign it today, from its file as it stands and the trial build's provisions. */
async function registerAsSigned(libraryDir: string, trial: TrialBuild, baseText: DefinitionUnderReview["baseText"]): Promise<RegisterToSign> {
  const body = trial.body;
  if (!body || !baseText) return { kind: "problem", problem: "The register is shown once the trial build passes: it holds the provisions the split finds." };
  const read = await readRegisterDraft(libraryDir, trial.shortName);
  if (read.kind === "problem") return read;
  const language = body.baseText.language;
  const addresses = addressesOf(body);
  const source = body.provisions[0]?.identity.source ?? "";
  const register = registerToSign(read.draft, trial.shortName, { language, file: baseText.file, sha256: baseText.sha256, addresses, source }, calendarDate(new Date()));
  // The register command refuses a register whose identity history the provisions found do not follow.
  const history = readThroughHistory(register, language, addresses, source);
  return { kind: "to sign", register, language, ...(history.kind === "problem" ? { problem: history.problem } : {}) };
}

/**
 * A body of law's base PDF, as bytes that still have the fingerprint the
 * review page showed and that verify against the lawyer's signature; or why
 * there are none. The page check reads only these (issue #89).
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
