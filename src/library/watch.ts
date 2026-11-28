// The amendment watch's file for each body of law: <library>/watch/<short name>.json.
// It holds the "amendments checked through" date and the bills awaiting the
// Governor's signature that would amend a provision. It is kept by hand for
// now; the amendment watch (issue #27) fills it later. It raises flags and
// never changes a provision's words, and it holds no bill's wording: the
// Reader shows a bill's number and the date it went to the Governor, nothing
// more (issue #1, "Text status").
//
// A bill names each provision it touches by its provision identity, with the
// address it had when the bill was entered (ADR 0003), so a renumbering never
// moves a flag to another provision.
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

/** A bill awaiting the Governor's signature, as it flags one provision. */
export interface PendingBillFlag {
  /** The bill's number as the legislature prints it: "P. de la C. 887". */
  bill: string;
  /** The date it was sent to the Governor, "2026-11-17", when it is recorded. */
  sentToGovernor?: string;
  /** The provision's address when the bill was entered. */
  addressAtTheTime: string;
}

/** What the watch's file says about one body of law. */
export interface BodyOfLawWatch {
  /** The date the legislature's record was last checked through, when it has been. */
  amendmentsCheckedThrough?: string;
  /** Each bill awaiting signature, by the identity of each provision it touches. */
  flags: Map<string, PendingBillFlag[]>;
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
    const file = join(libraryDir, WATCH_FOLDER, `${body.shortName}.json`);
    let text: string;
    try {
      text = await readFile(file, "utf8");
    } catch (error) {
      const missing = (error as NodeJS.ErrnoException).code === "ENOENT";
      const entry: BodyOfLawWatch = { flags: new Map(), problems: [] };
      if (!missing) entry.unreadable = `${error instanceof Error ? error.message : error}.`;
      watch.set(body.shortName, entry);
      continue;
    }

    const read = parseWatchFile(text);
    if (typeof read === "string") {
      watch.set(body.shortName, { flags: new Map(), problems: [], unreadable: read });
      continue;
    }

    const held = new Set(body.provisions.map((p) => formatIdentity(p.identity)));
    const flags = new Map<string, PendingBillFlag[]>();
    const problems: string[] = [];
    for (const bill of read.pendingBills) {
      for (const { identity, addressAtTheTime } of bill.touches) {
        if (!held.has(identity)) {
          problems.push(`${bill.bill} names ${identity} (${addressAtTheTime} when entered), which is not a provision in the Library.`);
          continue;
        }
        const already = flags.get(identity) ?? [];
        if (already.some((flag) => flag.bill === bill.bill)) continue;
        const flag: PendingBillFlag = { bill: bill.bill, addressAtTheTime };
        if (bill.sentToGovernor !== undefined) flag.sentToGovernor = bill.sentToGovernor;
        flags.set(identity, [...already, flag]);
      }
    }
    const entry: BodyOfLawWatch = { flags, problems };
    if (read.amendmentsCheckedThrough !== undefined) entry.amendmentsCheckedThrough = read.amendmentsCheckedThrough;
    watch.set(body.shortName, entry);
  }
  return watch;
}

interface WatchFile {
  amendmentsCheckedThrough?: string;
  pendingBills: { bill: string; sentToGovernor?: string; touches: { identity: string; addressAtTheTime: string }[] }[];
}

/** The file's contents, or what is wrong with them. Only the fields named here are ever read. */
function parseWatchFile(text: string): WatchFile | string {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return "it is not JSON.";
  }
  if (!isObject(value)) return "it is not a JSON object.";

  const result: WatchFile = { pendingBills: [] };
  if (value.amendmentsCheckedThrough !== undefined) {
    if (!isCalendarDate(value.amendmentsCheckedThrough)) return `"amendmentsCheckedThrough" is not a date written as 2026-11-26.`;
    result.amendmentsCheckedThrough = value.amendmentsCheckedThrough;
  }
  const bills: unknown = value.pendingBills ?? [];
  if (!Array.isArray(bills)) return `"pendingBills" is not a list.`;
  for (const [i, bill] of bills.entries()) {
    const where = `bill ${i + 1} in "pendingBills"`;
    if (!isObject(bill)) return `${where} is not an object.`;
    if (!isShortLine(bill.bill, 40)) return `${where} has no "bill" number of one short line.`;
    if (bill.sentToGovernor !== undefined && !isCalendarDate(bill.sentToGovernor)) {
      return `${where} has a "sentToGovernor" that is not a date written as 2026-11-17.`;
    }
    if (!Array.isArray(bill.touches) || bill.touches.length === 0) return `${where} names no provision in "touches".`;
    const touches: WatchFile["pendingBills"][number]["touches"] = [];
    for (const touch of bill.touches) {
      if (!isObject(touch) || !isShortLine(touch.identity, 120) || !isShortLine(touch.addressAtTheTime, 60)) {
        return `${where} has an entry in "touches" without an "identity" and an "addressAtTheTime".`;
      }
      touches.push({ identity: touch.identity, addressAtTheTime: touch.addressAtTheTime });
    }
    const entry: WatchFile["pendingBills"][number] = { bill: bill.bill, touches };
    if (bill.sentToGovernor !== undefined) entry.sentToGovernor = bill.sentToGovernor;
    result.pendingBills.push(entry);
  }
  return result;
}

function isShortLine(value: unknown, max: number): value is string {
  return typeof value === "string" && value.trim() !== "" && value.length <= max && !/[\r\n]/.test(value);
}

/** A real date on the calendar, written as 2026-11-26. */
export function isCalendarDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}
