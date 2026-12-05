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
// An operation replaces a provision's wording, adds a provision, or renumbers
// provisions (issue #15). A law's renumbering is one operation holding the
// whole map, so its approval covers the whole map, and it is applied as a
// whole or not at all; its map must be the one the register enters. Once a
// law's operations are applied, no two provisions may share an address, or
// the body of law is not served.
//
// Beside a record there may be a second, independent draft of
// the same wording, <record>.second-draft.json, such as an OCR draft beside a
// model's: the review page marks where the two differ, to direct the lawyer's
// attention. The build never reads it, and what is approved is always the
// record's own wording.

import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { formatAddress, formatIdentity } from "./address.ts";
import type { BuiltBodyOfLaw, NumberedText, Paragraph, RuleGroup } from "./build.ts";
import { calendarDate, isCalendarDate } from "./calendar.ts";
import type { VerificationKeyOutcome } from "./keys.ts";
import { readVerificationKey, signStatement, unlockSigningKey, verifyStatement } from "./keys.ts";
import { parseIdentity } from "./history.ts";
import type { RegisterContents } from "./register.ts";
import { isObject } from "./record.ts";
import { UNSHOWABLE_SAYS, unshowableIn } from "./showable.ts";
import { sha256Of } from "./signed-base-text.ts";
import { writeInPlace } from "./write-in-place.ts";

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

/** A provision a law adds: its identity, which names the law, the provision it follows, and its heading's title and wording. */
export interface AddOperation {
  operation: "add";
  identity: string;
  /** The identity of the provision it follows. */
  after: string;
  language: WordingLanguage;
  transcribedBy: Transcription;
  title: string;
  wording: Paragraph[];
}

/** One provision a renumbering moves: its identity, its address before the law, and the address the law gives it. */
export interface RenumberEntry {
  identity: string;
  addressAtTheTime: string;
  becomes: string;
  /** Where the law places it, when it moves it elsewhere in the text: the identity of the provision it then follows. Absent, it keeps its place. */
  after?: string;
}

/** A law's whole renumbering, as one operation. */
export interface RenumberOperation {
  operation: "renumber";
  language: WordingLanguage;
  transcribedBy: Transcription;
  map: RenumberEntry[];
}

export type Operation = ReplaceOperation | AddOperation | RenumberOperation;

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
  operations: Operation[];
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
  /** What the law did to the provision. A renumbering is listed once for each provision it moves. */
  operation: Operation["operation"];
  identity: string;
  language: WordingLanguage;
  /** The link to the law's PDF on SUTRA. */
  pdf: string;
  transcribedBy: Transcription;
  /** The day the lawyer approved the wording against the scan. */
  approvedOn: string;
  /** The fingerprint of the operation as the build applied it, so what is on disk now can be told apart from it. */
  fingerprint: string;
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
export function fingerprintOf(record: AmendmentRecord, operation: Operation): string {
  const wording = (paragraphs: Paragraph[]) =>
    paragraphs.map((p) => (p.inciso === undefined ? { depth: p.depth, words: p.words } : { inciso: p.inciso, depth: p.depth, words: p.words }));
  const law = { bodyOfLaw: record.bodyOfLaw, law: record.law, lawApprovedOn: record.lawApprovedOn, effectiveDate: record.effectiveDate, pdf: record.pdf, scanSha256: record.scan.sha256 };
  const how = { language: operation.language, transcribedBy: operation.transcribedBy };
  let form: object;
  switch (operation.operation) {
    case "replace":
      form = { ...law, identities: [operation.identity], operation: { operation: "replace", identity: operation.identity }, ...how, wording: wording(operation.wording) };
      break;
    case "add":
      form = {
        ...law,
        identities: [operation.identity],
        operation: { operation: "add", identity: operation.identity, after: operation.after, title: operation.title },
        ...how,
        wording: wording(operation.wording),
      };
      break;
    case "renumber": {
      // The whole map: an approval cannot be moved to a different renumbering.
      const map = operation.map.map((e) => ({ identity: e.identity, addressAtTheTime: e.addressAtTheTime, becomes: e.becomes, ...(e.after === undefined ? {} : { after: e.after }) }));
      form = { ...law, identities: map.map((e) => e.identity), operation: { operation: "renumber", map }, ...how, wording: [] };
      break;
    }
  }
  // The tool's former name stays in what is signed: changing it would void every signature already made.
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
  // The tool's former name stays in what is signed: changing it would void every signature already made.
  return `lex-workbench: the lawyer approves this wording against the law's scan\n${JSON.stringify(fixed)}\n`;
}

/** An operation as the lawyer reads it in a report: "Ley 3-2026 for huertos 6 from compilacion-2025 (es)". */
function named(law: string, identity: string, language: string): string {
  return `${law} for ${identity} (${language})`;
}

/** What an approval names an operation by: the provision it touches, or "the renumbering". */
export function approvalNameOf(operation: Operation): string {
  return operation.operation === "renumber" ? RENUMBERING : operation.identity;
}

const RENUMBERING = "the renumbering";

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
    const approval = { law: record.law, identity: approvalNameOf(operation), language: operation.language, fingerprint: fingerprintOf(record, operation), approvedOn };
    return { ...approval, signature: signStatement(unlocked.signingKey, statement(record.bodyOfLaw, approval)) };
  });
  const path = approvalFileOf(recordPath);
  await writeInPlace(path, JSON.stringify({ approvals }, null, 2) + "\n");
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
  member?: RegExp,
): Promise<{ body: BuiltBodyOfLaw; amendments: AmendmentsReport; problem?: string }> {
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

  // The body of law as the laws are applied to it, one after another, in the register's order.
  const held = new BodyBeingAmended(body);
  // The wording applied to each provision identity, in each language. A later law's wording replaces an earlier one's.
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
    // What this law does once every operation in it is checked: a renumbering first, then the provisions it adds, which may take the numbers it frees.
    let renumbering: { operation: RenumberOperation; approval: Approval } | undefined;
    const additions: { operation: AddOperation; approval: Approval }[] = [];

    // The renumbering is checked first: a provision the law adds may join a rule group under the number the renumbering gives it.
    const inOrder = [...record.operations.filter((o) => o.operation === "renumber"), ...record.operations.filter((o) => o.operation !== "renumber")];
    for (const operation of inOrder) {
      const name = named(record.law, approvalNameOf(operation), operation.language);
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
      const notApplied = (why: string) => amendments.problems.push(`${name} (${shown}) ${why}, so it is not applied.`);
      if (operation.operation === "replace") {
        if (!entered.touches.some((touch) => touch.operation === "replace" && touch.identity === operation.identity)) {
          notApplied(`replaces wording the amendment register does not enter ${record.law} as replacing`);
          continue;
        }
        if (held.find(operation.identity) === undefined) {
          notApplied("names a provision the Library does not hold");
          continue;
        }
      } else if (operation.operation === "add") {
        if (!entered.touches.some((touch) => touch.operation === "add" && touch.identity === operation.identity && touch.after === operation.after)) {
          notApplied(`adds a provision the amendment register does not enter ${record.law} as adding after ${operation.after}`);
          continue;
        }
        const why = held.whyNotAdded(operation, member, new Set(additions.map((a) => a.operation.identity)), renumbering?.operation.map ?? []);
        if (why !== undefined) {
          notApplied(why);
          continue;
        }
      } else {
        const inRegister = entered.touches.flatMap((t) => (t.operation === "renumber" ? [t] : []));
        if (!sameMap(operation.map, inRegister)) {
          notApplied(`renumbers by a map that is not the one the amendment register enters for ${record.law}`);
          continue;
        }
        const moved = operation.map.find((e) => held.addressOf(e.identity) !== e.addressAtTheTime);
        if (moved !== undefined) {
          notApplied(`moves ${moved.identity} from ${moved.addressAtTheTime}, and the Library holds it at ${held.addressOf(moved.identity) ?? "no address"}`);
          continue;
        }
        const why = held.whyNotRenumbered(operation.map, member);
        if (why !== undefined) {
          notApplied(why);
          continue;
        }
      }
      if (approval === undefined) {
        amendments.drafts.push(name);
        continue;
      }
      const applied = { law: record.law, language: operation.language, pdf: record.pdf, transcribedBy: operation.transcribedBy, approvedOn: approval.approvedOn, fingerprint };
      switch (operation.operation) {
        case "replace":
          replaced.set(`${operation.identity} ${operation.language}`, operation.wording.map(asServed));
          amendments.applied.push({ ...applied, operation: "replace", identity: operation.identity });
          break;
        case "add":
          additions.push({ operation, approval });
          amendments.applied.push({ ...applied, operation: "add", identity: operation.identity });
          break;
        case "renumber":
          renumbering = { operation, approval };
          for (const entry of operation.map) amendments.applied.push({ ...applied, operation: "renumber", identity: entry.identity });
          break;
      }
    }
    for (const approval of verified) {
      if (used.has(approval)) continue;
      amendments.problems.push(
        `The approval of ${named(approval.law, approval.identity, approval.language)}, made on ${approval.approvedOn} (${shownApprovals}), matches no operation in ${shown} as it now stands: what it approved has changed since, so it no longer counts. The lawyer reads the record against the scan again and approves it with: ${approveCommandFor(libraryDir, path)}`,
      );
    }

    // The law is applied as a whole: its renumbering at once, then what it adds.
    held.startLaw();
    if (renumbering) held.renumber(renumbering.operation.map, member);
    for (const { operation } of additions) held.add(operation, member);
    const empty = held.ruleGroups.find((g) => g.members.length === 0);
    if (empty !== undefined) {
      return {
        body,
        amendments,
        problem: `Applying the approved operations of ${record.law} would leave the rule group ${formatAddress(empty.address)} with no members, so no text of ${body.shortName} is served. A law that renumbers a rule group renumbers its members with it.`,
      };
    }
    const shared = held.sharedAddress();
    if (shared !== undefined) {
      return {
        body,
        amendments,
        problem: `Applying the approved operations of ${record.law} would leave two provisions with the address ${shared}, so no text of ${body.shortName} is served. A law's renumbering is applied as a whole or not at all: the lawyer approves the whole law, or enters its full renumbering in the register.`,
      };
    }
  }

  const language = body.baseText.language;
  const apply = <T extends NumberedText>(numbered: T): T => {
    const change = replaced.get(`${formatIdentity(numbered.identity)} ${language}`);
    return change ? { ...numbered, text: change } : numbered;
  };
  return { body: { ...body, ruleGroups: held.ruleGroups.map(apply), provisions: held.provisions.map(apply) }, amendments };
}

/** Whether two renumbering maps move the same provisions from the same addresses to the same addresses. */
function sameMap(a: RenumberEntry[], b: RenumberEntry[]): boolean {
  const key = (map: RenumberEntry[]) =>
    map
      .map((e) => JSON.stringify([e.identity, e.addressAtTheTime, e.becomes, e.after ?? null]))
      .sort()
      .join("\n");
  return a.length === b.length && key(a) === key(b);
}

/** A body of law's rule groups and provisions while the laws are applied to it. */
class BodyBeingAmended {
  provisions: NumberedText[];
  ruleGroups: RuleGroup[];
  private readonly shortName: string;
  /** For each provision the law being applied adds after another, the last one it added after it, so the next follows that one. */
  private readonly lastAddedAfter = new Map<string, string>();

  /**
   * Begins a law. A provision a later law adds after the same one comes
   * straight after it, before those an earlier law added there, as the
   * register's history orders them (history.ts, identitiesInOrder).
   */
  startLaw(): void {
    this.lastAddedAfter.clear();
  }

  constructor(body: BuiltBodyOfLaw) {
    this.shortName = body.shortName;
    this.provisions = [...body.provisions];
    this.ruleGroups = body.ruleGroups.map((group) => ({ ...group, members: [...group.members] }));
  }

  find(identity: string): NumberedText | undefined {
    return [...this.ruleGroups, ...this.provisions].find((n) => formatIdentity(n.identity) === identity);
  }

  addressOf(identity: string): string | undefined {
    const numbered = this.find(identity);
    return numbered && formatAddress(numbered.address);
  }

  /** Why a provision cannot be added as the operation says, or undefined when it can. */
  whyNotAdded(operation: AddOperation, member: RegExp | undefined, addedBefore: Set<string>, renumbering: RenumberEntry[]): string | undefined {
    const identity = parseIdentity(operation.identity);
    if (identity === undefined || identity.bodyOfLaw !== this.shortName) return `adds ${operation.identity}, which is not an identity in ${this.shortName}`;
    if (this.find(operation.identity) !== undefined || addedBefore.has(operation.identity)) return `adds ${operation.identity}, which the Library already holds`;
    // It may follow a provision the same law adds before it.
    if (this.find(operation.after) === undefined && !addedBefore.has(operation.after)) return `adds a provision after ${operation.after}, which the Library does not hold`;
    const group = groupNumberOf(identity.numberOnEntry, member);
    // The rule groups as the same law's renumbering leaves them.
    const numberAfter = (g: RuleGroup) => renumbering.find((e) => e.identity === formatIdentity(g.identity))?.becomes.slice(this.shortName.length + 1) ?? g.address.number;
    if (group !== undefined && !this.ruleGroups.some((g) => numberAfter(g) === group)) return `adds ${identity.numberOnEntry}, a member of the rule group ${group}, which the Library does not hold`;
    return undefined;
  }

  /**
   * Why a renumbering cannot be applied as its map says, or undefined when it
   * can. A provision it moves into another rule group, or out of its own,
   * changes place in the text, so the map must say where it goes; and only a
   * provision, not a rule group, is placed.
   */
  whyNotRenumbered(map: RenumberEntry[], member: RegExp | undefined): string | undefined {
    const numberAfter = (n: NumberedText) => map.find((e) => e.identity === formatIdentity(n.identity))?.becomes.slice(this.shortName.length + 1) ?? n.address.number;
    const groupOf = (number: string | undefined, renumbered: boolean) => {
      const group = number === undefined ? undefined : groupNumberOf(number, member);
      return group === undefined ? undefined : this.ruleGroups.find((g) => (renumbered ? numberAfter(g) : g.address.number) === group);
    };
    for (const entry of map) {
      const numbered = this.find(entry.identity);
      if (numbered === undefined) continue;
      const isGroup = this.ruleGroups.some((g) => g === numbered);
      if (entry.after !== undefined) {
        if (isGroup) return `places the rule group ${entry.identity} elsewhere in the text, and only a provision can be placed`;
        if (entry.after === entry.identity || this.find(entry.after) === undefined) return `places ${entry.identity} after ${entry.after}, which the Library does not hold`;
        continue;
      }
      if (isGroup) continue;
      const before = groupOf(numbered.address.number, false);
      const after = groupOf(entry.becomes.slice(this.shortName.length + 1), true);
      if (before !== after) {
        const which = before ? `out of the rule group ${before.address.number}` : `into the rule group ${after?.address.number ?? ""}`;
        return `moves ${entry.identity} ${which} without saying, in "after", which provision it follows`;
      }
    }
    return undefined;
  }

  /** Moves every provision in the map at once. A provision's rule group follows from its new number, as the base text's split reads it. */
  renumber(map: RenumberEntry[], member: RegExp | undefined): void {
    const numbers = new Map<string, string>();
    const moved = (n: NumberedText): NumberedText => {
      const entry = map.find((e) => e.identity === formatIdentity(n.identity));
      if (!entry) return n;
      const number = entry.becomes.slice(this.shortName.length + 1);
      numbers.set(n.address.number, number);
      return { ...n, address: { ...n.address, number } };
    };
    this.provisions = this.provisions.map(moved);
    // A provision the law places elsewhere goes just after the one the map names.
    for (const entry of map) {
      if (entry.after === undefined) continue;
      const from = this.provisions.findIndex((p) => formatIdentity(p.identity) === entry.identity);
      if (from === -1) continue;
      const [placed] = this.provisions.splice(from, 1);
      const at = this.provisions.findIndex((p) => formatIdentity(p.identity) === entry.after) + 1;
      if (placed) this.provisions.splice(at === 0 ? from : at, 0, placed);
    }
    this.ruleGroups = this.ruleGroups.map((g) => ({ ...(moved(g) as RuleGroup), members: g.members }));
    this.ruleGroups = this.ruleGroups.map((g) => ({ ...g, members: g.members.map((m) => numbers.get(m) ?? m) }));
    if (member === undefined) return;
    this.ruleGroups = this.ruleGroups.map((g) => ({
      ...g,
      members: this.provisions.map((p) => p.address.number).filter((number) => groupNumberOf(number, member) === g.address.number),
    }));
  }

  /** Adds a provision just after the one it follows, or after the last one already added after it, under the same structure. */
  add(operation: AddOperation, member: RegExp | undefined): void {
    const identity = parseIdentity(operation.identity);
    const after = this.find(operation.after);
    if (identity === undefined || after === undefined) return;
    const anchor = this.lastAddedAfter.get(operation.after) ?? operation.after;
    let at = this.provisions.findIndex((p) => formatIdentity(p.identity) === anchor) + 1;
    if (at === 0) {
      // A provision added after a rule group's heading comes before its first member.
      const group = this.ruleGroups.find((g) => formatIdentity(g.identity) === anchor);
      at = Math.max(0, this.provisions.findIndex((p) => p.address.number === group?.members[0]));
    }
    const added: NumberedText = {
      address: { bodyOfLaw: this.shortName, number: identity.numberOnEntry },
      identity,
      title: operation.title.normalize("NFC"),
      structure: after.structure.map((unit) => ({ ...unit })),
      // No page of the base text holds it.
      pages: [],
      text: operation.wording.map(asServed),
      crossReferences: [],
    };
    this.provisions.splice(at, 0, added);
    this.lastAddedAfter.set(operation.after, operation.identity);
    const group = groupNumberOf(identity.numberOnEntry, member);
    if (group === undefined) return;
    const order = new Map(this.provisions.map((p, i) => [p.address.number, i]));
    this.ruleGroups = this.ruleGroups.map((g) =>
      g.address.number === group ? { ...g, members: [...g.members, identity.numberOnEntry].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0)) } : g,
    );
  }

  /** An address two of its provisions or rule groups share, if there is one. */
  sharedAddress(): string | undefined {
    const seen = new Set<string>();
    for (const numbered of [...this.ruleGroups, ...this.provisions]) {
      const address = formatAddress(numbered.address);
      if (seen.has(address)) return address;
      seen.add(address);
    }
    return undefined;
  }
}

/** The rule group a number belongs to by the definition's member form, if any: "57" for "57.5". */
function groupNumberOf(number: string, member: RegExp | undefined): string | undefined {
  if (member === undefined) return undefined;
  return new RegExp(`^(?:${member.source})$`, "u").exec(number)?.groups?.group;
}

/** An approval entry the build cannot use, by its place in the file, counted from 1. */
interface SetAside {
  number: number;
  why: "unreadable" | "does not verify";
}

/** A paragraph as the Library holds it: line breaks and runs of spaces are not significant there. */
function asServed(p: Paragraph): Paragraph {
  // NFC, as quote.ts normalizes a quotation: hand-typed accents may be decomposed.
  const words = p.words.replace(/\s+/g, " ").trim().normalize("NFC");
  return p.inciso === undefined ? { depth: p.depth, words } : { inciso: p.inciso, depth: p.depth, words };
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
  const parsed: Operation[] = [];
  const skipped: string[] = [];
  const seen = new Set<string>();
  for (const [i, operation] of operations.entries()) {
    const where = `operation ${i + 1} in "operations"`;
    if (!isObject(operation)) return `${where} is not an object.`;
    if (operation.operation !== "replace" && operation.operation !== "add" && operation.operation !== "renumber") {
      skipped.push(`${where} is not "replace", "add" or "renumber", so it is not applied.`);
      continue;
    }
    const { language, transcribedBy } = operation;
    if (!WORDING_LANGUAGES.includes(language as WordingLanguage)) return `${where} has no "language" of ${WORDING_LANGUAGES.join(" or ")}.`;
    if (!TRANSCRIPTIONS.includes(transcribedBy as Transcription)) return `${where} does not say in "transcribedBy" whether it was ${TRANSCRIPTIONS.join(", ")}.`;
    const how = { language: language as WordingLanguage, transcribedBy: transcribedBy as Transcription };
    if (operation.operation === "renumber") {
      const map = parseMap(operation.map);
      if (map === undefined) return `${where} has no renumbering "map": a list of provisions, each with its "identity", its "addressAtTheTime" and the address it "becomes", each provision once.`;
      const once = `renumber ${language}`;
      if (seen.has(once)) return `${where} is a second renumbering in ${language}; a law's renumbering is one operation.`;
      seen.add(once);
      parsed.push({ operation: "renumber", ...how, map });
      continue;
    }
    const { identity, wording } = operation;
    if (!isIdentity(identity)) return `${where} has no provision "identity".`;
    const paragraphs = parseWording(wording);
    if (paragraphs === undefined) return `${where} has no "wording": a list of paragraphs, each with "words" and a "depth".`;
    const once = `${identity} ${language}`;
    if (seen.has(once)) return `${where} gives ${identity} a second wording in ${language}.`;
    seen.add(once);
    if (operation.operation === "replace") {
      parsed.push({ operation: "replace", identity, ...how, wording: paragraphs });
    } else {
      if (!isIdentity(operation.after)) return `${where} does not name, in "after", the identity of the provision the new one follows.`;
      if (!isShortLine(operation.title, 500)) return `${where} has no "title" of one line for the new provision's heading.`;
      parsed.push({ operation: "add", identity, after: operation.after, ...how, title: operation.title, wording: paragraphs });
    }
  }
  return { record: { bodyOfLaw, law, lawApprovedOn, effectiveDate, pdf, scan: { file: scan.file, sha256: scan.sha256 }, operations: parsed }, skipped };
}

function parseMap(value: unknown): RenumberEntry[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || value.length > 1000) return undefined;
  const map: RenumberEntry[] = [];
  for (const entry of value) {
    if (!isObject(entry) || !isIdentity(entry.identity) || !isShortLine(entry.addressAtTheTime, 60) || !isShortLine(entry.becomes, 60)) return undefined;
    if (map.some((e) => e.identity === entry.identity)) return undefined;
    if (entry.after !== undefined && !isIdentity(entry.after)) return undefined;
    map.push({ identity: entry.identity, addressAtTheTime: entry.addressAtTheTime, becomes: entry.becomes, ...(entry.after === undefined ? {} : { after: entry.after }) });
  }
  return map;
}

function isIdentity(value: unknown): value is string {
  return isShortLine(value, 120) && /^\S+ \S+ from \S+$/.test(value);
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

