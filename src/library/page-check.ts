// The page check (issue #89; GLOSSARY.md): OCR reads every page of a base
// PDF, and each page where it sees wording the page's reading does not have at
// that place is flagged, for the lawyer to compare by eye on the review page.
//
// Wording a PDF draws as a picture or as shapes is in neither of the build's
// text readings, so the mechanical check cannot see it missing. Here each page
// is rendered by poppler (300 dpi, greyscale) and read by Tesseract in the base text's language
// as a single column (--psm 4). What OCR reads, and the page's reading with
// its layout kept (poppler's, as the split reads it, before any line is set
// aside), are each made into one run of letters and digits, accents and
// capitals folded, spaces and punctuation dropped, and the two runs are lined
// up in order, character by character. Every occurrence counts on its own, so
// a phrase printed twice and read once is found missing; and with spaces
// dropped, two words OCR runs together still line up.
//
// A page is flagged wherever two characters OCR sees, left without a match in
// the reading, stand within NEARBY characters of each other, even when the
// alignment splits a missing "36" into a lone "3" and a lone "6". A single
// unmatched character with none other that near is not flagged: OCR adds such
// characters where none are printed. A page read in another order, such as two
// columns read across, leaves long runs unmatched and is flagged. The rule and
// its numbers are fixed here; a definition cannot change them.
//
// OCR's words only raise flags (ADR 0002). They are shown on the review page,
// marked as machine-read, and are never served as the Library's text, stored,
// written to a file or put in any answer of agent access. The check depends only on the base PDF's bytes, whose
// signed fingerprint the caller has verified, and it is held in this process's
// memory, never read from a file (ADR 0004). The lawyer's marks that a flagged
// page was compared are kept in a git-ignored folder, one file per base PDF
// fingerprint (issue #191, 2b), so a restart keeps them; they are a
// convenience only. Anything on this computer can write that file, so a mark
// read back from it is "marked earlier" and counts toward signing only once the
// lawyer keeps it with a press on the review page in this run of the tool. A
// mark counts only for the base PDF it was made on, and a signing still needs
// every flagged page marked.
//
// Only pages whose words can be in the Library are asked of the lawyer (issue
// #195, slice A). A page an exclusion rule sets aside whole (it names the page
// and none of a line, a "from" or an "until") serves nothing, so a flag on it is shown
// apart and neither needs a mark nor blocks signing. OCR still reads it, and
// the flags still depend only on the bytes; which pages are set aside whole is
// asked of the definition each time the state is read, because the check is
// held per PDF and outlives a change to the definition. The lawyer may instead
// mark a flagged page as not matching, with a short note: such a mark blocks
// signing until it is withdrawn, and one read back from the file blocks at
// once, as blocking is the safe direction.
//
// The same OCR reads an amending law's scan for its review page (issue #191,
// 2c): shown beside the record's draft for comparison only, held in memory,
// and never served or saved as wording (ADR 0002).

import { mkdir, readFile } from "node:fs/promises";
import { availableParallelism } from "node:os";
import { join } from "node:path";

import type { SetAsideRule } from "./definition.ts";
import type { SetAsideKind } from "./lines.ts";
import type { Language } from "./register.ts";
import { runPoppler } from "./pdf.ts";
import { pagesOf } from "./review.ts";
import { writeInPlace } from "./write-in-place.ts";

/** Where the lawyer's page marks are kept, in the library folder: one file per base PDF fingerprint, git-ignored. */
export const PAGE_MARKS_FOLDER = ".page-marks";

/** How finely each page is rendered for OCR. */
const RESOLUTION = "300";
/** How near, in OCR's run of letters and digits, two unmatched characters stand for the page to be flagged. */
const NEARBY = 20;
/** The most cells a page's alignment may take; a longer page is flagged whole rather than lined up. */
const MOST_CELLS = 64_000_000;

/** A word OCR read, or the spacing between two, with whether it holds a character that raised a flag. */
export interface MachineReadWord {
  text: string;
  unfound: boolean;
}

/** A page the check flagged, with its reading and what OCR read on it. */
export interface FlaggedPage {
  page: number;
  /** The page's reading, with its layout kept, as the split reads it. */
  reading: string;
  /** What OCR read, in order, spacing kept: machine-read, for comparison only. */
  machineRead: MachineReadWord[];
  /** Why the page is flagged whole rather than where: it was too long to line up, or OCR could not read it. */
  whole?: string;
}

/** The pages an exclusion rule sets aside whole, by the rule's name: nothing on them is served (issue #195). */
export interface PagesSetAsideWhole {
  rule: string;
  first: number;
  last: number;
}

/** The pages each exclusion rule with pages and none of `line`, `from` or `until` sets aside whole, from a build's report of its rules. */
export function pagesSetAsideWhole(setAside: readonly { kind: SetAsideKind; rule: SetAsideRule }[]): PagesSetAsideWhole[] {
  return setAside.flatMap(({ kind, rule }) => (kind === "exclusion" && rule.pages && !rule.line && !rule.from && !rule.until ? [{ rule: rule.name, ...rule.pages }] : []));
}

/** The longest note the lawyer may give with a page marked as not matching, in characters. */
export const MISMATCH_NOTE_LIMIT = 500;

/** Where one body of law's page check stands, for the base PDF with the fingerprint asked about, with that PDF's file name. */
export type PageCheckState = (Exclude<PageCheckProgress, { kind: "finished" }> | FinishedCheck) & { file: string };

/**
 * A finished check. `flagged` are the pages to compare; `setAsideWhole` are flagged pages an exclusion rule sets aside
 * whole, which ask nothing of the lawyer. `compared` counts toward signing; `earlier` are pages the marks file says were
 * compared, not counted until the lawyer keeps them; `mismatched` are pages the lawyer marked as not matching, with the
 * note given, which block signing.
 */
type FinishedCheck = {
  kind: "finished";
  pages: number;
  flagged: FlaggedPage[];
  setAsideWhole: (FlaggedPage & { rule: PagesSetAsideWhole })[];
  compared: ReadonlySet<number>;
  earlier: ReadonlySet<number>;
  mismatched: ReadonlyMap<number, string>;
};

type PageCheckProgress = { kind: "running"; pages: number; read: number } | { kind: "finished"; pages: number; flagged: FlaggedPage[] } | { kind: "cannot run"; problem: string };

/** Tesseract's name for each base text language's data, and the language as the messages name it. */
const OCR_LANGUAGES: Record<Language, { data: string; name: string }> = { es: { data: "spa", name: "Spanish" }, en: { data: "eng", name: "English" } };

export function noTesseract(language: Language): string {
  const { data, name } = OCR_LANGUAGES[language];
  return `The page check needs Tesseract, which was not found. Install it with its ${name} data: on Arch, tesseract and tesseract-data-${data}; on Debian or Ubuntu, tesseract-ocr and tesseract-ocr-${data}. Then open this page again.`;
}

export function noLanguageData(language: Language): string {
  const { data, name } = OCR_LANGUAGES[language];
  return `The page check needs Tesseract's ${name} data, which was not found: Tesseract lists no "${data}" language. Install it: on Arch, tesseract-data-${data}; on Debian or Ubuntu, tesseract-ocr-${data}. Then open this page again.`;
}

/** Why a mark or a signing names a page check that is not held. */
const NOT_HELD = "The page check of that base PDF is not held: the base PDF has changed, or the tool was started again. Open the review page again.";

/**
 * The lawyer's marks on one base PDF, by its fingerprint, as its one marks file holds them: shared by every check of
 * those bytes, as when two bodies of law rest on the same PDF, so no check writes another's marks from a stale copy.
 */
interface Marks {
  compared: Set<number>;
  /** Pages the saved marks say were compared, which this run has not confirmed. */
  earlier: Set<number>;
  /** Pages marked as not matching, with the lawyer's note, from this run or the saved marks. */
  mismatched: Map<number, string>;
  /** The reading of the saved marks. */
  read: Promise<void>;
  /** The last write of the marks, or signing, which the next one waits for, so the last to land holds every mark. */
  saving: Promise<void>;
}

/** One body of law's check, for one base PDF. */
interface Check {
  sha256: string;
  /** The base PDF's file name, as the review page names it. */
  file: string;
  state: PageCheckProgress;
  marks: Marks;
  ready: Promise<void>;
}

/** The page checks of the running tool, one per body of law, for the base PDF last opened for review, with the lawyer's saved marks. */
export class PageChecks {
  #checks = new Map<string, Check>();
  readonly #libraryDir: string;

  constructor(libraryDir: string) {
    this.#libraryDir = libraryDir;
  }

  #marksFile(sha256: string): string {
    return join(this.#libraryDir, PAGE_MARKS_FOLDER, `${sha256}.json`);
  }

  /** The pages marked as compared, and as not matching with their notes, for the base PDF with that fingerprint, as saved; none when there is no file or it cannot be used. */
  async #savedMarks(sha256: string): Promise<{ compared: number[]; mismatched: [number, string][] }> {
    const none = { compared: [], mismatched: [] };
    try {
      const saved: unknown = JSON.parse(await readFile(this.#marksFile(sha256), "utf8"));
      // Only marks saved for these very bytes count.
      if (typeof saved !== "object" || saved === null || !("sha256" in saved) || saved.sha256 !== sha256) return none;
      const isPage = (page: unknown): page is number => Number.isInteger(page) && (page as number) > 0;
      const compared = "compared" in saved && Array.isArray(saved.compared) ? saved.compared.filter(isPage) : [];
      const mismatched = "mismatched" in saved && Array.isArray(saved.mismatched) ? saved.mismatched.flatMap((mark: unknown): [number, string][] => {
        if (typeof mark !== "object" || mark === null || !("page" in mark) || !isPage(mark.page)) return [];
        // A note that is not one the page would take is dropped; the mark still blocks.
        const note = "note" in mark && typeof mark.note === "string" && [...mark.note].length <= MISMATCH_NOTE_LIMIT ? mark.note : "";
        return [[mark.page, note]];
      }) : [];
      return { compared, mismatched };
    } catch {
      return none;
    }
  }

  /**
   * Writes the marks as `change` leaves them, then holds them; each write waits for the one before, so the last to land
   * holds every mark. `change` sees the marks as the writes before it left them, and may refuse with why, writing nothing.
   */
  async #saveMarks(check: Check, change: (marks: Pick<Marks, "compared" | "earlier" | "mismatched">) => string | void): Promise<{ kind: "marked" } | { kind: "refused"; why: string }> {
    let refused: string | undefined;
    const save = async () => {
      const { marks } = check;
      await this.#takeSavedMismatches(check);
      const next = { compared: new Set(marks.compared), earlier: new Set(marks.earlier), mismatched: new Map(marks.mismatched) };
      refused = change(next) ?? undefined;
      if (refused !== undefined) return;
      // The earlier marks stay in the file, still to be kept.
      const compared = [...new Set([...next.compared, ...next.earlier])].sort((a, b) => a - b);
      const mismatched = [...next.mismatched].sort(([a], [b]) => a - b).map(([page, note]) => ({ page, note }));
      await mkdir(join(this.#libraryDir, PAGE_MARKS_FOLDER), { recursive: true });
      await writeInPlace(this.#marksFile(check.sha256), `${JSON.stringify({ sha256: check.sha256, compared, mismatched }, null, 2)}\n`);
      // Held once it is saved, so a mark the lawyer is told was made is never lost to a restart.
      Object.assign(marks, next);
    };
    check.marks.saving = check.marks.saving.catch(() => undefined).then(save);
    await check.marks.saving;
    return refused === undefined ? { kind: "marked" } : { kind: "refused", why: refused };
  }

  /**
   * Takes into the held marks every "does not match" the marks file holds now, as another copy of the tool on this
   * Library may have saved one since: a write from a stale copy then never removes it, and a signing sees it. Only
   * blocking marks are taken; a file can never make a page count as compared.
   * shortcut: a write by another copy landing between this read and the write after it is still lost; a lock file per PDF would close that, if two copies are ever run at once in earnest.
   */
  async #takeSavedMismatches(check: Check): Promise<void> {
    const { marks } = check;
    for (const [page, note] of (await this.#savedMarks(check.sha256)).mismatched) {
      if (marks.mismatched.has(page)) continue;
      marks.mismatched.set(page, note);
      marks.compared.delete(page);
      marks.earlier.delete(page);
    }
  }

  /** The finished check of the base PDF with that fingerprint, or why a mark cannot be made on it. */
  #finished(shortName: string, sha256: string, page: number): { check: Check; flagged: FlaggedPage[] } | { kind: "refused"; why: string } {
    const check = this.#checks.get(shortName);
    if (!check || check.sha256 !== sha256) return { kind: "refused", why: NOT_HELD };
    if (check.state.kind !== "finished") return { kind: "refused", why: "The page check has not finished, so no page can be marked yet." };
    if (!check.state.flagged.some((flagged) => flagged.page === page)) return { kind: "refused", why: `Page ${page} is not a page the page check flagged.` };
    return { check, flagged: check.state.flagged };
  }

  /**
   * Starts the page check of a body of law's base PDF, given as the bytes
   * whose signed fingerprint `sha256` the caller verified, unless one of
   * those bytes is already running or finished. Returns once its pages are
   * counted; the pages are read in the background. One that could not run is
   * tried again, as when Tesseract has been installed since.
   */
  open(shortName: string, pdf: { file: string; sha256: string; bytes: Buffer; language: Language }): Promise<void> {
    const { file, sha256, bytes, language } = pdf;
    const held = this.#checks.get(shortName);
    if (held && held.sha256 === sha256 && held.state.kind !== "cannot run") return held.ready;
    // The marks of these bytes, as held for another check of them, or read from their file.
    const marks = [...this.#checks.values()].find((other) => other.sha256 === sha256)?.marks ?? this.#marksOf(sha256);
    const check: Check = { sha256, file, state: { kind: "running", pages: 0, read: 0 }, marks, ready: Promise.resolve() };
    // A check of an earlier base PDF is dropped; its marks count only for that PDF, and stay in its own file.
    this.#checks.set(shortName, check);
    check.ready = marks.read.then(() => this.#begin(shortName, check, bytes, language));
    return check.ready;
  }

  /** The marks saved for the base PDF with that fingerprint, being read. */
  #marksOf(sha256: string): Marks {
    const marks: Marks = { compared: new Set(), earlier: new Set(), mismatched: new Map(), read: Promise.resolve(), saving: Promise.resolve() };
    marks.read = (/^[0-9a-f]{64}$/.test(sha256) ? this.#savedMarks(sha256) : Promise.resolve({ compared: [], mismatched: [] })).then(({ compared, mismatched }) => {
      // A page marked as not matching is not also marked compared.
      for (const [page, note] of mismatched) marks.mismatched.set(page, note);
      for (const page of compared) if (!marks.mismatched.has(page)) marks.earlier.add(page);
    });
    return marks;
  }

  /**
   * The page check of the base PDF with that fingerprint, or undefined when none is held for it. `wholePages` are the
   * pages the definition sets aside whole now; a flagged page among them is set apart, unless it is marked as not matching.
   */
  stateOf(shortName: string, sha256: string, wholePages: readonly PagesSetAsideWhole[]): PageCheckState | undefined {
    const check = this.#checks.get(shortName);
    if (!check || check.sha256 !== sha256) return undefined;
    if (check.state.kind !== "finished") return { ...check.state, file: check.file };
    const { flagged, setAsideWhole } = this.#sorted(check, check.state.flagged, wholePages);
    return {
      ...check.state,
      flagged,
      setAsideWhole,
      compared: new Set(check.marks.compared),
      earlier: new Set([...check.marks.earlier].filter((page) => !check.marks.compared.has(page))),
      mismatched: new Map(check.marks.mismatched),
      file: check.file,
    };
  }

  /** The flagged pages to compare, and apart those set aside whole; a page marked as not matching is always to compare, as it blocks. */
  #sorted(check: Check, flagged: FlaggedPage[], wholePages: readonly PagesSetAsideWhole[]): { flagged: FlaggedPage[]; setAsideWhole: (FlaggedPage & { rule: PagesSetAsideWhole })[] } {
    const ruleOf = (page: number) => (check.marks.mismatched.has(page) ? undefined : wholePages.find(({ first, last }) => first <= page && page <= last));
    return {
      flagged: flagged.filter(({ page }) => ruleOf(page) === undefined),
      setAsideWhole: flagged.flatMap((flaggedPage) => {
        const rule = ruleOf(flaggedPage.page);
        return rule ? [{ ...flaggedPage, rule }] : [];
      }),
    };
  }

  /** Marks a flagged page of the base PDF with that fingerprint as compared by the lawyer, and saves the mark, or says why it is not. */
  async markCompared(shortName: string, sha256: string, page: number): Promise<{ kind: "marked" } | { kind: "refused"; why: string }> {
    const finished = this.#finished(shortName, sha256, page);
    if ("kind" in finished) return finished;
    // Asked inside the write, so a "does not match" saved just before is seen: a page is never both.
    return this.#saveMarks(finished.check, ({ compared, mismatched }) => {
      if (mismatched.has(page)) return `Page ${page} is marked as not matching. Withdraw that mark first.`;
      compared.add(page);
    });
  }

  /** Marks a flagged page as not matching, with the lawyer's note, and saves the mark, or says why it is not. The mark blocks signing until it is withdrawn. */
  async markMismatched(shortName: string, sha256: string, page: number, note: string): Promise<{ kind: "marked" } | { kind: "refused"; why: string }> {
    if ([...note].length > MISMATCH_NOTE_LIMIT) return { kind: "refused", why: `The note is longer than ${MISMATCH_NOTE_LIMIT} characters. Shorten it.` };
    const finished = this.#finished(shortName, sha256, page);
    if ("kind" in finished) return finished;
    return this.#saveMarks(finished.check, ({ compared, earlier, mismatched }) => {
      compared.delete(page);
      earlier.delete(page);
      mismatched.set(page, note);
    });
  }

  /** Withdraws the mark that a flagged page does not match, and saves that; the page is then to compare again. */
  async withdrawMismatch(shortName: string, sha256: string, page: number): Promise<{ kind: "marked" } | { kind: "refused"; why: string }> {
    const finished = this.#finished(shortName, sha256, page);
    if ("kind" in finished) return finished;
    return this.#saveMarks(finished.check, ({ mismatched }) => {
      if (!mismatched.delete(page)) return `Page ${page} is not marked as not matching.`;
    });
  }

  /**
   * Runs `sign` once the register may be signed over that base PDF, taking its turn with the marks' writes, so no mark
   * is saved while it runs and none saved before it is missed; or says why it may not, running nothing.
   */
  async signWhenClear(shortName: string, sha256: string, wholePages: readonly PagesSetAsideWhole[], sign: () => Promise<void>): Promise<string | undefined> {
    const check = this.#checks.get(shortName);
    if (!check || check.sha256 !== sha256) return NOT_HELD;
    let refused: string | undefined;
    const turn = async () => {
      await this.#takeSavedMismatches(check);
      refused = this.refusalToSign(shortName, sha256, wholePages);
      if (refused === undefined) await sign();
    };
    const signing = check.marks.saving.catch(() => undefined).then(turn);
    // The marks after it wait for it, whether it signed or failed.
    check.marks.saving = signing.catch(() => undefined);
    await signing;
    return refused;
  }

  /** Counts the pages the saved marks say were compared, at the lawyer's press in this run of the tool, or says why it does not. */
  keepEarlier(shortName: string, sha256: string): { kind: "marked" } | { kind: "refused"; why: string } {
    const check = this.#checks.get(shortName);
    if (!check || check.sha256 !== sha256) return { kind: "refused", why: NOT_HELD };
    if (check.state.kind !== "finished") return { kind: "refused", why: "The page check has not finished, so no page can be kept yet." };
    const flagged = new Set(check.state.flagged.map(({ page }) => page));
    const kept = [...check.marks.earlier].filter((page) => flagged.has(page));
    if (kept.length === 0) return { kind: "refused", why: "No page of this PDF was marked earlier." };
    for (const page of kept) check.marks.compared.add(page);
    return { kind: "marked" };
  }

  /**
   * Why the register cannot yet be signed over the base PDF with that
   * fingerprint (issue #90), or undefined once its page check has finished,
   * every flagged page not set aside whole by `wholePages` is marked as
   * compared, and none is marked as not matching.
   */
  refusalToSign(shortName: string, sha256: string, wholePages: readonly PagesSetAsideWhole[]): string | undefined {
    const check = this.#checks.get(shortName);
    if (!check || check.sha256 !== sha256) {
      return NOT_HELD;
    }
    const { state } = check;
    if (state.kind === "running") return "The page check is still running. Sign once it has finished and every flagged page is compared.";
    if (state.kind === "cannot run") return `The page check could not run, so the register cannot be signed. ${state.problem}`;
    const mismatched = [...check.marks.mismatched.keys()].sort((a, b) => a - b);
    if (mismatched.length > 0) return `${mismatchedSaying(mismatched)} The register cannot be signed while a page is marked so.`;
    const left = this.#sorted(check, state.flagged, wholePages).flagged.filter(({ page }) => !check.marks.compared.has(page)).map(({ page }) => page);
    if (left.length === 0) return undefined;
    const earlier = left.filter((page) => check.marks.earlier.has(page));
    if (earlier.length > 0) {
      return `${earlier.length === 1 ? `Flagged page ${earlier[0]} was` : `Flagged pages ${earlier.join(", ")} were`} marked as compared before the tool last started, and ${earlier.length === 1 ? "is" : "are"} not counted until you keep ${earlier.length === 1 ? "it" : "them"} on the page check. ${left.length > earlier.length ? "Compare and mark the others too, then sign." : "Then sign."}`;
    }
    return `${left.length === 1 ? `Flagged page ${left[0]} is` : `Flagged pages ${left.join(", ")} are`} still to be compared. Compare each with its reading and mark it before signing.`;
  }

  async #begin(shortName: string, check: Check, pdf: Buffer, language: Language): Promise<void> {
    const problem = await tesseractProblem(language);
    if (problem !== undefined) {
      check.state = { kind: "cannot run", problem };
      return;
    }
    let readings: string[];
    let pages: number;
    try {
      // The same reading the split works on, before any line is set aside.
      [readings, pages] = await Promise.all([runPoppler("pdftotext", ["-layout", "-enc", "UTF-8", "-", "-"], pdf).then((out) => out.toString("utf8").split("\f")), pagesOf(pdf)]);
    } catch (error) {
      check.state = { kind: "cannot run", problem: `The base PDF could not be read for the page check: ${error instanceof Error ? error.message : error}` };
      return;
    }
    const running = { kind: "running" as const, pages, read: 0 };
    check.state = running;
    const stillHeld = () => this.#checks.get(shortName) === check;
    const flagged: FlaggedPage[] = [];
    let next = 1;
    // Tesseract is told to use one thread for each page, and several pages are read at once.
    const worker = async () => {
      while (next <= pages && stillHeld()) {
        const page = next++;
        const reading = readings[page - 1] ?? "";
        let ocr: string | undefined;
        try {
          ocr = await readByOcr(pdf, page, language);
        } catch (error) {
          // A page OCR cannot read fails alone, and is flagged for a look rather than passed.
          flagged.push({ page, reading, machineRead: [], whole: `OCR could not read this page (${error instanceof Error ? error.message : error}), so it is flagged whole.` });
        }
        if (ocr !== undefined) {
          const compared = comparePage(ocr, reading);
          if (compared.flagged) flagged.push({ page, reading, machineRead: compared.machineRead, ...(compared.whole ? { whole: compared.whole } : {}) });
        }
        running.read++;
        // Lining up a page holds the tool's one thread; the next request is answered before the next page.
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    const workers = Math.max(1, Math.min(4, availableParallelism() - 1));
    void Promise.all(Array.from({ length: workers }, worker)).then(
      () => {
        if (!stillHeld()) return;
        // A page the lawyer marked as not matching stays so though OCR does not flag it this time (a page that timed out
        // before, or another Tesseract): it is shown with its mark, to be withdrawn by the lawyer. A page these bytes do
        // not have names nothing.
        for (const page of check.marks.mismatched.keys()) {
          if (page > pages) check.marks.mismatched.delete(page);
          else if (!flagged.some((flaggedPage) => flaggedPage.page === page)) {
            flagged.push({ page, reading: readings[page - 1] ?? "", machineRead: [], whole: "The page check did not flag this page this time. It is shown because you marked it as not matching." });
          }
        }
        check.state = { kind: "finished", pages, flagged: flagged.sort((a, b) => a.page - b.page) };
      },
      (error: unknown) => {
        if (stillHeld()) check.state = { kind: "cannot run", problem: `OCR could not read a page of the base PDF: ${error instanceof Error ? error.message : error}` };
      },
    );
  }
}

/** "You marked page 4 as not matching.", or pages 4 and 9. */
export function mismatchedSaying(pages: readonly number[]): string {
  return `You marked ${pages.length === 1 ? `page ${pages[0]}` : `pages ${pages.slice(0, -1).join(", ")} and ${pages[pages.length - 1]}`} as not matching.`;
}

/** What the tool's OCR read on an amending law's scan, page after page, or why it could not read it. Machine-read: for comparison only. */
export type ScanReading = { kind: "read"; text: string } | { kind: "cannot"; problem: string };

/** Where the reading of a scan stands: still being read, read, or not readable. */
export type ScanState = ScanReading | { kind: "reading" };

/**
 * The tool's own OCR of amending laws' scans (issue #191, 2c), by the scan's fingerprint and language, held in
 * memory while the tool runs and never written anywhere. It reads in the background, so no page waits for it,
 * and each page has a time limit. A scan is read once; one that could not be read is said so once, and read again
 * at the opening after, as when Tesseract has been installed since.
 */
export class ScanReadings {
  /** Each reading, and whether a page has shown that it could not be read: shown once, it is read again at the next opening. */
  #readings = new Map<string, { state: ScanState; shown: boolean }>();

  /** Starts reading the scan, given as the bytes whose fingerprint `sha256` the caller checked, unless it is read or being read; says where it stands now. */
  begin(scan: Buffer, sha256: string, language: Language): ScanState {
    const key = `${sha256} ${language}`;
    const held = this.#readings.get(key);
    if (held && (held.state.kind !== "cannot" || !held.shown)) {
      if (held.state.kind === "cannot") held.shown = true;
      return held.state;
    }
    const entry: { state: ScanState; shown: boolean } = { state: { kind: "reading" }, shown: false };
    this.#readings.set(key, entry);
    void readScan(scan, language).then((reading) => {
      entry.state = reading;
    });
    return entry.state;
  }

  /** Where the reading of that scan stands, without starting one. */
  stateOf(sha256: string, language: Language): ScanState | undefined {
    return this.#readings.get(`${sha256} ${language}`)?.state;
  }
}

async function readScan(scan: Buffer, language: Language): Promise<ScanReading> {
  const problem = await tesseractProblem(language);
  if (problem !== undefined) return { kind: "cannot", problem };
  try {
    const pages = await pagesOf(scan);
    const texts: string[] = [];
    let next = 1;
    // Several pages are read at once, as the page check reads them.
    const worker = async () => {
      while (next <= pages) {
        const page = next++;
        texts[page - 1] = await readByOcr(scan, page, language);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(4, availableParallelism() - 1)) }, worker));
    return { kind: "read", text: texts.join("\n") };
  } catch (error) {
    return { kind: "cannot", problem: `OCR could not read the scan: ${error instanceof Error ? error.message : error}` };
  }
}

/**
 * The run of words in what OCR read that best matches a draft: the passage of the scan the draft transcribes.
 * Words are matched with accents, capitals and punctuation folded; a draft word missing from the passage, or a
 * passage word not in the draft, each costs one, and the passage may start and end anywhere in the scan.
 * Undefined when the two are too long to line up.
 */
export function passageMatching(ocr: string, draft: string[]): string[] | undefined {
  const read = ocr.split(/\s+/).filter((word) => word !== "");
  const fold = (word: string) => folded(word).join("");
  const a = draft.map(fold);
  const b = read.map(fold);
  const n = a.length;
  const m = b.length;
  if (n === 0 || m === 0) return [];
  if (n * m > MOST_CELLS) return undefined;
  // cost[i][j]: the least cost of matching the draft's first i words with a passage ending before word j; start[i][j]: where that passage starts.
  let cost = new Int32Array(m + 1);
  let start = Int32Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const nextCost = new Int32Array(m + 1);
    const nextStart = new Int32Array(m + 1);
    nextCost[0] = i;
    nextStart[0] = 0;
    for (let j = 1; j <= m; j++) {
      const options: [number, number][] = [
        [cost[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), start[j - 1]],
        [cost[j] + 1, start[j]],
        [nextCost[j - 1] + 1, nextStart[j - 1]],
      ];
      const best = options.reduce((x, y) => (y[0] < x[0] ? y : x));
      nextCost[j] = best[0];
      nextStart[j] = best[1];
    }
    cost = nextCost;
    start = nextStart;
  }
  let end = 0;
  for (let j = 1; j <= m; j++) if (cost[j] < cost[end]) end = j;
  return read.slice(start[end], end);
}

/** Why the page check cannot run on this computer, or undefined when Tesseract and the base text language's data are there. */
async function tesseractProblem(language: Language): Promise<string | undefined> {
  let listed: string;
  try {
    listed = (await runPoppler("tesseract", ["--list-langs"], new Uint8Array())).toString("utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return noTesseract(language);
    return `Tesseract could not list its languages, so the page check cannot run: ${error instanceof Error ? error.message : error}`;
  }
  return new RegExp(`^${OCR_LANGUAGES[language].data}$`, "m").test(listed) ? undefined : noLanguageData(language);
}

/** Only tests set this: how long, in milliseconds, rendering or reading one page by OCR may take. */
export const OCR_PAGE_LIMIT_VARIABLE = "LEX_WORKBENCH_OCR_PAGE_LIMIT_MS";
/** How long rendering or reading one page by OCR may take before it is stopped and counted as not read. */
const PAGE_LIMIT_MS = Number(process.env[OCR_PAGE_LIMIT_VARIABLE]) || 120_000;

/** What OCR reads on one page of a PDF, rendered from exactly the bytes given. */
async function readByOcr(pdf: Buffer, page: number, language: Language): Promise<string> {
  const image = await runPoppler("pdftoppm", ["-gray", "-r", RESOLUTION, "-f", String(page), "-l", String(page), "-singlefile", "-"], pdf, { limitMs: PAGE_LIMIT_MS });
  const text = await runPoppler("tesseract", ["stdin", "stdout", "-l", OCR_LANGUAGES[language].data, "--psm", "4", "--dpi", RESOLUTION], image, { env: { OMP_THREAD_LIMIT: "1" }, limitMs: PAGE_LIMIT_MS });
  return text.toString("utf8");
}

/** A text's letters and digits, one per entry, accents and capitals folded. */
function folded(text: string): string[] {
  return Array.from(text.normalize("NFKD").toLowerCase()).filter((character) => /^[\p{L}\p{N}]$/u.test(character));
}

/** Lines up what OCR read on a page with the page's reading, and says whether the page is flagged and where. */
function comparePage(ocr: string, reading: string): { flagged: boolean; machineRead: MachineReadWord[]; whole?: string } {
  // Each word OCR read, and the spacing between, kept in order so the page shows OCR's lines.
  const pieces = ocr.trim().split(/(\s+)/).filter((piece) => piece !== "");
  const run: string[] = [];
  const pieceOf: number[] = [];
  pieces.forEach((piece, i) => {
    for (const character of folded(piece)) {
      run.push(character);
      pieceOf.push(i);
    }
  });
  const matched = matchedInOrder(run, folded(reading));
  if (matched === undefined) {
    return { flagged: true, machineRead: pieces.map((text) => ({ text, unfound: false })), whole: "This page is too long to line up character by character, so it is flagged whole." };
  }

  const unmatched = run.flatMap((_, i) => (matched[i] ? [] : [i]));
  const raising = new Set<number>();
  for (let k = 1; k < unmatched.length; k++) {
    if (unmatched[k] - unmatched[k - 1] <= NEARBY) {
      raising.add(pieceOf[unmatched[k - 1]]);
      raising.add(pieceOf[unmatched[k]]);
    }
  }
  return { flagged: raising.size > 0, machineRead: pieces.map((text, i) => ({ text, unfound: raising.has(i) })) };
}

/**
 * Which characters of `a` have a match in `b` when the two are lined up in
 * order, as many matched as can be (their longest common subsequence); or
 * undefined when the two are too long to line up.
 */
function matchedInOrder(a: string[], b: string[]): boolean[] | undefined {
  const matched = new Array<boolean>(a.length).fill(false);
  // The runs mostly agree, so what they share at each end is matched first, and only the middle is lined up.
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) matched[start++] = true;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    matched[--endA] = true;
    endB--;
  }
  const n = endA - start;
  const m = endB - start;
  if (n === 0 || m === 0) return matched;
  if (n * m > MOST_CELLS) return undefined;

  // For each cell, the step that reached it: 1 a match, 2 a character of `a` passed over, 3 one of `b`.
  const step = new Uint8Array(n * m);
  let previous = new Int32Array(m + 1);
  let current = new Int32Array(m + 1);
  for (let i = 1; i <= n; i++) {
    const character = a[start + i - 1];
    for (let j = 1; j <= m; j++) {
      const cell = (i - 1) * m + (j - 1);
      if (character === b[start + j - 1]) {
        current[j] = previous[j - 1] + 1;
        step[cell] = 1;
      } else if (previous[j] >= current[j - 1]) {
        current[j] = previous[j];
        step[cell] = 2;
      } else {
        current[j] = current[j - 1];
        step[cell] = 3;
      }
    }
    [previous, current] = [current, previous];
  }
  for (let i = n, j = m; i > 0 && j > 0; ) {
    const taken = step[(i - 1) * m + (j - 1)];
    if (taken === 1) {
      matched[start + i - 1] = true;
      i--;
      j--;
    } else if (taken === 2) i--;
    else j--;
  }
  return matched;
}
