// Amendment records and the approval gate (ADR 0002; issue #1, "The approval
// gate"; issue #12). An amendment record holds one law: its number, the day it
// was approved, its effective-date clause, a link to its PDF on SUTRA, the
// fingerprint of the scan its wording was read from, and for each provision it
// touches the operation and the transcribed wording. A record starts as a
// draft: the build never puts a draft's wording into the Library.
//
// Records live at <library>/amendments/<short name>/<name>.json, with the
// scan beside them. The lawyer approves a record on the Reader's review page
// or with `npm run passphrase -- approve <record>`, which writes <record>.approval.json:
// one approval for each operation, holding the day and a fingerprint of
// exactly what was approved, signed with the passphrase.
//
// The fingerprint is taken over one fixed form: the body of law, the amending
// law, its PDF's link and the scan's fingerprint; the identity of every
// provision the operation touches; the complete operation; the language of the
// wording; how it was transcribed; and the wording. An approval therefore
// cannot be moved to another provision, another law, another language or
// other wording, and any edit to a draft withdraws it. A field the form does
// not hold is never read by the build.
//
// Beside a record there may be a second, independent draft of
// the same wording, <record>.second-draft.json, such as an OCR draft beside a
// model's: the review page marks where the two differ, to direct the lawyer's
// attention. The build never reads it, and what is approved is always the
// record's own wording.
//
// Only replaced wording is applied so far; adding and renumbering come with
// issue #15.

import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { formatIdentity } from "./address.ts";
import type { BuiltBodyOfLaw, NumberedText, Paragraph } from "./build.ts";
import { calendarDate, isCalendarDate } from "./calendar.ts";
import type { VerificationKeyOutcome } from "./keys.ts";
import { readVerificationKey, signStatement, unlockSigningKey, verifyStatement } from "./keys.ts";
import type { RegisterContents } from "./register.ts";
import { isObject } from "./record.ts";
import { UNSHOWABLE_SAYS, unshowableIn } from "./showable.ts";
import { sha256Of } from "./signed-base-text.ts";

export const AMENDMENTS_FOLDER = "amendments";

/** The languages an amendment's wording can be in: the governing Spanish, or an English translation (ADR 0006). */
export type WordingLanguage = "es" | "en";
const WORDING_LANGUAGES: readonly WordingLanguage[] = ["es", "en"];

/** How the wording was transcribed from the law's scan. */
export type Transcription = "typed" | "OCR draft" | "model draft";
const TRANSCRIPTIONS: readonly Transcription[] = ["typed", "OCR draft", "model draft"];

/** A provision's new wording, as the lawyer reads it against the scan. */
export interface ReplaceOperation {
  operation: "replace";
  identity: string;
  language: WordingLanguage;
  transcribedBy: Transcription;
  wording: Paragraph[];
}

export interface AmendmentRecord {
  bodyOfLaw: string;
  /** The law as it is cited: "Ley 22-2026". */
  law: string;
  /** The day the law was approved. */
  lawApprovedOn: string;
  /** The law's effective-date clause, as enacted. */
  effectiveDate: string;
  /** A link to the law's PDF on SUTRA. */
  pdf: string;
  /** The scan the wording was read from, beside the record. */
  scan: { file: string; sha256: string };
  operations: ReplaceOperation[];
}

/** One approval, as <record>.approval.json holds it. The law, identity and language name it in reports; the fingerprint is what counts. */
interface Approval {
  law: string;
  identity: string;
  language: WordingLanguage;
  fingerprint: string;
  approvedOn: string;
  signature: string;
}

/** An operation the build applied: what a hand-applied provision's text status shows. */
export interface AppliedOperation {
  law: string;
  identity: string;
  language: WordingLanguage;
  /** The link to the law's PDF on SUTRA. */
  pdf: string;
  transcribedBy: Transcription;
  /** The day the lawyer approved the wording against the scan. */
  approvedOn: string;
}

/** What the build did with a body of law's amendment records. */
export interface AmendmentsReport {
  applied: AppliedOperation[];
  /** Operations with no approval yet, which the build left out of the Library: "Ley 3-2026 for huertos 6 [...] (es)". */
  drafts: string[];
  /** Each record, operation or approval the build could not use, and why. */
  problems: string[];
}

export function approvalFileOf(recordPath: string): string {
  return `${recordPath}.approval.json`;
}

export function secondDraftFileOf(recordPath: string): string {
  return `${recordPath}.second-draft.json`;
}

/** The amendment records in a body of law's amendments folder, by file name, in a fixed order. The approvals and second drafts beside them are not records. */
export async function recordFilesIn(folder: string): Promise<string[]> {
  return (await readdir(folder, { withFileTypes: true }))
    .filter((e) => e.isFile() && e.name.endsWith(".json") && !e.name.endsWith(".approval.json") && !e.name.endsWith(".second-draft.json"))
    .map((e) => e.name)
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/** One operation of a second draft: the same provision and language as one in the record, transcribed apart from it. */
export interface SecondDraftOperation {
  identity: string;
  language: WordingLanguage;
  transcribedBy: Transcription;
  wording: Paragraph[];
}

/** The second draft beside a record, if there is one. Anything on this computer may have written it. */
export async function readSecondDraft(
  recordPath: string,
): Promise<{ kind: "none" } | { kind: "draft"; operations: SecondDraftOperation[] } | { kind: "problem"; problem: string }> {
  let value: unknown;
  try {
    value = JSON.parse(await readFile(secondDraftFileOf(recordPath), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { kind: "none" };
    return { kind: "problem", problem: error instanceof SyntaxError ? "it is not JSON." : `${error instanceof Error ? error.message : error}` };
  }
  // Shown on the same page as the record, so it may not hold what the record may not.
  const found = unshowableIn(value);
  if (found !== undefined) return { kind: "problem", problem: `it has ${UNSHOWABLE_SAYS} (${found}).` };
  if (!isObject(value) || !Array.isArray(value.operations)) return { kind: "problem", problem: `it has no list of "operations".` };
  const operations: SecondDraftOperation[] = [];
  for (const [i, operation] of value.operations.entries()) {
    const where = `operation ${i + 1} in "operations"`;
    if (!isObject(operation)) return { kind: "problem", problem: `${where} is not an object.` };
    const { identity, language, transcribedBy, wording } = operation;
    if (!isShortLine(identity, 120)) return { kind: "problem", problem: `${where} has no provision "identity".` };
    if (!WORDING_LANGUAGES.includes(language as WordingLanguage)) return { kind: "problem", problem: `${where} has no "language" of ${WORDING_LANGUAGES.join(" or ")}.` };
    if (!TRANSCRIPTIONS.includes(transcribedBy as Transcription)) return { kind: "problem", problem: `${where} does not say in "transcribedBy" whether it was ${TRANSCRIPTIONS.join(", ")}.` };
    const paragraphs = parseWording(wording);
    if (paragraphs === undefined) return { kind: "problem", problem: `${where} has no "wording": a list of paragraphs, each with "words" and a "depth".` };
    operations.push({ identity, language: language as WordingLanguage, transcribedBy: transcribedBy as Transcription, wording: paragraphs });
  }
  return { kind: "draft", operations };
}

/**
 * The day each operation of a record was approved, by its fingerprint as the
 * record now stands, for every approval beside it that verifies against the
 * committed verification key; and why any approval beside it could not be used.
 */
export async function approvalsOf(
  libraryDir: string,
  recordPath: string,
  record: AmendmentRecord,
): Promise<{ approvedOn: Map<string, string>; problems: string[] }> {
  const approvals = await readApprovals(approvalFileOf(recordPath), await readVerificationKey(libraryDir), record.bodyOfLaw);
  const approved = new Map<string, string>();
  if (approvals.kind === "problem") return { approvedOn: approved, problems: [`The approvals beside the record could not be used: ${approvals.problem}`] };
  const problems = approvals.setAside.map((set) =>
    set.why === "unreadable"
      ? `Approval ${set.number} beside the record could not be read as an approval.`
      : `Approval ${set.number} beside the record was not made with the lawyer's passphrase: its signature does not verify against the verification key.`,
  );
  for (const operation of record.operations) {
    const fingerprint = fingerprintOf(record, operation);
    const approval = approvals.verified.find((a) => a.fingerprint === fingerprint);
    if (approval) approved.set(fingerprint, approval.approvedOn);
  }
  return { approvedOn: approved, problems };
}

/** The command that approves a record. */
export function approveCommandFor(libraryDir: string, recordPath: string): string {
  return `npm run passphrase -- approve ${relative(join(libraryDir, ".."), recordPath)}`;
}

/** The fingerprint of exactly what the lawyer approves for one operation. */
export function fingerprintOf(record: AmendmentRecord, operation: ReplaceOperation): string {
  const form = {
    bodyOfLaw: record.bodyOfLaw,
    law: record.law,
    pdf: record.pdf,
    scanSha256: record.scan.sha256,
    identities: [operation.identity],
    operation: { operation: "replace", identity: operation.identity },
    language: operation.language,
    transcribedBy: operation.transcribedBy,
    wording: operation.wording.map((p) => (p.inciso === undefined ? { depth: p.depth, words: p.words } : { inciso: p.inciso, depth: p.depth, words: p.words })),
  };
  return createHash("sha256").update(`lex-workbench: an amendment operation\n${JSON.stringify(form)}\n`, "utf8").digest("hex");
}

/** What the lawyer signs for one approval, under words that say what is signed. */
function statement(bodyOfLaw: string, approval: Omit<Approval, "signature">): string {
  const fixed = {
    bodyOfLaw,
    law: approval.law,
    identity: approval.identity,
    language: approval.language,
    fingerprint: approval.fingerprint,
    approvedOn: approval.approvedOn,
  };
  return `lex-workbench: the lawyer approves this wording against the law's scan\n${JSON.stringify(fixed)}\n`;
}

/** An operation as the lawyer reads it in a report: "Ley 3-2026 for huertos 6 from compilacion-2025 (es)". */
function named(law: string, identity: string, language: string): string {
  return `${law} for ${identity} (${language})`;
}

/** Reads an amendment record, or says what is wrong with it. Anything on this computer may have written it (ADR 0004). */
export async function readAmendmentRecord(path: string): Promise<{ kind: "record"; record: AmendmentRecord; skipped: string[] } | { kind: "problem"; problem: string }> {
  let value: unknown;
  try {
    value = JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    const why = error instanceof SyntaxError ? "it is not JSON." : `${error instanceof Error ? error.message : error}`;
    return { kind: "problem", problem: why };
  }
  const parsed = parseRecord(value);
  return typeof parsed === "string" ? { kind: "problem", problem: parsed } : { kind: "record", ...parsed };
}

/**
 * Signs an approval of every operation in a record, with the signing key made
 * from the passphrase, and writes them beside the record. A passphrase that
 * does not unlock the key is refused, and so is a record whose scan is not
 * the file it names: the lawyer approves against the scan that is there.
 */
export async function approveRecord(
  libraryDir: string,
  recordPath: string,
  record: AmendmentRecord,
  passphrase: string,
  { now = new Date() }: { now?: Date } = {},
): Promise<{ kind: "approved"; path: string } | { kind: "refused"; reason: string }> {
  const unlocked = await unlockSigningKey(libraryDir, passphrase);
  if (unlocked.kind === "refused") return unlocked;
  const approvedOn = calendarDate(now);
  const approvals: Approval[] = record.operations.map((operation) => {
    const approval = { law: record.law, identity: operation.identity, language: operation.language, fingerprint: fingerprintOf(record, operation), approvedOn };
    return { ...approval, signature: signStatement(unlocked.signingKey, statement(record.bodyOfLaw, approval)) };
  });
  const path = approvalFileOf(recordPath);
  await writeFile(path, JSON.stringify({ approvals }, null, 2) + "\n");
  return { kind: "approved", path };
}

/** The scan's fingerprint, if the file beside the record can be read. */
export async function scanFingerprintOf(recordPath: string, record: AmendmentRecord): Promise<string | undefined> {
  const scan = await scanOf(recordPath, record);
  return scan === undefined ? undefined : sha256Of(scan);
}

/** The bytes of the scan beside a record, if the file can be read. */
export async function scanOf(recordPath: string, record: AmendmentRecord): Promise<Buffer | undefined> {
  try {
    return await readFile(join(recordPath, "..", record.scan.file));
  } catch {
    return undefined;
  }
}

/**
 * Applies a body of law's approved amendments to it. An operation is applied
 * only when the law is in the verified register as not in that language's
 * base text, the register enters the operation, and an approval in the
 * record's approval file verifies against the committed verification key and
 * carries the fingerprint of the operation as it now stands. Everything else
 * is left out, and reported.
 */
export async function applyAmendments(
  libraryDir: string,
  key: VerificationKeyOutcome,
  body: BuiltBodyOfLaw,
  register: RegisterContents,
): Promise<{ body: BuiltBodyOfLaw; amendments: AmendmentsReport }> {
  const amendments: AmendmentsReport = { applied: [], drafts: [], problems: [] };
  const folder = join(libraryDir, AMENDMENTS_FOLDER, body.shortName);
  let files: string[];
  try {
    files = await recordFilesIn(folder);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { body, amendments };
    amendments.problems.push(`The amendments folder (${AMENDMENTS_FOLDER}/${body.shortName}) could not be read: ${error instanceof Error ? error.message : error}`);
    return { body, amendments };
  }

  const records: { path: string; shown: string; record: AmendmentRecord }[] = [];
  for (const file of files) {
    const path = join(folder, file);
    const shown = `${AMENDMENTS_FOLDER}/${body.shortName}/${file}`;
    const read = await readAmendmentRecord(path);
    if (read.kind === "problem") {
      amendments.problems.push(`The amendment record ${shown} could not be read, and nothing in it is applied: ${read.problem}`);
      continue;
    }
    for (const skip of read.skipped) amendments.problems.push(`${shown}: ${skip}`);
    if (read.record.bodyOfLaw !== body.shortName) {
      amendments.problems.push(`The amendment record ${shown} is a record for ${read.record.bodyOfLaw}, not for ${body.shortName}; nothing in it is applied.`);
      continue;
    }
    if ((await scanFingerprintOf(path, read.record)) !== read.record.scan.sha256) {
      amendments.problems.push(
        `The scan beside ${shown}, ${read.record.scan.file}, is not the scan the record names (SHA-256 ${read.record.scan.sha256}), so the wording cannot be read against it here.`,
      );
    }
    records.push({ path, shown, record: read.record });
  }

  // The operation applied to each provision identity, in each language, in the register's order of laws.
  const replaced = new Map<string, Paragraph[]>();
  const lawOrder = new Map(register.laws.map((law, i) => [law.law, i]));
  records.sort((a, b) => (lawOrder.get(a.record.law) ?? 0) - (lawOrder.get(b.record.law) ?? 0));
  for (const { path, shown, record } of records) {
    if (records.filter((r) => r.record.law === record.law).length > 1) {
      amendments.problems.push(`${record.law} has more than one amendment record (${shown} is one); none of them is applied.`);
      continue;
    }
    const entered = register.laws.find((law) => law.law === record.law);
    if (entered === undefined) {
      amendments.problems.push(
        `${record.law} (${shown}) is not in the amendment register (no. ${register.number}, signed on ${register.signedOn}), so it is not applied. The lawyer enters it in registers/${body.shortName}.json and signs the register again.`,
      );
      continue;
    }
    const approvals = await readApprovals(approvalFileOf(path), key, record.bodyOfLaw);
    const shownApprovals = `${shown}.approval.json`;
    if (approvals.kind === "problem") amendments.problems.push(`The approvals of ${record.law} (${shownApprovals}) could not be used: ${approvals.problem}`);
    const verified = approvals.kind === "approvals" ? approvals.verified : [];
    for (const set of approvals.kind === "approvals" ? approvals.setAside : []) {
      amendments.problems.push(
        set.why === "unreadable"
          ? `Approval ${set.number} in ${shownApprovals} could not be read as an approval, and nothing is applied on it.`
          : `An approval in ${shownApprovals} was not made with the lawyer's passphrase: its signature does not verify against the verification key. Nothing is applied on it.`,
      );
    }
    const used = new Set<Approval>();

    for (const operation of record.operations) {
      const name = named(record.law, operation.identity, operation.language);
      const fingerprint = fingerprintOf(record, operation);
      const approval = verified.find((a) => a.fingerprint === fingerprint);
      if (approval) used.add(approval);
      if (operation.language !== body.baseText.language) {
        amendments.problems.push(`${name} (${shown}) is wording in ${operation.language}, and the Library holds no ${operation.language} text of ${body.shortName}; it is not applied.`);
        continue;
      }
      if (entered.includedInBaseText[body.baseText.language]) {
        amendments.problems.push(`The register enters ${record.law} as already in the ${body.baseText.language} base text, so ${name} (${shown}) is not applied.`);
        continue;
      }
      if (!entered.touches.some((touch) => touch.operation === "replace" && touch.identity === operation.identity)) {
        amendments.problems.push(`${name} (${shown}) replaces wording the amendment register does not enter ${record.law} as replacing, so it is not applied.`);
        continue;
      }
      const target = findNumbered(body, operation.identity);
      if (target === undefined) {
        amendments.problems.push(`${name} (${shown}) names a provision the Library does not hold, so it is not applied.`);
        continue;
      }
      if (approval === undefined) {
        amendments.drafts.push(name);
        continue;
      }
      // A later law's wording replaces an earlier one's: records are taken in the register's order.
      replaced.set(`${operation.identity} ${operation.language}`, operation.wording.map(asServed));
      amendments.applied.push({
        law: record.law,
        identity: operation.identity,
        language: operation.language,
        pdf: record.pdf,
        transcribedBy: operation.transcribedBy,
        approvedOn: approval.approvedOn,
      });
    }
    for (const approval of verified) {
      if (used.has(approval)) continue;
      amendments.problems.push(
        `The approval of ${named(approval.law, approval.identity, approval.language)}, made on ${approval.approvedOn} (${shownApprovals}), matches no operation in ${shown} as it now stands: what it approved has changed since, so it no longer counts. The lawyer reads the record against the scan again and approves it with: ${approveCommandFor(libraryDir, path)}`,
      );
    }
  }

  const language = body.baseText.language;
  const apply = <T extends NumberedText>(numbered: T): T => {
    const change = replaced.get(`${formatIdentity(numbered.identity)} ${language}`);
    return change ? { ...numbered, text: change } : numbered;
  };
  return { body: { ...body, ruleGroups: body.ruleGroups.map(apply), provisions: body.provisions.map(apply) }, amendments };
}

/** An approval entry the build cannot use, by its place in the file, counted from 1. */
interface SetAside {
  number: number;
  why: "unreadable" | "does not verify";
}

/** A paragraph as the Library holds it: line breaks and runs of spaces are not significant there. */
function asServed(p: Paragraph): Paragraph {
  const words = p.words.replace(/\s+/g, " ").trim();
  return p.inciso === undefined ? { depth: p.depth, words } : { inciso: p.inciso, depth: p.depth, words };
}

function findNumbered(body: BuiltBodyOfLaw, identity: string): NumberedText | undefined {
  return [...body.ruleGroups, ...body.provisions].find((n) => formatIdentity(n.identity) === identity);
}

/** The approvals in a record's approval file, split into those whose signature verifies and those whose does not. No file is no approval. */
async function readApprovals(
  path: string,
  key: VerificationKeyOutcome,
  bodyOfLaw: string,
): Promise<{ kind: "approvals"; verified: Approval[]; setAside: SetAside[] } | { kind: "problem"; problem: string }> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { kind: "approvals", verified: [], setAside: [] };
    return { kind: "problem", problem: `${error instanceof Error ? error.message : error}` };
  }
  if (key.kind === "problem") return { kind: "problem", problem: key.problem };
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { kind: "problem", problem: "it is not JSON." };
  }
  if (!isObject(value) || !Array.isArray(value.approvals)) return { kind: "problem", problem: `it has no list of "approvals".` };
  const verified: Approval[] = [];
  const setAside: SetAside[] = [];
  for (const [i, entry] of value.approvals.entries()) {
    if (!isApproval(entry)) setAside.push({ number: i + 1, why: "unreadable" });
    else if (!verifyStatement(key.key, statement(bodyOfLaw, entry), entry.signature)) setAside.push({ number: i + 1, why: "does not verify" });
    else verified.push(entry);
  }
  return { kind: "approvals", verified, setAside };
}

function parseRecord(value: unknown): { record: AmendmentRecord; skipped: string[] } | string {
  if (!isObject(value)) return "it is not a JSON object.";
  const { bodyOfLaw, law, lawApprovedOn, effectiveDate, pdf, scan, operations } = value;
  // Checked before anything else, so that no such character reaches the lawyer's screen in a message either.
  for (const [field, held] of Object.entries({ bodyOfLaw, law, lawApprovedOn, effectiveDate, pdf, scan })) {
    const found = unshowableIn(held);
    if (found !== undefined) return `"${field}" has ${UNSHOWABLE_SAYS} (${found}).`;
  }
  if (Array.isArray(operations)) {
    for (const [i, operation] of operations.entries()) {
      const where = `operation ${i + 1} in "operations"`;
      if (!isObject(operation)) continue;
      const inWording = unshowableIn(operation.wording);
      if (inWording !== undefined) return `${where} has wording with ${UNSHOWABLE_SAYS} (${inWording}).`;
      const elsewhere = unshowableIn({ ...operation, wording: undefined });
      if (elsewhere !== undefined) return `${where} has ${UNSHOWABLE_SAYS} (${elsewhere}).`;
    }
  }
  if (!isShortLine(bodyOfLaw, 40)) return `"bodyOfLaw" is not a short name.`;
  if (!isShortLine(law, 60)) return `"law" is not one short line.`;
  if (!isCalendarDate(lawApprovedOn)) return `"lawApprovedOn" is not a date written as 2026-11-28.`;
  if (typeof effectiveDate !== "string" || effectiveDate.trim() === "" || effectiveDate.length > 2000) return `"effectiveDate" does not hold the law's effective-date clause.`;
  if (typeof pdf !== "string" || !/^https:\/\/[^\s"<>]+$/.test(pdf) || pdf.length > 500) return `"pdf" is not a link starting https://.`;
  if (!isObject(scan) || !isShortLine(scan.file, 200) || /[\\/]/.test(scan.file) || typeof scan.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(scan.sha256)) {
    return `"scan" does not name the scan beside the record by its file and SHA-256 fingerprint.`;
  }
  if (!Array.isArray(operations) || operations.length === 0) return `"operations" is not a list of operations.`;
  const parsed: ReplaceOperation[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const [i, operation] of operations.entries()) {
    const where = `operation ${i + 1} in "operations"`;
    if (!isObject(operation)) return `${where} is not an object.`;
    if (operation.operation !== "replace") {
      skipped.push(`${where} is not "replace"; only replaced wording is applied so far, so it is not applied.`);
      continue;
    }
    const { identity, language, transcribedBy, wording } = operation;
    if (!isShortLine(identity, 120) || !/^\S+ \S+ from \S+$/.test(identity)) return `${where} has no provision "identity".`;
    if (!WORDING_LANGUAGES.includes(language as WordingLanguage)) return `${where} has no "language" of ${WORDING_LANGUAGES.join(" or ")}.`;
    if (!TRANSCRIPTIONS.includes(transcribedBy as Transcription)) return `${where} does not say in "transcribedBy" whether it was ${TRANSCRIPTIONS.join(", ")}.`;
    const paragraphs = parseWording(wording);
    if (paragraphs === undefined) return `${where} has no "wording": a list of paragraphs, each with "words" and a "depth".`;
    const once = `${identity} ${language}`;
    if (seen.has(once)) return `${where} gives ${identity} a second wording in ${language}.`;
    seen.add(once);
    parsed.push({ operation: "replace", identity, language: language as WordingLanguage, transcribedBy: transcribedBy as Transcription, wording: paragraphs });
  }
  return { record: { bodyOfLaw, law, lawApprovedOn, effectiveDate, pdf, scan: { file: scan.file, sha256: scan.sha256 }, operations: parsed }, skipped };
}

function parseWording(value: unknown): Paragraph[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const paragraphs: Paragraph[] = [];
  for (const p of value) {
    if (!isObject(p) || typeof p.words !== "string" || p.words.trim() === "" || p.words.length > 20_000) return undefined;
    if (typeof p.depth !== "number" || !Number.isInteger(p.depth) || p.depth < 0 || p.depth > 10) return undefined;
    if (p.inciso !== undefined && !isShortLine(p.inciso, 40)) return undefined;
    // Kept exactly as written, so that any edit, even to spacing, withdraws an approval (ADR 0002).
    paragraphs.push(p.inciso === undefined ? { depth: p.depth, words: p.words } : { inciso: p.inciso, depth: p.depth, words: p.words });
  }
  return paragraphs;
}

function isApproval(value: unknown): value is Approval {
  if (!isObject(value)) return false;
  const { law, identity, language, fingerprint, approvedOn, signature } = value;
  return (
    isShortLine(law, 60) &&
    isShortLine(identity, 120) &&
    WORDING_LANGUAGES.includes(language as WordingLanguage) &&
    typeof fingerprint === "string" &&
    /^[0-9a-f]{64}$/.test(fingerprint) &&
    isCalendarDate(approvedOn) &&
    typeof signature === "string" &&
    /^[A-Za-z0-9+/]{86}==$/.test(signature)
  );
}

function isShortLine(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= max && !/[\r\n]/.test(value);
}

