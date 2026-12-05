// The amendment watch (GLOSSARY.md; issue #1, "Amendment watch"; issue #27):
// a check of the legislature's record for measures that touch a body of law
// the Library holds. It is a script with fixed rules and no model in it
// (ADR 0002), and the tool's other kind of outside call (ADR 0001).
//
// For each body of law it searches the legislature's site for measures whose
// title names the body of law, in the words its definition gives
// (`measureTitles`), because the legislature's "amends" field is not always
// filled in. A measure found that the watch's file does not know becomes a
// notice. Then it re-reads the page of every bill and notice it follows that
// has not reached a final stage, to see whether its stage changed.
//
// It writes the watch's file and nothing else (watch.ts). It can set and
// clear flags and advance the "checked through" date; it never changes a
// provision's words, and it never writes the amendment register: a new law
// enters the register only when the lawyer signs it in.
//
// The "checked through" date advances only when every read for that body of
// law succeeded. A check with any failed read keeps what it did learn, records
// that it failed and why, and leaves the date where it was, so the date never
// claims more than was checked.
//
// It runs when the Reader is opened and the last check is more than a day old,
// and when the lawyer presses "check now". There is no schedule.

import { mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";

import { BODIES_FOLDER, type Library } from "./build.ts";
import { calendarDate } from "./calendar.ts";
import { readDefinition } from "./definition-file.ts";
import { billOfCode, codeOfBill, folded, sameMeasure, type FoundMeasure, type Legislature, type MeasureStage, type Read } from "./legislature.ts";
import { isObject } from "./record.ts";
import { writeInPlace } from "./write-in-place.ts";
import { LONGEST_FAILURE, LONGEST_MEASURE_TITLE, readWatch, readWatchFile, watchFilePath, type LastCheck, type Stage, type Watch } from "./watch.ts";

/** How old the last check may be before opening the Reader runs the watch again. */
const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Stages after which a measure's page is not read again. A veto is not one:
 * the legislature may override it, and the bill may still become law.
 */
const FINAL: readonly Stage[] = ["law"];

/** The amendment watch for one running tool: the watch's files as last read, and the check, when one is running. */
export class AmendmentWatch {
  /**
   * The watch's file for each body of law, as last read. The Reader and agent access read it; the watch replaces its
   * entries after each check. A rebuild puts a new map here (useLibrary), so a request handler of an earlier build
   * keeps the map it was made with, and only the current one is changed.
   */
  watch: Watch;
  /** Goes up by one each time a check ends, so the Reader's page is rendered again. */
  version = 0;
  private readonly libraryDir: string;
  private library: Library;
  private readonly legislature: Legislature;
  private readonly now: () => Date;
  private running: Promise<void> | undefined;
  /** The check a "check now" asked for while another was running, which starts when that one ends. */
  private next: Promise<void> | undefined;
  /**
   * Checks the watch's file for a body of law does not record: one whose
   * outcome could not be written there, or that stopped before it could be.
   * Each stands in for the file's last check, so the Reader says the check
   * failed, until a later check of that body of law is written.
   */
  private readonly unrecorded = new Map<string, LastCheck>();
  /** The last read-and-write of the watch's files this tool started, or the last publication of what they hold, which the next one waits for. */
  private writing: Promise<void> = Promise.resolve();

  constructor(libraryDir: string, library: Library, watch: Watch, legislature: Legislature, now: () => Date = () => new Date()) {
    this.libraryDir = libraryDir;
    this.library = library;
    this.watch = watch;
    this.legislature = legislature;
    this.now = now;
  }

  /**
   * Takes the Library a rebuild built (issue #191, 2a), and reads the watch's files again for it, in turn with every
   * edit and check's write: whatever finished while the Library was being built is kept, and anything that finishes
   * after is written to the new map. A check running goes on, and records as before.
   */
  useLibrary(library: Library): Promise<void> {
    return this.inTurn(async () => {
      const read = await readWatch(this.libraryDir, library);
      this.library = library;
      this.watch = read;
      this.keepUnrecorded();
      this.version++;
    });
  }

  /** A check whose outcome could not be written still says it failed; a file that cannot be read already says why nothing was recorded. */
  private keepUnrecorded(): void {
    for (const [shortName, last] of this.unrecorded) {
      const entry = this.watch.get(shortName);
      if (entry && entry.unreadable === undefined) entry.lastCheck = last;
    }
  }

  /** Whether a check is running now. */
  get isRunning(): boolean {
    return this.running !== undefined;
  }

  /**
   * Whether the last check is more than a day old: some body of law has no
   * check recorded, or its last one was more than a day ago. A body of law
   * whose watch file cannot be read is left out: the Reader reports the file,
   * and a check could not record anything in it.
   */
  isStale(): boolean {
    const now = this.now().getTime();
    return this.library.bodiesOfLaw.some((body) => {
      const entry = this.watch.get(body.shortName);
      if (entry?.unreadable !== undefined) return false;
      const at = entry?.lastCheck?.at;
      // abs: a last check dated in the future (a clock set wrong) must not stop the check for good.
      return at === undefined || Math.abs(now - new Date(at).getTime()) > DAY_MS;
    });
  }

  /** Starts a check, without waiting for it, when the last one is more than a day old and none is running. */
  runIfStale(): void {
    if (!this.running && !this.legislature.isOff && this.isStale()) void this.checkNow();
  }

  /**
   * Checks now. A check already running may have read the legislature's pages
   * before this was asked for, so one more check starts as soon as it ends,
   * and every "check now" asked for meanwhile waits for that one. Resolves
   * when the check that reads after the asking has ended; a check that fails
   * says so in the watch's files.
   */
  checkNow(): Promise<void> {
    if (this.running === undefined) return this.start();
    this.next ??= this.running.then(() => {
      this.next = undefined;
      // Any check running by now started after the asking.
      return this.running ?? this.start();
    });
    return this.next;
  }

  /**
   * Makes one change the lawyer could make by hand to a body of law's watch
   * file, from a button in the Review inbox: the file is read again, changed
   * and written whole, and what the Reader shows is read from it again. Says
   * why nothing was changed, when nothing was; a file that cannot be read is
   * never written.
   */
  edit(shortName: string, change: WatchEdit): Promise<string | undefined> {
    return this.inTurn(() => this.editNow(shortName, change));
  }

  /**
   * Runs one read-and-write of a watch file, or one reading of them all into
   * the map the Reader shows, after every other one this tool started has
   * ended, so a button pressed during a check, twice at once, or during a
   * rebuild never writes over another change, and the map never takes an older
   * reading than the files. Another copy of the tool, or an editor, is not held
   * back by this.
   */
  private inTurn<T>(write: () => Promise<T>): Promise<T> {
    const turn = this.writing.then(write);
    this.writing = turn.then(() => undefined, () => undefined);
    return turn;
  }

  private async editNow(shortName: string, change: WatchEdit): Promise<string | undefined> {
    const file = await readWatchFile(this.libraryDir, shortName);
    if (file.kind === "missing") return "This body of law has no watch file yet.";
    if (file.kind === "unreadable") return `The watch's file could not be read, so it was not changed: ${file.reason}`;
    const raw = parsedObject(file.text);
    const refused = change(raw);
    if (refused !== undefined) return refused;
    await writeAtomically(watchFilePath(this.libraryDir, shortName), `${JSON.stringify(raw, null, 2)}\n`);
    const entry = (await readWatch(this.libraryDir, this.library)).get(shortName);
    if (entry) {
      // A check whose outcome could not be written still says it failed.
      const last = this.unrecorded.get(shortName);
      if (last && entry.unreadable === undefined) entry.lastCheck = last;
      this.watch.set(shortName, entry);
    }
    this.version++;
    return undefined;
  }

  private start(): Promise<void> {
    const started = this.now();
    this.running = this.check(started)
      .catch((error: unknown) => {
        const reason = `the check stopped before it could be recorded: ${messageOf(error)}`;
        console.error(`The amendment watch ${reason}`);
        for (const body of this.library.bodiesOfLaw) this.unrecorded.set(body.shortName, { at: started.toISOString(), failed: cut(reason, LONGEST_FAILURE) });
      })
      .finally(async () => {
        await this.inTurn(async () => {
          const read = await readWatch(this.libraryDir, this.library).catch(() => undefined);
          if (read) for (const [shortName, entry] of read) this.watch.set(shortName, entry);
          this.keepUnrecorded();
        });
        this.running = undefined;
        this.version++;
      });
    return this.running;
  }

  private async check(started: Date): Promise<void> {
    const read = await Promise.all(
      this.library.bodiesOfLaw.map(async (body) => ({ shortName: body.shortName, titles: await measureTitlesOf(this.libraryDir, body.shortName), file: await readWatchFile(this.libraryDir, body.shortName) })),
    );
    // A definition refused since the build fails the check of its body of law alone.
    const bodies: { shortName: string; names: string[]; file: (typeof read)[number]["file"] }[] = [];
    for (const { shortName, titles, file } of read) {
      if (titles.kind === "read") {
        bodies.push({ shortName, names: titles.names, file });
        continue;
      }
      const failed = cut(`its definition is refused: ${titles.problem}`, LONGEST_FAILURE);
      this.unrecorded.set(shortName, { at: started.toISOString(), failed });
      console.error(`The amendment watch's check of ${shortName} failed: ${failed}`);
    }

    // First every read, for every body of law; then each file is read again and changed at once, so an edit
    // made by hand during the reads is kept.
    const searches = new Map<string, Read<FoundMeasure[]>>();
    for (const phrase of new Set(bodies.flatMap((b) => b.names))) searches.set(phrase, await this.legislature.search(phrase));
    const pages = new Set<string>();
    for (const body of bodies) {
      if (body.file.kind === "unreadable") continue;
      const found = foundFor(body.names, searches).measures;
      const known = body.file.kind === "read" ? [...body.file.contents.pendingBills, ...body.file.contents.notices] : [];
      for (const entry of known) {
        if (isSettled(entry)) continue;
        const page = entry.page ?? pageOf(entry.bill, found);
        if (page !== undefined) pages.add(page);
      }
      for (const measure of found) if (!known.some((entry) => isSame(entry, measure))) pages.add(measure.page);
    }
    const stages = new Map<string, Read<MeasureStage>>();
    for (const page of pages) stages.set(page, await this.legislature.stageOf(page));

    // Each body of law's outcome is recorded on its own: one that cannot be written stops none of the others.
    for (const body of bodies) {
      try {
        const outcome = await this.inTurn(() => this.record(body.shortName, foundFor(body.names, searches), stages, started));
        if (outcome.recorded) this.unrecorded.delete(body.shortName);
        else this.unrecorded.set(body.shortName, { at: started.toISOString(), failed: outcome.failed });
        if (outcome.failed !== undefined) console.error(`The amendment watch's check of ${body.shortName} failed: ${outcome.failed}`);
      } catch (error) {
        const failed = cut(`what it found could not be written to the watch's file: ${messageOf(error)}`, LONGEST_FAILURE);
        this.unrecorded.set(body.shortName, { at: started.toISOString(), failed });
        console.error(`The amendment watch's check of ${body.shortName} failed: ${failed}`);
      }
    }
  }

  /** Records what the reads found in one body of law's watch file. Says whether it was written, and why the check failed, when it did. */
  private async record(
    shortName: string,
    found: { measures: FoundMeasure[]; failures: string[] },
    stages: Map<string, Read<MeasureStage>>,
    started: Date,
  ): Promise<{ recorded: true; failed?: string } | { recorded: false; failed: string }> {
    const file = await readWatchFile(this.libraryDir, shortName);
    // A file that cannot be read is evidence of something; it is reported by the Reader and never overwritten.
    if (file.kind === "unreadable") return { recorded: false, failed: cut(`what it found could not be recorded, because the watch's file could not be read: ${file.reason}`, LONGEST_FAILURE) };
    const raw: Record<string, unknown> = file.kind === "read" ? parsedObject(file.text) : {};
    const failures = [...found.failures];
    const today = calendarDate(started);

    // Each bill and notice in the file, as its raw entry, so that fields the watch does not read are kept.
    const bills = rawList(raw, "pendingBills");
    const notices = rawList(raw, "notices");
    const contents = file.kind === "read" ? file.contents : { pendingBills: [], notices: [] };
    const entries = [
      ...contents.pendingBills.map((parsed, i) => ({ parsed, raw: bills[i], followed: true })),
      ...contents.notices.map((parsed, i) => ({ parsed, raw: notices[i], followed: false })),
    ];
    for (const { parsed, raw: entry, followed } of entries) {
      if (isSettled(parsed)) continue;
      const page = parsed.page ?? pageOf(parsed.bill, found.measures);
      if (page === undefined) {
        // The lawyer said it is still in the legislature, and the watch has no page of it to read: nothing failed.
        if (parsed.stage === "in the legislature") continue;
        failures.push(`${parsed.bill} was not found among the measures whose title names this body of law, so where it stands was not read. Enter its "page" on the legislature's site in the watch's file.`);
        continue;
      }
      const read = stages.get(page);
      if (read === undefined) failures.push(`${parsed.bill} was entered during the check, so where it stands was not read.`);
      else if (read.kind === "failed") failures.push(read.reason);
      else {
        const mismatch = wrongPageReason(parsed.bill, page, read.value);
        if (mismatch !== undefined) failures.push(mismatch);
        else if (followed && movedBack(parsed, read.value)) {
          // Fixed rules may misread a page whose wording changed; a flag is never cleared on such a reading.
          failures.push(`${parsed.bill} is entered as sent to the Governor, but its page, ${page}, shows no event sending it there, so it was left as entered. Read its page, and set its "stage" by hand if it is still in the legislature.`);
        } else Object.assign(entry, { page }, stageFields(read.value));
      }
    }

    for (const measure of found.measures) {
      if (entries.some(({ parsed }) => isSame(parsed, measure))) continue;
      const notice: Record<string, unknown> = { bill: billOfCode(measure.code), page: measure.page, title: cut(measure.title, LONGEST_MEASURE_TITLE) };
      if (measure.filedOn !== undefined) notice.filedOn = measure.filedOn;
      notice.foundOn = today;
      // A new notice takes a stage only from its own page; on any other, it is kept with no stage, and read again next time.
      const read = stages.get(measure.page);
      const mismatch = read?.kind === "read" ? wrongPageReason(billOfCode(measure.code), measure.page, read.value) : undefined;
      if (read?.kind === "read" && mismatch === undefined) Object.assign(notice, stageFields(read.value));
      else failures.push(mismatch ?? (read?.kind === "failed" ? read.reason : `${notice.bill} was found during the check, so where it stands was not read.`));
      notices.push(notice);
    }

    raw.pendingBills = bills;
    if (notices.length > 0) raw.notices = notices;
    if (failures.length === 0) raw.amendmentsCheckedThrough = today;
    raw.lastCheck = { at: started.toISOString(), ...(failures.length === 0 ? {} : { failed: summary(failures) }) };
    await writeAtomically(watchFilePath(this.libraryDir, shortName), `${JSON.stringify(raw, null, 2)}\n`);
    return failures.length === 0 ? { recorded: true } : { recorded: true, failed: summary(failures) };
  }
}

/**
 * The words a measure's title names a body of law by on the legislature's
 * site: its definition's `measureTitles`, or else its title and the names it
 * is cited by. The definition is read through the one reader (definition-file.ts).
 */
async function measureTitlesOf(libraryDir: string, shortName: string): Promise<{ kind: "read"; names: string[] } | { kind: "refused"; problem: string }> {
  const read = await readDefinition(join(libraryDir, BODIES_FOLDER, shortName));
  if (read.kind === "refused") return read;
  const { definition } = read;
  return { kind: "read", names: [...new Set(definition.measureTitles ?? [definition.title, ...definition.citedAs])] };
}

/**
 * The measures whose title names the body of law, from the searches for its
 * names, and the searches that failed. The legislature's search matches loosely,
 * so each title is checked here for one of the names, whole.
 */
function foundFor(names: string[], searches: Map<string, Read<FoundMeasure[]>>): { measures: FoundMeasure[]; failures: string[] } {
  const measures = new Map<string, FoundMeasure>();
  const failures: string[] = [];
  for (const name of names) {
    const read = searches.get(name);
    if (read === undefined) continue;
    if (read.kind === "failed") {
      failures.push(read.reason);
      continue;
    }
    for (const measure of read.value) {
      if (names.some((n) => folded(measure.title).includes(folded(n)))) measures.set(measure.page, measure);
    }
  }
  return { measures: [...measures.values()], failures };
}

/** Whether a bill or notice needs no more reading: it reached a final stage, or the lawyer dismissed it. */
function isSettled(entry: { stage?: Stage; dismissed?: boolean }): boolean {
  return entry.dismissed === true || (entry.stage !== undefined && FINAL.includes(entry.stage));
}

/** The page of the measure a bill's number names, among those found. */
function pageOf(bill: string, found: FoundMeasure[]): string | undefined {
  const code = codeOfBill(bill);
  return code === undefined ? undefined : found.find((measure) => sameMeasure(measure.code, code))?.page;
}

/** Whether an entry in the watch's file is the measure found: the same page, or the same number. */
function isSame(entry: { bill: string; page?: string }, measure: FoundMeasure): boolean {
  if (entry.page !== undefined) return entry.page === measure.page;
  const code = codeOfBill(entry.bill);
  return code !== undefined && sameMeasure(code, measure.code);
}

/**
 * Why a page read for a bill is not that bill's own page, when it is not: the
 * number in its heading names another measure, or the bill's number cannot be
 * compared with it. A stage is never taken from such a page, even one entered
 * by hand: a stage taken from another measure's page would put its law under
 * this bill.
 */
function wrongPageReason(bill: string, page: string, read: MeasureStage): string | undefined {
  const code = codeOfBill(bill);
  if (code === undefined) {
    return `${bill} is not a measure's number the watch can compare with its page, ${page}, so where it stands was not read from it. Write its "bill" as the legislature prints it, such as "P. de la C. 887", or as the legislature's site numbers it, such as "PC0887".`;
  }
  return sameMeasure(code, read.code) ? undefined : `${page} is the page of ${billOfCode(read.code)}, not of ${bill}.`;
}

/** What the watch writes of where a measure stands. */
function stageFields(stage: MeasureStage): Record<string, unknown> {
  return {
    stage: stage.stage,
    ...(stage.sentToGovernor === undefined ? {} : { sentToGovernor: stage.sentToGovernor }),
    ...(stage.becameLaw === undefined ? {} : { becameLaw: stage.becameLaw }),
  };
}

/** The reasons a check failed, as one line short enough to keep: as many whole reasons as fit, and how many more there were. */
function summary(failures: string[]): string {
  const reasons = failures.map((f) => f.replace(/\s+/g, " "));
  for (let shown = reasons.length; shown > 1; shown--) {
    const more = shown < reasons.length ? ` (and ${reasons.length - shown} more)` : "";
    const line = `${reasons.slice(0, shown).join(" ")}${more}`;
    if (line.length <= LONGEST_FAILURE) return line;
  }
  const more = reasons.length > 1 ? ` (and ${reasons.length - 1} more)` : "";
  return `${cut(reasons[0], LONGEST_FAILURE - more.length)}${more}`;
}

function messageOf(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ");
}

/** Text no longer than the watch's file keeps it: whole, or its start, marked as cut. */
function cut(text: string, longest: number): string {
  return text.length <= longest ? text : `${text.slice(0, longest - 1)}…`;
}

/**
 * Whether a reading puts a followed bill back before the Governor: it was
 * entered as sent to the Governor (by the watch, or by hand with no stage),
 * and its page now shows no event sending it there.
 */
function movedBack(entry: { stage?: Stage; sentToGovernor?: string }, read: MeasureStage): boolean {
  const entered = entry.stage === undefined || entry.stage === "sent to the Governor";
  return entered && read.stage === "in the legislature";
}

/** A watch file's text, already checked by readWatchFile, as an object whose fields can be changed. */
function parsedObject(text: string): Record<string, unknown> {
  const value: unknown = JSON.parse(text);
  return isObject(value) ? value : {};
}

/** The objects in a list in the watch file. readWatchFile has checked that each one is an object. */
function rawList(raw: Record<string, unknown>, key: string): Record<string, unknown>[] {
  const list = raw[key];
  return Array.isArray(list) ? list.filter(isObject) : [];
}

/** Writes a file whole or not at all: another reader never sees half of it. */
async function writeAtomically(path: string, text: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeInPlace(path, text);
}

/** One change to a watch file's contents, as parsed: makes it, or says why it cannot be made. */
export type WatchEdit = (raw: Record<string, unknown>) => string | undefined;

/** The notice of the measure at this page that is not dismissed. */
function noticeAt(raw: Record<string, unknown>, page: string): Record<string, unknown> | undefined {
  return rawList(raw, "notices").find((n) => n.page === page && n.dismissed !== true);
}

const NO_SUCH_NOTICE = "No notice of that measure waits in the watch's file. Open the Review page again.";

/** Dismisses a notice, as the lawyer would by writing "dismissed": true on it. It stays in the file, so it is not found again. */
export function dismissNotice(page: string): WatchEdit {
  return (raw) => {
    const notice = noticeAt(raw, page);
    if (notice === undefined) return NO_SUCH_NOTICE;
    notice.dismissed = true;
    return undefined;
  };
}

/** Follows a notice: moves it to the bills the file follows, with the provisions it touches, as the lawyer would by hand. */
export function followNotice(page: string, touches: { identity: string; addressAtTheTime: string }[]): WatchEdit {
  return (raw) => {
    const notice = noticeAt(raw, page);
    if (notice === undefined) return NO_SUCH_NOTICE;
    if (touches.length === 0) return "Name at least one provision it touches.";
    raw.notices = rawList(raw, "notices").filter((n) => n !== notice);
    raw.pendingBills = [...rawList(raw, "pendingBills"), { ...notice, touches }];
    return undefined;
  };
}

/** Dismisses every notice of a law already in the amendment register. */
export function clearEnteredNotices(laws: ReadonlySet<string>): WatchEdit {
  return (raw) => {
    const entered = rawList(raw, "notices").filter((n) => n.dismissed !== true && n.stage === "law" && isObject(n.becameLaw) && laws.has(String(n.becameLaw.law)));
    if (entered.length === 0) return "No notice of a law already in the amendment register waits in the watch's file.";
    for (const notice of entered) notice.dismissed = true;
    return undefined;
  };
}

/** Sets a followed bill with no page and no stage as still in the legislature, as the lawyer would by hand. */
export function stillInTheLegislature(bill: string): WatchEdit {
  return (raw) => {
    const entry = rawList(raw, "pendingBills").find((b) => b.bill === bill && b.page === undefined && b.stage === undefined);
    if (entry === undefined) return "No followed bill by that number waits with no stage in the watch's file. Open the Review page again.";
    entry.stage = "in the legislature";
    return undefined;
  };
}
