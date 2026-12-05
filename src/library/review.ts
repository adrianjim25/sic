// What the review page shows for one amendment record (issue #13): the record
// as it stands on disk now, whether the scan beside it is the one it names,
// which operations carry a valid approval, and any second draft. It is read
// again for every request, because the lawyer and agents change drafts while
// the tool runs. Nothing here is Library text: the build alone decides what is
// served, at the next start (ADR 0004).

import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";

import type { AmendmentRecord, Operation, SecondDraftOperation } from "./amendments.ts";
import { AMENDMENTS_FOLDER, approvalsOf, fingerprintOf, readAmendmentRecord, readSecondDraft, recordFilesIn, scanOf } from "./amendments.ts";
import { readVerificationKey } from "./keys.ts";
import { runPoppler } from "./pdf.ts";
import { checkRegister } from "./register.ts";
import { sha256Of } from "./signed-base-text.ts";

/** A record by its body of law's short name and its file name without ".json": the two parts of its review page's path. */
export interface RecordName {
  shortName: string;
  name: string;
}

/** The records in every body of law's amendments folder, with the law each one names when it can be read. */
export async function listRecords(libraryDir: string): Promise<(RecordName & { law?: string })[]> {
  const listed: (RecordName & { law?: string })[] = [];
  const folders = await namesIn(join(libraryDir, AMENDMENTS_FOLDER));
  for (const shortName of folders.filter(isShortName)) {
    let files: string[];
    try {
      files = await recordFilesIn(join(libraryDir, AMENDMENTS_FOLDER, shortName));
    } catch {
      continue;
    }
    for (const file of files) {
      const name = file.slice(0, -".json".length);
      if (!isShortName(name)) continue;
      const read = await readAmendmentRecord(recordPathOf(libraryDir, { shortName, name }));
      listed.push(read.kind === "record" ? { shortName, name, law: read.record.law } : { shortName, name });
    }
  }
  return listed;
}

/** One operation as the review page shows it. */
export interface OperationUnderReview {
  operation: Operation;
  /** The fingerprint of exactly what approving it signs. */
  fingerprint: string;
  /** The day a valid approval of it as it now stands was made, if there is one. */
  approvedOn?: string;
  /** The second draft's wording of the same provision in the same language, if there is one. A renumbering has no wording to compare. */
  second?: SecondDraftOperation;
}

export type ScanCheck =
  | { kind: "matches"; bytes: Buffer }
  | { kind: "missing" }
  | { kind: "differs"; sha256: string };

export interface RecordUnderReview extends RecordName {
  kind: "review";
  path: string;
  record: AmendmentRecord;
  /** Operations in the record that cannot be approved yet, and why. */
  skipped: string[];
  scan: ScanCheck;
  operations: OperationUnderReview[];
  /** Why approvals beside the record could not be used. */
  approvalProblems: string[];
  /** Why the second draft beside the record could not be shown, if it could not. */
  secondDraftProblem?: string;
  /** Whether the law is in its body of law's amendment register, as the register's file now verifies. Until it is, nothing in the record applies. */
  inRegister: boolean;
}

export type ReviewOutcome = RecordUnderReview | { kind: "not found" } | { kind: "problem"; problem: string };

/** Everything the review page of one record shows, read from disk now. */
export async function readForReview(libraryDir: string, named: RecordName): Promise<ReviewOutcome> {
  if (!isShortName(named.shortName) || !isShortName(named.name)) return { kind: "not found" };
  const path = recordPathOf(libraryDir, named);
  const read = await readAmendmentRecord(path);
  if (read.kind === "problem") {
    // A record that is there and cannot be read is reported; one that is not there is not found.
    try {
      await readFile(path);
    } catch {
      return { kind: "not found" };
    }
    return { kind: "problem", problem: read.problem };
  }
  const { record } = read;
  const approvals = await approvalsOf(libraryDir, path, record);
  const second = await readSecondDraft(path);
  const operations = record.operations.map((operation): OperationUnderReview => {
    const fingerprint = fingerprintOf(record, operation);
    const approvedOn = approvals.approvedOn.get(fingerprint);
    const match =
      second.kind === "draft" && operation.operation !== "renumber"
        ? second.operations.find((s) => s.identity === operation.identity && s.language === operation.language)
        : undefined;
    return { operation, fingerprint, ...(approvedOn ? { approvedOn } : {}), ...(match ? { second: match } : {}) };
  });
  return {
    kind: "review",
    ...named,
    path,
    record,
    skipped: read.skipped,
    scan: await checkScan(path, record),
    operations,
    approvalProblems: approvals.problems,
    ...(second.kind === "problem" ? { secondDraftProblem: second.problem } : {}),
    inRegister: await isInRegister(libraryDir, named.shortName, record.law),
  };
}

/** Whether a law is in a body of law's amendment register, as its file now verifies. */
async function isInRegister(libraryDir: string, shortName: string, law: string): Promise<boolean> {
  const verdict = await checkRegister(await readVerificationKey(libraryDir), libraryDir, shortName);
  return verdict.kind === "verified" && verdict.register.laws.some((l) => l.law === law);
}

/** How many pages a scan has, read from exactly the bytes whose fingerprint was checked. */
export async function pagesOf(scan: Buffer): Promise<number> {
  const info = (await runPoppler("pdfinfo", ["-"], scan)).toString("utf8");
  const pages = /^Pages:\s+(\d+)$/m.exec(info);
  return pages ? Number(pages[1]) : 0;
}

/**
 * Whether a name can be a body of law's short name. It names a folder in bodies/, the trial's report and a review
 * page's path, so it is never a path. A record's name follows the same rule.
 */
export function isShortName(value: string): boolean {
  return /^[a-z0-9][a-z0-9-]{0,99}$/.test(value);
}

function recordPathOf(libraryDir: string, { shortName, name }: RecordName): string {
  return join(libraryDir, AMENDMENTS_FOLDER, shortName, `${name}.json`);
}

async function checkScan(path: string, record: AmendmentRecord): Promise<ScanCheck> {
  const bytes = await scanOf(path, record);
  if (bytes === undefined) return { kind: "missing" };
  const sha256 = sha256Of(bytes);
  return sha256 === record.scan.sha256 ? { kind: "matches", bytes } : { kind: "differs", sha256 };
}

async function namesIn(folder: string): Promise<string[]> {
  try {
    return (await readdir(folder, { withFileTypes: true }))
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  } catch {
    return [];
  }
}
