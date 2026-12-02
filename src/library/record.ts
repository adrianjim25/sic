// The Library record: the built Library written to <library>/library.json so
// that git shows any change to a provision's words. It is a record only. The
// tool never reads text to serve from it (ADR 0004); it compares it with the
// rebuild, reports any provision that differed, and rewrites it.

import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { formatAddress, formatIdentity } from "./address.ts";
import type { ProvisionIdentity } from "./address.ts";
import type { Library } from "./build.ts";
import { serializeLibrary } from "./build.ts";
import { writeInPlace } from "./trial.ts";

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
  await writeInPlace(path, rebuilt);
  return report;
}

/** What differed between a stored record and the rebuild. A record of any other shape is unreadable. */
function compare(stored: string, library: Library): RecordReport {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stored);
  } catch {
    return { kind: "unreadable" };
  }
  // The record is whatever is on disk, and anything may have written it.
  const storedProvisions = provisionsInRecord(parsed);
  if (!storedProvisions) return { kind: "unreadable" };
  return { kind: "differed", provisions: differingProvisions(storedProvisions, library) };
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

/** A provision as the comparison needs it: its identity, and its whole stored form. */
interface ComparedProvision {
  identity: string;
  form: string;
}

/** Provisions and rule groups matched by identity; each one whose stored form differs, or that only one side has. */
function differingProvisions(stored: ComparedProvision[], rebuilt: Library): string[] {
  const storedByIdentity = new Map(stored.map((p) => [p.identity, p.form]));

  const differing: string[] = [];
  for (const body of rebuilt.bodiesOfLaw) {
    for (const provision of [...body.ruleGroups, ...body.provisions]) {
      const identity = formatIdentity(provision.identity);
      if (storedByIdentity.get(identity) !== JSON.stringify(provision)) {
        differing.push(formatAddress(provision.address));
      }
      storedByIdentity.delete(identity);
    }
  }
  for (const identity of storedByIdentity.keys()) {
    differing.push(`${identity} (only in the stored record)`);
  }
  return differing;
}

/** The provisions of a parsed record, or undefined when it does not have a Library record's shape. */
function provisionsInRecord(value: unknown): ComparedProvision[] | undefined {
  if (!isObject(value) || !Array.isArray(value.bodiesOfLaw)) return undefined;
  const provisions: ComparedProvision[] = [];
  for (const body of value.bodiesOfLaw) {
    if (!isObject(body) || !Array.isArray(body.provisions)) return undefined;
    // A record written before rule groups existed has none.
    const ruleGroups: unknown = body.ruleGroups ?? [];
    if (!Array.isArray(ruleGroups)) return undefined;
    for (const provision of [...ruleGroups, ...body.provisions]) {
      if (!isObject(provision)) return undefined;
      const identity = identityIn(provision.identity);
      if (!identity) return undefined;
      provisions.push({ identity: formatIdentity(identity), form: JSON.stringify(provision) });
    }
  }
  return provisions;
}

function identityIn(value: unknown): ProvisionIdentity | undefined {
  if (!isObject(value)) return undefined;
  const { bodyOfLaw, numberOnEntry, source } = value;
  if (typeof bodyOfLaw !== "string" || typeof numberOnEntry !== "string" || typeof source !== "string") {
    return undefined;
  }
  return { bodyOfLaw, numberOnEntry, source };
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
