// The amendment watch's file for each body of law: <library>/watch/<short name>.json.
// It holds the "amendments checked through" date, when the watch last checked
// and whether that check failed, the bills it follows with the provisions
// each would amend, and the notices of new measures whose title names the
// body of law. The amendment watch (amendment-watch.ts, issue #27) keeps it;
// the lawyer may also edit it by hand, to enter a bill and the provisions it
// touches. It raises flags and never changes a provision's words, and it holds
// no bill's wording: the Reader shows a bill's number, its stage and dates,
// nothing more (issue #1, "Text status").
//
// A bill names each provision it touches by its provision identity, with the
// address it had when the bill was entered (ADR 0003), so a renumbering never
// moves a flag to another provision.
//
// A bill flags its provisions once it is sent to the Governor, and again,
// differently, once it becomes law, until the law is in the signed amendment
// register (status.ts). A bill still in the legislature, or vetoed, flags
// nothing. A bill entered by hand with no stage recorded is taken to be
// awaiting signature, as the file meant before the watch kept it.
//
// The file is not the tool's own: anything on this computer may have written
// it (ADR 0004). Its shape is checked before it is used, and one that cannot
// be read is reported and set aside while everything else is served.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { formatIdentity } from "./address.ts";
import type { Library } from "./build.ts";
import { isObject } from "./record.ts";

export const WATCH_FOLDER = "watch";

/** Where a measure stands, as the watch last read it on the legislature's site. */
const STAGES = ["in the legislature", "sent to the Governor", "law", "vetoed"] as const;
export type Stage = (typeof STAGES)[number];

/** The law a measure became, as the legislature names it, and the day. */
export interface BecameLaw {
  /** "Ley 7-2026". */
  law: string;
  on: string;
}

/** A bill awaiting the Governor's signature, or one that became law, as it flags one provision. */
export interface PendingBillFlag {
  /** The bill's number as the legislature prints it: "P. de la C. 887". */
  bill: string;
  /** The date it was sent to the Governor, "2026-11-17", when it is recorded. */
  sentToGovernor?: string;
  /** The law it became, when it became one. */
  becameLaw?: BecameLaw;
  /** The provision's address when the bill was entered. */
  addressAtTheTime: string;
}

/** A measure notice (GLOSSARY.md): a measure the watch found whose title names the body of law, for the lawyer to look at. */
export interface MeasureNotice {
  /** Its number as the legislature prints it: "P. del S. 410". */
  bill: string;
  /** Its page on the legislature's site. */
  page: string;
  /** Its title, as the legislature's search listed it. Never its wording. */
  title: string;
  /** The day it was filed, when the legislature gave one. */
  filedOn?: string;
  /** The day the watch first found it. */
  foundOn: string;
  stage?: Stage;
  sentToGovernor?: string;
  becameLaw?: BecameLaw;
  /** Whether the lawyer dismissed it as touching nothing held. A dismissed notice stays in the file, so it is not found again, and is not shown. */
  dismissed?: boolean;
}

/** When the watch last checked, and why that check failed, if it did. */
export interface LastCheck {
  /** The moment, as an ISO timestamp: "2026-11-28T14:05:00.000Z". */
  at: string;
  failed?: string;
}

/** What the watch's file says about one body of law. */
export interface BodyOfLawWatch {
  /** The date the legislature's record was last checked through, when it has been. */
  amendmentsCheckedThrough?: string;
  /** The watch's last check, when there has been one. */
  lastCheck?: LastCheck;
  /** Each bill that flags a provision, by the identity of each provision it touches. */
  flags: Map<string, PendingBillFlag[]>;
  /** New measures whose title names the body of law. */
  notices: MeasureNotice[];
  /** Why the file could not be read at all, when it could not; nothing in it is then used. */
  unreadable?: string;
  /** Entries in a readable file that could not be used, for the lawyer to see. */
  problems: string[];
}

/** The watch's file for each body of law in the Library, by short name. */
export type Watch = Map<string, BodyOfLawWatch>;

/** Reads the watch's file for each body of law the Library holds. A missing file is a body of law never checked. */
export async function readWatch(libraryDir: string, library: Library): Promise<Watch> {
  const watch: Watch = new Map();
  for (const body of library.bodiesOfLaw) {
    const read = await readWatchFile(libraryDir, body.shortName);
    if (read.kind !== "read") {
      const entry: BodyOfLawWatch = { flags: new Map(), notices: [], problems: [] };
      if (read.kind === "unreadable") entry.unreadable = read.reason;
      watch.set(body.shortName, entry);
      continue;
    }
    const { contents } = read;
    const held = new Set(body.provisions.map((p) => formatIdentity(p.identity)));
    const flags = new Map<string, PendingBillFlag[]>();
    const problems: string[] = [];
    for (const bill of contents.pendingBills) {
      for (const { identity, addressAtTheTime } of bill.touches) {
        if (!held.has(identity)) {
          problems.push(`${bill.bill} names ${identity} (${addressAtTheTime} when entered), which is not a provision in the Library.`);
          continue;
        }
        if (bill.stage === "in the legislature" || bill.stage === "vetoed") continue;
        if (bill.stage === "law" && bill.becameLaw === undefined) continue;
        const already = flags.get(identity) ?? [];
        if (already.some((flag) => flag.bill === bill.bill)) continue;
        const flag: PendingBillFlag = { bill: bill.bill, addressAtTheTime };
        if (bill.sentToGovernor !== undefined) flag.sentToGovernor = bill.sentToGovernor;
        if (bill.stage === "law" && bill.becameLaw !== undefined) flag.becameLaw = bill.becameLaw;
        flags.set(identity, [...already, flag]);
      }
    }
    const entry: BodyOfLawWatch = { flags, notices: contents.notices.filter((notice) => notice.dismissed !== true), problems };
    if (contents.amendmentsCheckedThrough !== undefined) entry.amendmentsCheckedThrough = contents.amendmentsCheckedThrough;
    if (contents.lastCheck !== undefined) entry.lastCheck = contents.lastCheck;
    watch.set(body.shortName, entry);
  }
  return watch;
}

/** A bill the watch's file follows. */
export interface FollowedBill {
  bill: string;
  page?: string;
  stage?: Stage;
  sentToGovernor?: string;
  becameLaw?: BecameLaw;
  touches: { identity: string; addressAtTheTime: string }[];
}

/** The watch's file, checked. Only the fields named here are ever read. */
export interface WatchFile {
  amendmentsCheckedThrough?: string;
  lastCheck?: LastCheck;
  pendingBills: FollowedBill[];
  notices: MeasureNotice[];
}

/** The watch's file for one body of law: its contents and its text as read; missing; or why it cannot be read. */
export type WatchFileRead = { kind: "read"; contents: WatchFile; text: string } | { kind: "missing" } | { kind: "unreadable"; reason: string };

export function watchFilePath(libraryDir: string, shortName: string): string {
  return join(libraryDir, WATCH_FOLDER, `${shortName}.json`);
}

/** Reads and checks the watch's file for one body of law. */
export async function readWatchFile(libraryDir: string, shortName: string): Promise<WatchFileRead> {
  let text: string;
  try {
    text = await readFile(watchFilePath(libraryDir, shortName), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { kind: "missing" };
    return { kind: "unreadable", reason: `${error instanceof Error ? error.message : error}.` };
  }
  const contents = parseWatchFile(text);
  return typeof contents === "string" ? { kind: "unreadable", reason: contents } : { kind: "read", contents, text };
}

/** The address of a measure's page on the legislature's site (LEGISLATURE in legislature.ts), which is the only kind of page the file may name. */
const MEASURE_PAGE = /^https:\/\/sutra\.oslpr\.org\/medidas\/[1-9]\d{0,9}$/;

/** The longest title of a measure the file keeps. SUTRA's longest titles run to a few thousand characters; the watch cuts a longer one. */
export const LONGEST_MEASURE_TITLE = 4000;
/** The longest reason for a failed check the file keeps; the watch cuts a longer one. */
export const LONGEST_FAILURE = 500;

/** The file's contents, or what is wrong with them. Only the fields named here are ever read. */
function parseWatchFile(text: string): WatchFile | string {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return "it is not JSON.";
  }
  if (!isObject(value)) return "it is not a JSON object.";

  const result: WatchFile = { pendingBills: [], notices: [] };
  if (value.amendmentsCheckedThrough !== undefined) {
    if (!isCalendarDate(value.amendmentsCheckedThrough)) return `"amendmentsCheckedThrough" is not a date written as 2026-11-26.`;
    result.amendmentsCheckedThrough = value.amendmentsCheckedThrough;
  }
  if (value.lastCheck !== undefined) {
    const last = value.lastCheck;
    if (!isObject(last) || !isTimestamp(last.at)) return `"lastCheck" has no "at" written as 2026-11-28T14:05:00.000Z.`;
    if (last.failed !== undefined && !isShortLine(last.failed, LONGEST_FAILURE)) return `"lastCheck" has a "failed" that is not one line.`;
    result.lastCheck = { at: last.at, ...(last.failed === undefined ? {} : { failed: last.failed }) };
  }
  const bills: unknown = value.pendingBills ?? [];
  if (!Array.isArray(bills)) return `"pendingBills" is not a list.`;
  for (const [i, bill] of bills.entries()) {
    const where = `bill ${i + 1} in "pendingBills"`;
    if (!isObject(bill)) return `${where} is not an object.`;
    if (!isShortLine(bill.bill, 40)) return `${where} has no "bill" number of one short line.`;
    const stage = stageOf(bill, where);
    if (typeof stage === "string") return stage;
    if (bill.page !== undefined && !isMeasurePage(bill.page)) return `${where} has a "page" that is not a measure's page on the legislature's site.`;
    if (!Array.isArray(bill.touches) || bill.touches.length === 0) return `${where} names no provision in "touches".`;
    const touches: FollowedBill["touches"] = [];
    for (const touch of bill.touches) {
      if (!isObject(touch) || !isShortLine(touch.identity, 120) || !isShortLine(touch.addressAtTheTime, 60)) {
        return `${where} has an entry in "touches" without an "identity" and an "addressAtTheTime".`;
      }
      touches.push({ identity: touch.identity, addressAtTheTime: touch.addressAtTheTime });
    }
    result.pendingBills.push({ bill: bill.bill, ...(bill.page === undefined ? {} : { page: bill.page }), ...stage, touches });
  }
  const notices: unknown = value.notices ?? [];
  if (!Array.isArray(notices)) return `"notices" is not a list.`;
  for (const [i, notice] of notices.entries()) {
    const where = `notice ${i + 1} in "notices"`;
    if (!isObject(notice)) return `${where} is not an object.`;
    if (!isShortLine(notice.bill, 40)) return `${where} has no "bill" number of one short line.`;
    if (!isMeasurePage(notice.page)) return `${where} has no "page" that is a measure's page on the legislature's site.`;
    if (!isShortLine(notice.title, LONGEST_MEASURE_TITLE)) return `${where} has no "title" of one line.`;
    if (notice.filedOn !== undefined && !isCalendarDate(notice.filedOn)) return `${where} has a "filedOn" that is not a date written as 2026-11-17.`;
    if (!isCalendarDate(notice.foundOn)) return `${where} has no "foundOn" written as 2026-11-17.`;
    const stage = stageOf(notice, where);
    if (typeof stage === "string") return stage;
    if (notice.dismissed !== undefined && typeof notice.dismissed !== "boolean") return `${where} has a "dismissed" that is not true or false.`;
    result.notices.push({
      bill: notice.bill,
      page: notice.page,
      title: notice.title,
      ...(notice.filedOn === undefined ? {} : { filedOn: notice.filedOn }),
      foundOn: notice.foundOn,
      ...stage,
      ...(notice.dismissed === true ? { dismissed: true } : {}),
    });
  }
  return result;
}

/** A bill's or notice's stage, the day it went to the Governor and the law it became, or what is wrong with them. */
function stageOf(entry: Record<string, unknown>, where: string): Pick<FollowedBill, "stage" | "sentToGovernor" | "becameLaw"> | string {
  const result: Pick<FollowedBill, "stage" | "sentToGovernor" | "becameLaw"> = {};
  if (entry.stage !== undefined) {
    const stage = STAGES.find((s) => s === entry.stage);
    if (stage === undefined) return `${where} has a "stage" that is not one of ${STAGES.map((s) => `"${s}"`).join(", ")}.`;
    result.stage = stage;
  }
  if (entry.sentToGovernor !== undefined) {
    if (!isCalendarDate(entry.sentToGovernor)) return `${where} has a "sentToGovernor" that is not a date written as 2026-11-17.`;
    result.sentToGovernor = entry.sentToGovernor;
  }
  if (entry.becameLaw !== undefined) {
    const law = entry.becameLaw;
    if (!isObject(law) || !isShortLine(law.law, 60) || !isCalendarDate(law.on)) return `${where} has a "becameLaw" without a "law" and the date "on".`;
    result.becameLaw = { law: law.law, on: law.on };
  }
  return result;
}

export function isMeasurePage(value: unknown): value is string {
  return typeof value === "string" && MEASURE_PAGE.test(value);
}

function isShortLine(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= max && !/[\r\n]/.test(value);
}

/** A moment written as an ISO timestamp in UTC, as Date.prototype.toISOString writes one. */
export function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
}

/** A real date on the calendar, written as 2026-11-26. */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}
