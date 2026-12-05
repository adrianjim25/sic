// The Review inbox (issue #191, part 1): everything that waits for the lawyer,
// what is on its way, and what is in force, each item with its one next
// action. An item's state is worked out from the files (the watch files, the
// amendment records, the registers, the PDFs) each time the page is drawn, and
// is never stored. It writes nothing.
//
// Four states, and only these: "Being prepared" (on its way; nothing to do
// yet), "Needs you" (the next action is the lawyer's), "In force" (served),
// and "Problem" (something is wrong, said in the words the tool used at start).

import { access, readdir, readFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";

import { BODIES_FOLDER, type LibraryBuild } from "./build.ts";
import { readDefinition } from "./definition-file.ts";
import { readVerificationKey } from "./keys.ts";
import { checkRegister } from "./register.ts";
import { isShortName, listRecords, readForReview } from "./review.ts";
import { registersOf } from "./served.ts";
import { sha256Of, signatureFileOf } from "./signed-base-text.ts";
import { readWatchFile } from "./watch.ts";

/** Where the lawyer puts a body of law's base PDF before anything is made from it (docs/agents/add-a-body-of-law.md). */
export const SOURCES_FOLDER = "sources";

export type ItemState = "Being prepared" | "Needs you" | "In force" | "Problem";

/** What the lawyer does next with an item. */
export type NextAction =
  | { kind: "open"; href: string; label: string }
  /** A request for the agent, which the lawyer copies and pastes. */
  | { kind: "copy"; label: string; text: string }
  /** A button that changes the watch file. `ask` is a field the lawyer fills in first. */
  | { kind: "press"; path: string; label: string; fields: [string, string][]; ask?: { name: string; label: string } }
  /** Signing a PDF as received, with the passphrase: the PDF by its place under sources/ or bodies/, and the fingerprint shown. */
  | { kind: "sign received"; file: string; sha256: string };

export interface InboxItem {
  state: ItemState;
  /** What it is, in a few words: "Ley 245-2026", "P. del S. 53". */
  title: string;
  /** The body of law it belongs to, by its title. */
  body?: string;
  /** What it means for the lawyer, in plain words. */
  says: string;
  actions: NextAction[];
  /** Fingerprints, file paths and the tool's exact words: shown only under "Details", never as the instruction. */
  details: string[];
}

export interface Inbox {
  /** What the tool reported at start, and files it cannot read now. */
  problems: InboxItem[];
  needsYou: InboxItem[];
  /** Followed bills that are not yet law. */
  coming: InboxItem[];
  /** Bodies of law and laws in force. */
  done: InboxItem[];
}

/** How many items need the lawyer: the count on the Review button. */
export function waitingCount(inbox: Inbox): number {
  return inbox.problems.length + inbox.needsYou.length;
}

/**
 * Every fault the build reports at start, in the words the terminal prints
 * (main.ts prints exactly these): a law not in the register, a signature that
 * does not verify, a record refused.
 */
export function startUpProblems(build: LibraryBuild): { shortName: string; line: string }[] {
  return build.checkReport.bodiesOfLaw.flatMap((report) => [
    ...(report.definitionSetAside === undefined ? [] : [`${report.shortName}: ${report.definitionSetAside}`]),
    ...(report.problem === undefined ? [] : [`No text of ${report.shortName} is served: ${report.problem}`]),
    ...(report.amendments?.problems ?? []).map((problem) => `${report.shortName}: ${problem}`),
  ].map((line) => ({ shortName: report.shortName, line })));
}

/** The inbox, read from the files now. */
export async function readInbox(libraryDir: string, build: LibraryBuild): Promise<Inbox> {
  const inbox: Inbox = { problems: [], needsYou: [], coming: [], done: [] };
  const titles = new Map(build.checkReport.bodiesOfLaw.map((b) => [b.shortName, b.title]));
  const titleOf = (shortName: string) => titles.get(shortName) ?? shortName;
  const served = new Set(registersOf(build).map((r) => r.shortName));

  for (const { shortName, line } of startUpProblems(build)) {
    inbox.problems.push({ state: "Problem", title: "Found when the tool started", body: titleOf(shortName), says: "The tool reported this when it started. Open Details for its exact words.", actions: [], details: [line] });
  }

  // The laws each register enters, as its file now verifies.
  const key = await readVerificationKey(libraryDir);
  const registered = new Map<string, Set<string>>();
  for (const shortName of titles.keys()) {
    const verdict = await checkRegister(key, libraryDir, shortName);
    registered.set(shortName, new Set(verdict.kind === "verified" ? verdict.register.laws.map((l) => l.law) : []));
  }
  const inRegister = (shortName: string, law: string) => registered.get(shortName)?.has(law) === true;

  // Amendment records: each waits for approval, for the register, or is in force.
  const recorded = new Set<string>();
  for (const named of await listRecords(libraryDir)) {
    const href = `/review/${named.shortName}/${named.name}`;
    const review = await readForReview(libraryDir, named);
    if (review.kind !== "review") {
      const why = review.kind === "problem" ? review.problem : "it could not be found.";
      inbox.problems.push({ state: "Problem", title: "An amendment record that cannot be read", body: titleOf(named.shortName), says: "The tool cannot read this record, so nothing in it can be approved or applied.", actions: [], details: [`${named.shortName}/${named.name}.json: ${why}`] });
      continue;
    }
    const { record } = review;
    recorded.add(`${named.shortName}\n${record.law}`);
    const item = (state: ItemState, says: string): InboxItem => ({ state, title: record.law, body: titleOf(named.shortName), says, actions: [{ kind: "open", href, label: "Open the record" }], details: [`${named.shortName}/${named.name}.json`] });
    const waiting = review.operations.filter((o) => o.approvedOn === undefined).length;
    if (review.scan.kind !== "matches") inbox.problems.push(item("Problem", "The law's scan beside this record is missing or is not the one the record names, so it cannot be read or approved."));
    else if (waiting > 0) inbox.needsYou.push(item("Needs you", `Read the draft against the law's scan and approve it: ${waiting === 1 ? "1 change waits" : `${waiting} changes wait`} for your approval.`));
    else if (!review.inRegister) inbox.needsYou.push(item("Needs you", "Approved, but the law is not in the amendment register, so nothing in it applies until it is entered there and the register is signed."));
    else inbox.done.push(item("In force", "Approved and in the amendment register."));
  }

  // The watch: laws that passed and are not prepared, bills whose stage it cannot tell, notices to follow or dismiss, and bills on their way.
  for (const shortName of titles.keys()) {
    const body = titleOf(shortName);
    const read = await readWatchFile(libraryDir, shortName);
    if (read.kind === "missing") continue;
    if (read.kind === "unreadable") {
      inbox.problems.push({ state: "Problem", title: "The amendment watch's file cannot be read", body, says: "Nothing in it is used until it is mended.", actions: [], details: [`watch/${shortName}.json: ${read.reason}`] });
      continue;
    }
    const { pendingBills, notices } = read.contents;
    const shownNotices = notices.filter((n) => n.dismissed !== true);
    const passed = new Map<string, { bill: string; page?: string }>();
    for (const entry of [...pendingBills, ...shownNotices]) {
      if (entry.stage === "law" && entry.becameLaw !== undefined && !inRegister(shortName, entry.becameLaw.law)) passed.set(entry.becameLaw.law, { bill: entry.bill, ...(entry.page ? { page: entry.page } : {}) });
    }
    for (const [law, { bill, page }] of passed) {
      if (recorded.has(`${shortName}\n${law}`)) continue;
      inbox.needsYou.push({
        state: "Needs you",
        title: law,
        body,
        says: `Not prepared yet. ${bill} became ${law}, and it is not in the amendment register. Copy the request and give it to the agent, which drafts the record for you to approve.`,
        actions: [{ kind: "copy", label: "Copy the request for the agent", text: requestFor(law, bill, body, shortName, page) }],
        details: page ? [page] : [],
      });
    }
    for (const bill of pendingBills) {
      if (bill.stage === "law") continue;
      if (bill.page === undefined && bill.stage === undefined && bill.sentToGovernor === undefined) {
        inbox.needsYou.push({
          state: "Needs you",
          title: bill.bill,
          body,
          says: "The watch cannot tell where this bill stands: it has no page on the legislature's site to read. If it is still in the legislature, say so, and the watch stops counting it as a failed read.",
          actions: [{ kind: "press", path: "/watch/in-the-legislature", label: "It is still in the legislature", fields: [["in", shortName], ["bill", bill.bill]] }],
          details: [],
        });
        continue;
      }
      const stage = bill.stage ?? "sent to the Governor";
      inbox.coming.push({ state: "Being prepared", title: bill.bill, body, says: `Followed: ${stage}. Nothing to do until it becomes law.`, actions: [], details: bill.page ? [bill.page] : [] });
    }
    const entered = shownNotices.filter((n) => n.stage === "law" && n.becameLaw !== undefined && inRegister(shortName, n.becameLaw.law));
    if (entered.length > 0) {
      inbox.needsYou.push({
        state: "Needs you",
        title: entered.length === 1 ? "1 notice of a law already in the Library" : `${entered.length} notices of laws already in the Library`,
        body,
        says: `${entered.map((n) => `${n.bill} (${n.becameLaw?.law})`).join(", ")}: each is already in the amendment register. Clearing them dismisses them from the watch.`,
        actions: [{ kind: "press", path: "/watch/clear-entered", label: "Clear those already entered", fields: [["in", shortName]] }],
        details: [],
      });
    }
    for (const notice of shownNotices) {
      if (notice.stage === "law" && notice.becameLaw !== undefined) continue;
      inbox.needsYou.push({
        state: "Needs you",
        title: notice.bill,
        body,
        says: `A measure found by the watch: ${notice.title} Follow it if it touches provisions you hold, or dismiss it.`,
        actions: [
          { kind: "press", path: "/watch/follow", label: "Follow it", fields: [["in", shortName], ["page", notice.page]], ask: { name: "touches", label: "Provisions it touches, such as 40.2, 60" } },
          { kind: "press", path: "/watch/dismiss", label: "Dismiss it", fields: [["in", shortName], ["page", notice.page]] },
        ],
        details: [notice.page],
      });
    }
  }

  // PDFs that arrived unsigned: signed before an agent makes anything from them.
  for (const pdf of await unsignedPdfs(libraryDir)) {
    inbox.needsYou.push({
      state: "Needs you",
      title: "A new PDF to sign as received",
      says: "Sign it as received before an agent works on it. Compare its fingerprint, under Details, with the one its source gives, then type your passphrase.",
      actions: [{ kind: "sign received", file: pdf.file, sha256: pdf.sha256 }],
      details: [pdf.file, `SHA-256 fingerprint ${pdf.sha256}`],
    });
  }

  // Bodies of law: waiting to be turned on, or in force with the laws their registers enter.
  for (const [shortName, title] of titles) {
    const href = `/definition-review/${shortName}`;
    if (served.has(shortName)) {
      inbox.done.push({ state: "In force", title, says: "Served.", actions: [{ kind: "open", href, label: "Open its review page" }], details: [] });
      for (const law of registered.get(shortName) ?? []) {
        if (!recorded.has(`${shortName}\n${law}`)) inbox.done.push({ state: "In force", title: law, body: title, says: "In the amendment register.", actions: [], details: [] });
      }
    } else {
      inbox.needsYou.push({ state: "Needs you", title, says: "A new body of law waiting to be turned on: check it and sign its amendment register.", actions: [{ kind: "open", href, label: "Check it and sign" }], details: [] });
    }
  }
  return inbox;
}

/** The request the lawyer gives the agent for a law that passed and is not prepared yet. */
function requestFor(law: string, bill: string, body: string, shortName: string, page: string | undefined): string {
  return [
    `Prepare the amendment record for ${law} (${bill}), which amends the ${body} (${shortName}).`,
    `Follow docs/agents/prepare-an-amendment.md.${page ? ` Its page on the legislature's site: ${page}` : ""}`,
  ].join(" ");
}

/**
 * Every PDF in a sources folder, and every body of law's base PDF, that has
 * no signature file beside it, by its place in the library folder and its
 * fingerprint. A signature that is there and does not verify is the build's
 * to report, not this.
 */
export async function unsignedPdfs(libraryDir: string): Promise<{ file: string; sha256: string }[]> {
  const found = new Set<string>();
  for (const folder of await foldersIn(join(libraryDir, SOURCES_FOLDER))) {
    for (const name of await filesIn(join(libraryDir, SOURCES_FOLDER, folder))) if (name.toLowerCase().endsWith(".pdf")) found.add(join(libraryDir, SOURCES_FOLDER, folder, name));
  }
  for (const shortName of await foldersIn(join(libraryDir, BODIES_FOLDER))) {
    const dir = join(libraryDir, BODIES_FOLDER, shortName);
    const read = await readDefinition(dir);
    if (read.kind === "read" && read.definition.baseText.file.toLowerCase().endsWith(".pdf")) found.add(resolve(dir, read.definition.baseText.file));
  }
  const unsigned: { file: string; sha256: string }[] = [];
  for (const path of [...found].sort()) {
    const file = receivedPdfOf(libraryDir, relative(libraryDir, path));
    if (file === undefined || (await exists(signatureFileOf(path)))) continue;
    try {
      unsigned.push({ file, sha256: sha256Of(await readFile(path)) });
    } catch {
      // A PDF that cannot be read has nothing to sign; the build reports it when a definition names it.
    }
  }
  return unsigned;
}

/**
 * A PDF's place in the library folder, as the sign-as-received form names it, when it is one that may be
 * signed there: a PDF directly in a folder of sources/ or bodies/. Anything else, a path that leaves the
 * library folder included, is not.
 */
export function receivedPdfOf(libraryDir: string, file: string): string | undefined {
  const parts = file.split(/[\\/]/);
  if (parts.length !== 3 || ![SOURCES_FOLDER, BODIES_FOLDER].includes(parts[0]) || !isShortName(parts[1])) return undefined;
  if (!/^[^/\\]+\.pdf$/i.test(parts[2]) || parts[2].startsWith(".")) return undefined;
  const path = resolve(libraryDir, ...parts);
  return path.startsWith(resolve(libraryDir) + sep) ? parts.join("/") : undefined;
}

async function foldersIn(folder: string): Promise<string[]> {
  try {
    return (await readdir(folder, { withFileTypes: true })).filter((e) => e.isDirectory() && isShortName(e.name)).map((e) => e.name).sort();
  } catch {
    return [];
  }
}

async function filesIn(folder: string): Promise<string[]> {
  try {
    return (await readdir(folder, { withFileTypes: true })).filter((e) => e.isFile()).map((e) => e.name);
  } catch {
    return [];
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
