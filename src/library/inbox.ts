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
import { DEFINITION_FILE, readDefinition } from "./definition-file.ts";
import { readVerificationKey } from "./keys.ts";
import { checkRegister, languagesOf, type Language, type RegisterContents } from "./register.ts";
import { isShortName, listRecords, readForReview, type RecordUnderReview } from "./review.ts";
import { registersOf } from "./served.ts";
import { sha256Of, signatureFileOf } from "./signed-base-text.ts";
import { readWatchFile } from "./watch.ts";
import { stillAsRead } from "./files-read.ts";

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
  /** Measures the watch found, each to follow or dismiss: shown folded under "Needs you", and counted as one item. */
  notices: InboxItem[];
  /** Followed bills that are not yet law, and PDFs nothing uses. */
  coming: InboxItem[];
  /** Bodies of law and laws in force. */
  done: InboxItem[];
}

/** What every item whose files changed since the last build says, with the button that builds the Library again (issue #191, 2d). */
const BUILD_AGAIN = "Build the Library again, on the Review page, to serve what is on disk now.";
const BUILD_AGAIN_ACTION: NextAction = { kind: "press", path: "/rebuild", label: "Build the Library again", fields: [] };

/** How many items need the lawyer: the count on the Review button. */
export function waitingCount(inbox: Inbox): number {
  return inbox.problems.length + inbox.needsYou.length + (inbox.notices.length > 0 ? 1 : 0);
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
  const inbox: Inbox = { problems: [], needsYou: [], notices: [], coming: [], done: [] };
  const titles = new Map(build.checkReport.bodiesOfLaw.map((b) => [b.shortName, b.title]));
  // A body of law whose folder was added since the Library was last built is listed too, by its definition's title.
  for (const shortName of await foldersIn(join(libraryDir, BODIES_FOLDER))) {
    if (titles.has(shortName)) continue;
    const read = await readDefinition(join(libraryDir, BODIES_FOLDER, shortName));
    titles.set(shortName, read.kind === "read" ? read.definition.title : shortName);
  }
  const titleOf = (shortName: string) => titles.get(shortName) ?? shortName;

  for (const { shortName, line } of startUpProblems(build)) {
    inbox.problems.push({ state: "Problem", title: "Found when the Library was built", body: titleOf(shortName), says: "The tool reported this when it last built the Library. Open Details for its exact words. Once it is mended, build the Library again.", actions: [BUILD_AGAIN_ACTION], details: [line] });
  }

  // The laws each register enters, as its file now verifies.
  const key = await readVerificationKey(libraryDir);
  const registered = new Map<string, { law: string; inBaseText: boolean }[]>();
  // What the running build serves of each body of law, against the files now: the ground of every "In force".
  const bodies = new Map<string, BodyAsServed>();
  for (const shortName of titles.keys()) {
    bodies.set(shortName, await bodyAsServed(libraryDir, build, shortName));
    const verdict = await checkRegister(key, libraryDir, shortName);
    if (verdict.kind !== "verified") continue;
    const [language] = languagesOf(verdict.register);
    registered.set(shortName, verdict.register.laws.map((l) => ({ law: l.law, inBaseText: language !== undefined && l.includedInBaseText[language] === true })));
  }
  const bodyOf = (shortName: string): BodyAsServed => bodies.get(shortName) ?? { kind: "not built", current: false, signedOnDisk: false };
  const inRegister = (shortName: string, law: string) => registered.get(shortName)?.some((l) => l.law === law) === true;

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
    const standing = standingOf(review, bodyOf(named.shortName));
    const item: InboxItem = {
      state: standing.state,
      says: standing.says,
      title: record.law,
      body: titleOf(named.shortName),
      actions: [{ kind: "open", href, label: "Open the record" }, ...(standing.buildAgain ? [BUILD_AGAIN_ACTION] : [])],
      details: [`${named.shortName}/${named.name}.json`, ...standing.details],
    };
    (standing.state === "Problem" ? inbox.problems : standing.state === "In force" ? inbox.done : inbox.needsYou).push(item);
  }
  const unreadable = new Set(inbox.problems.filter((p) => p.title === "An amendment record that cannot be read").map((p) => p.body));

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
      if (bill.stage === "law" && bill.becameLaw !== undefined) continue;
      if (bill.stage === "law") {
        // The watch reads a law's page no more, so only the lawyer can say which law it became.
        inbox.problems.push({
          state: "Problem",
          title: bill.bill,
          body,
          says: `The watch file says ${bill.bill} became law, but not which law, so it cannot be prepared or counted. Read its page on the legislature's site, then enter the law and the day in its "becameLaw" in the watch file.`,
          actions: bill.page ? [{ kind: "open", href: bill.page, label: "Open its page on the legislature's site" }] : [],
          details: [`watch/${shortName}.json`],
        });
        continue;
      }
      if (bill.page === undefined && bill.stage === undefined && bill.sentToGovernor === undefined) {
        inbox.needsYou.push({
          state: "Needs you",
          title: bill.bill,
          body,
          says: "The watch cannot tell where this bill stands: its entry in the watch file gives no page on the legislature's site to read. If it is still in the legislature, say so, and the watch stops counting it as a failed read.",
          actions: [{ kind: "press", path: "/watch/in-the-legislature", label: "It is still in the legislature", fields: [["in", shortName], ["bill", bill.bill]] }],
          details: [],
        });
        continue;
      }
      if (bill.stage === undefined && bill.sentToGovernor === undefined) {
        // A page alone says nothing of where the bill stands: the watch reads it at the next check.
        inbox.needsYou.push({
          state: "Needs you",
          title: bill.bill,
          body,
          says: "The watch has not read where this bill stands yet. Check the legislature now, and the watch reads its page.",
          actions: [{ kind: "press", path: "/watch/check", label: "Check the legislature now", fields: [] }],
          details: bill.page ? [bill.page] : [],
        });
        continue;
      }
      // A bill entered by hand with the day it went to the Governor, and no stage, is taken as sent to the Governor (watch.ts).
      const stage = bill.stage ?? `sent to the Governor on ${bill.sentToGovernor}`;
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
      inbox.notices.push({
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

  // PDFs that arrived unsigned. One the lawyer put in by hand is signed as received. One an agent has already
  // prepared a body of law from is signed on that body's review page, with its amendment register, by one passphrase
  // entry (issue #192): the body's own item below says so.
  const preparedUnsigned = new Map<string, string[]>();
  for (const pdf of await unsignedPdfs(libraryDir)) {
    if (pdf.unused) {
      // A PDF kept beside a body of law's sources that its definition does not name: no agent worked on it, and none of it is served.
      inbox.coming.push({
        state: "Being prepared",
        title: "A PDF that nothing uses",
        body: titleOf(pdf.preparedFor ?? ""),
        says: "It is kept beside the sources of a body of law the Library already holds. It is not signed and no definition names it, so none of it is served. Nothing to do. To bring it in as a new edition, sign it at the terminal first, with the command under Details.",
        actions: [],
        details: [pdf.file, `SHA-256 fingerprint ${pdf.sha256}`, `npm run passphrase -- sign library/${pdf.file}`],
      });
      continue;
    }
    if (pdf.preparedFor !== undefined) {
      preparedUnsigned.set(pdf.preparedFor, [...(preparedUnsigned.get(pdf.preparedFor) ?? []), pdf.file, `SHA-256 fingerprint ${pdf.sha256}`]);
      continue;
    }
    inbox.needsYou.push({
      state: "Needs you",
      title: "A new PDF to sign as received",
      says: "Sign it as received before an agent works on it. Compare its fingerprint, under Details, with the one its source gives, then type your passphrase.",
      actions: [{ kind: "sign received", file: pdf.file, sha256: pdf.sha256 }],
      details: [pdf.file, `SHA-256 fingerprint ${pdf.sha256}`],
    });
  }

  // Bodies of law, and each law their registers enter that has no record of its own.
  for (const [shortName, title] of titles) {
    const href = `/definition-review/${shortName}`;
    const body = bodyOf(shortName);
    let standing = bodyStanding(body);
    const unsigned = preparedUnsigned.get(shortName);
    if (unsigned !== undefined) {
      const signOnce = "On its review page, compare the pages the page check flags, then type your passphrase once: it signs the PDF and its amendment register together. Compare the PDF's fingerprint, under Details, with the one your agent reported.";
      // shortcut: one whose signed register verifies is in force, and replacing its base PDF waits for newer compilations (issue #192, slice 5).
      const inForce = (await checkRegister(await readVerificationKey(libraryDir), libraryDir, shortName)).kind === "verified";
      const says = inForce
        ? `${standing.says} Its PDF is not signed yet. Replacing the base PDF of a body of law in force is not supported yet: put back the PDF it was signed with.`
        : standing.says.startsWith("A new body of law")
          ? `A new body of law waiting to be turned on, from a PDF not signed yet. ${signOnce}`
          : `${standing.says} Its PDF is not signed yet. ${signOnce}`;
      standing = { ...standing, says, details: [...unsigned, ...standing.details] };
    }
    const actions: NextAction[] = standing.says.startsWith("A new body of law") ? [{ kind: "open", href, label: "Check it and sign" }] : [{ kind: "open", href, label: "Open its review page" }];
    if (standing.buildAgain) actions.push(BUILD_AGAIN_ACTION);
    (standing.state === "Problem" ? inbox.problems : standing.state === "In force" ? inbox.done : inbox.needsYou).push({ state: standing.state, says: standing.says, details: standing.details, title, actions });

    for (const { law, inBaseText } of registered.get(shortName) ?? []) {
      if (recorded.has(`${shortName}\n${law}`)) continue;
      const item = (state: ItemState, says: string, details: string[] = [], actions: NextAction[] = []): InboxItem => ({ state, title: law, body: title, says, actions, details });
      if (body.kind === "not built") continue;
      if (!body.current) {
        inbox.needsYou.push(item("Needs you", `In the amendment register, but the files of this body of law have changed since the Library was last built. ${BUILD_AGAIN}`, [], [BUILD_AGAIN_ACTION]));
        continue;
      }
      if (body.kind === "failed") {
        inbox.problems.push(item("Problem", "In the amendment register, but none of this body of law's text is served: the tool refused it when it last built the Library. Open Details for why.", [body.problem]));
      } else if (inBaseText) {
        // Current, so the build read this very register: it serves the base text that holds the law.
        inbox.done.push(item("In force", "In the amendment register, and already in the base text."));
      } else if (unreadable.has(title)) {
        inbox.problems.push(item("Problem", "In the amendment register, but not served: no record of it can be read, and a record of this body of law cannot be read. It may be this law's: open Details of that record's problem."));
      } else {
        inbox.needsYou.push(
          item("Needs you", `Not prepared yet. ${law} is in the amendment register but has no record, so its changes are not served. Copy the request and give it to the agent, which drafts the record for you to approve.`, [], [
            { kind: "copy", label: "Copy the request for the agent", text: requestFor(law, undefined, title, shortName, undefined) },
          ]),
        );
      }
    }
  }
  return inbox;
}

/** Where a record stands: one calculation for the Review inbox and the record's own review page, fed with what the running build applied and refused. */
export interface Standing {
  state: ItemState;
  says: string;
  /** The build's own words, when it refused the law. */
  details: string[];
  /** Whether building the Library again is the next step: its files changed since the last build, or a refusal may be mended. */
  buildAgain?: true;
}

export function standingOf(review: RecordUnderReview, body: BodyAsServed): Standing {
  const waiting = review.operations.filter((o) => o.approvedOn === undefined).length;
  const law = review.record.law;
  const stand = (state: ItemState, says: string, details: string[] = [], buildAgain = false): Standing => ({ state, says, details, ...(buildAgain ? { buildAgain } : {}) });
  if (review.scan.kind !== "matches") return stand("Problem", "The law's scan beside this record is missing or is not the one the record names, so it cannot be read or approved.");
  if (review.operations.length === 0 || review.skipped.length > 0) {
    return stand("Problem", "The record holds changes of a kind the tool cannot apply, or none at all, so it cannot be applied whole. Open Details for which.", review.skipped);
  }
  if (waiting > 0) return stand("Needs you", `Read each wording against the law's scan and approve it: ${waiting === review.operations.length ? "" : `${waiting} of ${review.operations.length} `}${waiting === 1 ? "change waits" : "changes wait"} for your approval.`);
  if (!review.inRegister) return stand("Needs you", "Approved, but the law is not in the amendment register, so nothing in it applies until it is entered there and the register is signed.");
  if (!body.current) return stand("Needs you", `Approved and in the amendment register, but the files of this body of law have changed since the Library was last built, so what is served may not be this. ${BUILD_AGAIN}`, [], true);
  if (body.kind !== "served") return stand("Problem", "Approved and in the amendment register, but none of this body of law's text is served: the tool refused it when it last built the Library. Open Details for why.", body.kind === "failed" ? [body.problem] : []);
  const refused = body.refusals.filter((p) => names(p, law));
  if (refused.length > 0) return stand("Problem", "Approved and in the amendment register, but when the tool last built the Library it did not apply this law. Open Details for why. Once it is mended, build the Library again.", refused, true);
  // The build read exactly these files: In force only when it applied every operation of the record, and nothing else under the law's name.
  const applied = body.applied.get(law) ?? new Set<string>();
  const onDisk = new Set(review.operations.map((o) => o.fingerprint));
  const whole = applied.size === onDisk.size && [...onDisk].every((f) => applied.has(f)) && body.register.laws.some((l) => l.law === law);
  if (whole) return stand("In force", "Approved, in the amendment register, and served. Nothing here waits for you.");
  return stand("Problem", "Approved and in the amendment register, but when the tool last built the Library it did not apply all of this record. Build the Library again once it is mended.", [], true);
}

/** Where a body of law stands: one calculation for the Review inbox and its definition's review page. */
export function bodyStanding(body: BodyAsServed): Standing {
  if (body.kind === "served") return body.current ? { state: "In force", says: "Served.", details: [] } : { state: "Needs you", says: `Served, but the files it was built from have changed since the Library was last built. ${BUILD_AGAIN}`, details: [], buildAgain: true };
  if (body.signedOnDisk && !body.current) return { state: "Needs you", says: `Its files have changed since the Library was last built, and its amendment register is signed. ${BUILD_AGAIN}`, details: [], buildAgain: true };
  if (body.kind === "failed" && body.signedOnDisk) return { state: "Problem", says: "None of its text is served: the tool refused it when it last built the Library. Open Details for why.", details: [body.problem] };
  return { state: "Needs you", says: "A new body of law waiting to be turned on: check it and sign its amendment register.", details: [] };
}

/**
 * What the running build serves of one body of law, set against the files on disk now: the one ground for
 * every "In force". It is current only when every file the build read for it (files-read.ts) is on disk with
 * the same bytes, and no such file has been added or removed. A body it serves carries the register it read,
 * the operations it applied by law and fingerprint, and what it refused.
 */
export type BodyAsServed =
  | { kind: "served"; current: boolean; register: RegisterContents; language: Language; applied: ReadonlyMap<string, ReadonlySet<string>>; refusals: string[] }
  /** The build read it and serves none of its text. */
  | { kind: "failed"; current: boolean; problem: string; signedOnDisk: boolean }
  /** Added since the Library was last built. */
  | { kind: "not built"; current: false; signedOnDisk: boolean };

export async function bodyAsServed(libraryDir: string, build: LibraryBuild, shortName: string): Promise<BodyAsServed> {
  const report = build.checkReport.bodiesOfLaw.find((b) => b.shortName === shortName);
  const signedOnDisk = (await checkRegister(await readVerificationKey(libraryDir), libraryDir, shortName)).kind === "verified";
  if (report === undefined) return { kind: "not built", current: false, signedOnDisk };
  const current = report.filesRead !== undefined && (await stillAsRead(report.filesRead));
  const served = registersOf(build).some((r) => r.shortName === shortName);
  if (!served || report.register === undefined || report.language === undefined) return { kind: "failed", current, problem: report.problem ?? "Its text is not served.", signedOnDisk };
  const applied = new Map<string, Set<string>>();
  for (const a of report.amendments?.applied ?? []) applied.set(a.law, (applied.get(a.law) ?? new Set()).add(a.fingerprint));
  return { kind: "served", current, register: report.register, language: report.language, applied, refusals: report.amendments?.problems ?? [] };
}

/** Whether a message names this law, and not another whose name begins the same: "Ley 3-2026", not "Ley 3-20261". */
function names(message: string, law: string): boolean {
  return new RegExp(`(^|[^\\p{L}\\p{N}-])${law.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}-])`, "u").test(message);
}

/** The request the lawyer gives the agent for a law that passed and is not prepared yet. */
function requestFor(law: string, bill: string | undefined, body: string, shortName: string, page: string | undefined): string {
  return [
    `Prepare the amendment record for ${law}${bill === undefined ? "" : ` (${bill})`}, which amends the ${body} (${shortName}).`,
    `Follow docs/agents/prepare-an-amendment.md.${page ? ` Its page on the legislature's site: ${page}` : ""}`,
  ].join(" ");
}

/**
 * Every PDF in a sources folder, and every body of law's base PDF, that has
 * no signature file beside it, by its place in the library folder and its
 * fingerprint. A signature that is there and does not verify is the build's
 * to report, not this.
 */
export async function unsignedPdfs(libraryDir: string): Promise<{ file: string; sha256: string; preparedFor?: string; unused?: true }[]> {
  // Each PDF, with the body of law an agent has prepared from it or beside it, if any.
  const found = new Map<string, string | undefined>();
  for (const folder of await foldersIn(join(libraryDir, SOURCES_FOLDER))) {
    const prepared = (await isPrepared(libraryDir, folder)) ? folder : undefined;
    for (const name of await filesIn(join(libraryDir, SOURCES_FOLDER, folder))) if (name.toLowerCase().endsWith(".pdf")) found.set(join(libraryDir, SOURCES_FOLDER, folder, name), prepared);
  }
  // The base PDF each readable definition names, and the bodies of law whose definition reads: only there is it known which PDF was worked on.
  const named = new Set<string>();
  const readable = new Set<string>();
  for (const shortName of await foldersIn(join(libraryDir, BODIES_FOLDER))) {
    const dir = join(libraryDir, BODIES_FOLDER, shortName);
    const read = await readDefinition(dir);
    if (read.kind !== "read") continue;
    readable.add(shortName);
    if (!read.definition.baseText.file.toLowerCase().endsWith(".pdf")) continue;
    named.add(resolve(dir, read.definition.baseText.file));
    found.set(resolve(dir, read.definition.baseText.file), shortName);
  }
  const unsigned: { file: string; sha256: string; preparedFor?: string; unused?: true }[] = [];
  for (const [path, preparedFor] of [...found].sort(([a], [b]) => (a < b ? -1 : 1))) {
    const file = relative(libraryDir, path).split(sep).join("/");
    if (file.startsWith("..") || (await exists(signatureFileOf(path)))) continue;
    try {
      unsigned.push({ file, sha256: sha256Of(await readFile(path)), ...(preparedFor === undefined ? {} : { preparedFor }), ...(preparedFor !== undefined && readable.has(preparedFor) && !named.has(path) ? { unused: true as const } : {}) });
    } catch {
      // A PDF that cannot be read has nothing to sign; the build reports it when a definition names it.
    }
  }
  return unsigned;
}

/** Whether an agent has begun to prepare a body of law: a definition of it exists, readable or not. */
export async function isPrepared(libraryDir: string, shortName: string): Promise<boolean> {
  return exists(join(libraryDir, BODIES_FOLDER, shortName, DEFINITION_FILE));
}

/**
 * A PDF's place in the library folder, as the sign-as-received form names it, when it is one that may be
 * signed there: a PDF directly in a folder of sources/. Anything else, a path that leaves the library folder
 * included, is not. Whether its body of law is already prepared is the caller's to check.
 */
export function receivedPdfOf(libraryDir: string, file: string): string | undefined {
  const parts = file.split(/[\\/]/);
  if (parts.length !== 3 || parts[0] !== SOURCES_FOLDER || !isShortName(parts[1])) return undefined;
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
