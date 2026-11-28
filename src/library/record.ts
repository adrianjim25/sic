// The Library record: the built Library written to <library>/library.json so
// that git shows any change to a provision's words. It is a record only. The
// tool never reads text to serve from it (ADR 0004); it compares it with the
// rebuild, reports any provision that differed, and rewrites it.

import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { formatAddress, formatIdentity } from "./address.ts";
import type { Library, Provision } from "./build.ts";
import { serializeLibrary } from "./build.ts";

export const RECORD_FILE = "library.json";

export type RecordReport =
  | { kind: "matched" }
  | { kind: "written" } // there was no record yet
  | { kind: "unreadable" } // the stored record was not a Library record at all
  | { kind: "differed"; provisions: string[] };

/** Compares the stored record with the rebuild, rewrites it if it differs, and says what differed. */
export async function reconcileRecord(libraryDir: string, library: Library): Promise<RecordReport> {
  const path = join(libraryDir, RECORD_FILE);
  const rebuilt = serializeLibrary(library);

  let stored: string | undefined;
  try {
    stored = await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (stored === rebuilt) return { kind: "matched" };

  // Say what differed before the record is overwritten. git keeps the stored version.
  const report: RecordReport = stored === undefined ? { kind: "written" } : compare(stored, library);
  await writeFile(path, rebuilt);
  return report;
}

/** What differed between a stored record and the rebuild. A record of any other shape is unreadable. */
function compare(stored: string, library: Library): RecordReport {
  try {
    const storedLibrary = JSON.parse(stored) as Library;
    if (!Array.isArray(storedLibrary?.bodiesOfLaw)) return { kind: "unreadable" };
    return { kind: "differed", provisions: differingProvisions(storedLibrary, library) };
  } catch {
    // The record is whatever is on disk, and anything may have written it.
    return { kind: "unreadable" };
  }
}

/** A line for the lawyer saying what the comparison found. */
export function describeRecordReport(report: RecordReport): string {
  switch (report.kind) {
    case "matched":
      return "The stored Library record matched the rebuild.";
    case "written":
      return `Wrote the Library record (${RECORD_FILE}); there was none.`;
    case "unreadable":
      return `The stored Library record could not be read as a Library; rewrote it from the rebuild.`;
    case "differed":
      return report.provisions.length > 0
        ? `The stored Library record differed from the rebuild in: ${report.provisions.join(", ")}. Served the rebuild and rewrote the record.`
        : `The stored Library record differed from the rebuild outside any provision's words. Served the rebuild and rewrote the record.`;
  }
}

/** Provisions matched by identity; each one whose stored form differs, or that only one side has. */
function differingProvisions(stored: Library, rebuilt: Library): string[] {
  const storedByIdentity = new Map<string, string>();
  for (const provision of provisionsOf(stored)) {
    storedByIdentity.set(identityKey(provision), JSON.stringify(provision));
  }

  const differing: string[] = [];
  for (const provision of provisionsOf(rebuilt)) {
    const key = identityKey(provision);
    if (storedByIdentity.get(key) !== JSON.stringify(provision)) {
      differing.push(formatAddress(provision.address));
    }
    storedByIdentity.delete(key);
  }
  for (const key of storedByIdentity.keys()) {
    differing.push(`${key} (only in the stored record)`);
  }
  return differing;
}

function* provisionsOf(library: Library): Generator<Provision> {
  for (const body of library.bodiesOfLaw ?? []) {
    for (const provision of body?.provisions ?? []) yield provision;
  }
}

function identityKey(provision: Provision): string {
  return provision?.identity ? formatIdentity(provision.identity) : JSON.stringify(provision);
}
