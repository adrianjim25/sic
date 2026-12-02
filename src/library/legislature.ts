// The legislature's site, SUTRA (sutra.oslpr.org), as the amendment watch
// reads it (issue #27). This is the tool's other kind of outside call
// (ADR 0001): it reads public pages only, and each request carries only the
// page's address, or the words of a body of law's name for the search by
// title: no cookie, no referrer, and nothing about a provision or a matter.
// No model reads the pages (ADR 0002); fixed rules do, and a page that does
// not have the shape they expect is a failed read, never "nothing changed".
//
// Two kinds of page are read, in the shape SUTRA served them on 2026-11-28:
// - the search by a phrase in a measure's title, /medidas?frase_titulo=…,
//   which lists each measure found as a link to its page, /medidas/<id>, with
//   its number ("PC0300"), the date it was filed and its title, fifty to a
//   page, or says "No se encontró información"; a page past the last lists
//   nothing and does not say so, and every page carries SUTRA's own count of
//   what the search found, with the page's number (checked on 2026-12-02);
// - a measure's page, /medidas/<id>, headed with its kind and number,
//   "Proyecto de la Cámara (PC0300)", and listing its events in order, each a
//   name and a date: "Enviado a la Gobernadora", "Ley 132-2025", "Veto de
//   Bolsillo".
//
// Tests cannot reach the real site, so a stand-in on this machine may answer
// in its place: LEX_WORKBENCH_LEGISLATURE_STAND_IN names it. Every request is
// still made for a page on the real site first, and only then sent to the
// stand-in, with the same path. Tests that are not about the watch set it to
// "off": then nothing is read, and opening the Reader runs no check.

import { STATUS_CODES } from "node:http";

import { isCalendarDate, type BecameLaw, type Stage } from "./watch.ts";

/** The environment variable that names a stand-in for the legislature's site. */
export const LEGISLATURE_STAND_IN_VARIABLE = "LEX_WORKBENCH_LEGISLATURE_STAND_IN";

/** The legislature's site. */
export const LEGISLATURE = "https://sutra.oslpr.org";

/** How many measures the search is asked to list on one page. */
const PER_PAGE = 50;
/** The most pages of one search the watch reads, the empty one that ends it included. A phrase that finds more is too loose to watch with. */
const MOST_PAGES = 20;
/** The longest page the watch reads. SUTRA's search pages run to about two megabytes. */
const LARGEST_PAGE = 16 * 1024 * 1024;
/** How long one read may take before the watch gives up on it. */
const LONGEST_READ_MS = 30_000;

/** What reading the site came to. */
export type Read<T> = { kind: "read"; value: T } | { kind: "failed"; reason: string };

/** A measure the search listed. */
export interface FoundMeasure {
  /** Its number as SUTRA writes it: "PC0300". */
  code: string;
  /** Its page: "https://sutra.oslpr.org/medidas/9300". */
  page: string;
  title: string;
  /** The day it was filed, when the listing gives one. */
  filedOn?: string;
}

/** Where a measure stands, as its page shows it. */
export interface MeasureStage {
  code: string;
  stage: Stage;
  sentToGovernor?: string;
  becameLaw?: BecameLaw;
}

/** What LEX_WORKBENCH_LEGISLATURE_STAND_IN says when nothing is to be read at all. */
export const LEGISLATURE_OFF = "off";

/** Reads the legislature's site, or the stand-in that answers for it, or nothing when it is turned off. */
export class Legislature {
  private readonly standIn: URL | typeof LEGISLATURE_OFF | undefined;

  constructor(standIn?: URL | typeof LEGISLATURE_OFF) {
    this.standIn = standIn;
  }

  /** Whether nothing is read in this run. */
  get isOff(): boolean {
    return this.standIn === LEGISLATURE_OFF;
  }

  /** Every measure whose title SUTRA finds the phrase in, across every page of the search. */
  async search(phrase: string): Promise<Read<FoundMeasure[]>> {
    const found = new Map<string, FoundMeasure>();
    for (let page = 1; page <= MOST_PAGES; page++) {
      const query = new URLSearchParams({ frase_titulo: phrase, per_page: String(PER_PAGE), page: String(page) });
      const read = await this.readPage(`/medidas?${query.toString()}`);
      if (read.kind === "failed") return { kind: "failed", reason: `the search for “${phrase}”: ${read.reason}` };
      const listed = parseSearchPage(read.value, page > 1);
      if (typeof listed === "string") return { kind: "failed", reason: `the search for “${phrase}”: ${listed}` };
      // A page that repeats a measure already listed may be the same page
      // sent again, by a site that ignores the page asked for or by a stale cache, and the rest would go unseen.
      if (listed.some((measure) => found.has(measure.page))) {
        return { kind: "failed", reason: `the search for “${phrase}”: page ${page} of the search lists measures already listed, so the site may not be sending the pages asked for, and the list was not read to the end.` };
      }
      for (const measure of listed) found.set(measure.page, measure);
      // Only a page that lists nothing ends the list: a short page may be a site that ignores per_page. A page cut
      // short also lists nothing, so a later page ends it only when SUTRA's count, for that page, is what was read.
      if (listed.length === 0) {
        if (page > 1 && countOf(read.value, page) !== found.size) {
          return { kind: "failed", reason: `the search for “${phrase}”: page ${page} of the search lists nothing, and does not say that the ${found.size} measures already listed are all it found, so the list was not read to the end.` };
        }
        return { kind: "read", value: [...found.values()] };
      }
    }
    return { kind: "failed", reason: `the search for “${phrase}” ran to more than ${MOST_PAGES} pages, so it was not read to the end.` };
  }

  /** Where the measure on this page stands. */
  async stageOf(page: string): Promise<Read<MeasureStage>> {
    const path = new URL(page).pathname;
    const read = await this.readPage(path);
    if (read.kind === "failed") return { kind: "failed", reason: `${page}: ${read.reason}` };
    const stage = parseMeasurePage(read.value);
    return typeof stage === "string" ? { kind: "failed", reason: `${page}: ${stage}` } : { kind: "read", value: stage };
  }

  /** One page of the site, by its path and query, as text. Whatever goes wrong is the reason, in the tool's own words. */
  private async readPage(pathAndQuery: string): Promise<Read<string>> {
    if (this.standIn === LEGISLATURE_OFF) return { kind: "failed", reason: `nothing is read from the legislature's site in this run (${LEGISLATURE_STAND_IN_VARIABLE} is "${LEGISLATURE_OFF}").` };
    const real = new URL(pathAndQuery, LEGISLATURE);
    // The path is set on the stand-in's own address, never resolved against it, so no path can name another host.
    const sent = this.standIn ? Object.assign(new URL(this.standIn), { pathname: real.pathname, search: real.search }) : real;
    try {
      const response = await fetch(sent, {
        redirect: "manual",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { accept: "text/html" },
        signal: AbortSignal.timeout(LONGEST_READ_MS),
      });
      if (response.status !== 200) {
        await response.body?.cancel();
        // The status is named by Node's own list, never by the words the site sent, which could be anything.
        return { kind: "failed", reason: `the site answered ${response.status} ${STATUS_CODES[response.status] ?? ""}`.trimEnd() + "." };
      }
      const text = await textOf(response);
      return text === undefined ? { kind: "failed", reason: `the page is larger than ${LARGEST_PAGE / 1024 / 1024} MB.` } : { kind: "read", value: text };
    } catch (error) {
      const timedOut = error instanceof Error && error.name === "TimeoutError";
      return { kind: "failed", reason: timedOut ? `the site did not answer within ${LONGEST_READ_MS / 1000} seconds.` : "the site could not be reached." };
    }
  }
}

/** The measures a search page lists, or why it cannot be read. */
function parseSearchPage(html: string, pastTheFirst: boolean): FoundMeasure[] | string {
  if (!/\bname="frase_titulo"/.test(html)) return "the page is not the legislature's search.";
  // Each result is one link to its measure's page, and holds nothing else of another result: it ends where the link ends.
  const results = [...html.matchAll(/<a\b[^>]*?\shref="\/medidas\/([1-9]\d{0,9})"[^>]*>([\s\S]*?)<\/a>/g)];
  // Every link to a measure's page, however it is written, must be one of the results read.
  const linked = html.match(/\bhref\s*=\s*["']?[^"'\s>]*\/medidas\/\d/g)?.length ?? 0;
  if (linked !== results.length) return `the search page links to ${linked} measures' pages, and only ${results.length} of the links are results the watch can read.`;
  if (results.length === 0) {
    return pastTheFirst || /No se encontr(?:ó|&#243;|o) informaci(?:ó|&#243;|o)n/.test(html) ? [] : "the search page lists no measure and does not say that none was found.";
  }
  const found: FoundMeasure[] = [];
  for (const [, id, entry] of results) {
    const number = /Medida:\s*<\/span>([\s\S]*?)<\/h1>/.exec(entry);
    const code = number ? /^([A-Z]{1,4}\d{1,6})$/.exec(plainText(number[1]))?.[1] : undefined;
    const labelled = labelledValues(entry);
    const title = labelled.get("titulo");
    if (code === undefined || title === undefined || title === "") return `a measure the search lists, /medidas/${id}, has no number or title where the watch reads them.`;
    const filedOn = dateOf(labelled.get("radicada") ?? "");
    found.push({ code, page: `${LEGISLATURE}/medidas/${id}`, title, ...(filedOn === undefined ? {} : { filedOn }) });
  }
  return found;
}

/** How many measures SUTRA says the search found, when the page says it once and for the page asked for. */
function countOf(html: string, page: number): number | undefined {
  const said = new Set([...html.matchAll(/\\?"total\\?":(\d{1,7}),\\?"page\\?":(\d{1,4}),/g)].map((m) => `${m[1]} ${m[2]}`));
  const [only] = said;
  if (said.size !== 1 || only === undefined) return undefined;
  const [total, on] = only.split(" ").map(Number);
  return on === page ? total : undefined;
}

/** Where the measure on a page stands, or why the page cannot be read. */
function parseMeasurePage(html: string): MeasureStage | string {
  const heading = /<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(html);
  const code = heading ? /\(([A-Z]{1,4}\d{1,6})\)$/.exec(plainText(heading[1]))?.[1] : undefined;
  if (code === undefined) return "the page has no measure's number where the watch reads it.";
  // Every event must be read, or the stage could be wrong: the page says how many it lists, each is a heading
  // followed by its date, and an event whose date cannot be read fails the page.
  const counts = new Set([...plainText(html).matchAll(/Eventos \((\d{1,4})\)/g)].map((m) => Number(m[1])));
  if (counts.size !== 1) return "the page does not say once how many events it lists, so the watch cannot tell that it read them all.";
  const [listed] = counts;
  const events: { name: string; on: string }[] = [];
  for (const [, heading, when] of html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>\s*<p\b[^>]*>([\s\S]*?)<\/p>/g)) {
    const name = plainText(heading);
    const on = dateOf(/^Fecha:\s*(\S+)$/.exec(plainText(when))?.[1] ?? "");
    if (on === undefined) return `the event “${name}” has no date the watch can read, so the watch cannot tell where the measure stands.`;
    events.push({ name, on });
  }
  if (events.length !== listed) {
    return `the page says it lists ${listed} events, and the watch read ${events.length} events with their dates, so it cannot tell where the measure stands.`;
  }
  if (events.length === 0) return "the page lists no event, so the watch cannot tell where the measure stands.";

  const result: MeasureStage = { code, stage: "in the legislature" };
  let vetoed = false;
  for (const event of events) {
    const law = /^(Ley|Resolución Conjunta)\s+(?:Núm\.\s*)?(\d{1,4})-(\d{4})$/i.exec(event.name);
    // An event that names a law in some other form may be the law it became; it is never passed over.
    if (!law && /^(?:Ley|Resoluci[oó]n Conjunta)\b/i.test(event.name)) return `the event “${event.name}” names a law, and the watch cannot read its number, so it cannot tell where the measure stands.`;
    if (law) result.becameLaw = { law: `${law[1]} ${Number(law[2])}-${law[3]}`, on: event.on };
    else if (/^(?:Enviad[oa]|Remitid[oa]) a(?:l| la) Gobernador(?:a)?\b/i.test(event.name)) result.sentToGovernor = event.on;
    else if (/\bveto\b/i.test(event.name)) vetoed = true;
  }
  if (result.becameLaw !== undefined) result.stage = "law";
  else if (vetoed) result.stage = "vetoed";
  else if (result.sentToGovernor !== undefined) result.stage = "sent to the Governor";
  return result;
}

/** The kinds of measure SUTRA numbers, by the letters that open its number, with the name the legislature prints. */
const KINDS: readonly [code: string, printed: string][] = [
  ["PC", "P. de la C."],
  ["PS", "P. del S."],
  ["RCC", "R. C. de la C."],
  ["RCS", "R. C. del S."],
];

/**
 * A measure's number as SUTRA writes it, "PC0887", from the number as
 * printed, "P. de la C. 887", when it is one of the kinds known here; or
 * SUTRA's own number, which a notice of another kind keeps as its number.
 */
export function codeOfBill(bill: string): string | undefined {
  if (/^[A-Z]{1,4}\d{1,6}$/.test(bill.trim())) return bill.trim();
  for (const [code, printed] of KINDS) {
    const pattern = new RegExp(`^${printed.split(" ").map(escapeRegExp).join("\\s*")}\\s*(\\d{1,6})$`, "i");
    const match = pattern.exec(bill.trim());
    if (match) return `${code}${match[1].padStart(4, "0")}`;
  }
  return undefined;
}

/** A measure's number as the legislature prints it, "P. de la C. 887", from SUTRA's "PC0887"; SUTRA's own when its kind is not one known here. */
export function billOfCode(code: string): string {
  const match = /^([A-Z]+)(\d+)$/.exec(code);
  const printed = match && KINDS.find(([letters]) => letters === match[1])?.[1];
  return match && printed ? `${printed} ${Number(match[2])}` : code;
}

/** Whether two of SUTRA's numbers name the same measure: "PC0887" and "PC887" do. */
export function sameMeasure(a: string, b: string): boolean {
  const [x, y] = [/^([A-Z]+)(\d+)$/.exec(a), /^([A-Z]+)(\d+)$/.exec(b)];
  return x !== null && y !== null && x[1] === y[1] && Number(x[2]) === Number(y[2]);
}

/** Each "<strong>label</strong> value" in a listing, by its label folded to plain lower-case letters without the colon. */
function labelledValues(html: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const [, label, value] of html.matchAll(/<strong\b[^>]*>([^<]*)<\/strong>([\s\S]*?)<\/p>/g)) {
    values.set(folded(plainText(label)).replace(/:$/, "").trim(), plainText(value));
  }
  return values;
}

/** A date as SUTRA writes it, month, day and year, "11/07/2025", as 2025-11-07; undefined when it is not one. */
function dateOf(text: string): string | undefined {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text.trim());
  const iso = match ? `${match[3]}-${match[1]}-${match[2]}` : undefined;
  return isCalendarDate(iso) ? iso : undefined;
}

/** Text with its accents taken off and its letters in lower case, for comparing names. */
export function folded(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** The visible text of a piece of markup: tags and comments taken out, entities read, runs of space made one. */
function plainText(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(amp|lt|gt|quot|apos|nbsp));/gi, (_, decimal: string | undefined, hex: string | undefined, named: string | undefined) => {
      if (named !== undefined) return { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " }[named.toLowerCase()] ?? "";
      const point = decimal !== undefined ? Number(decimal) : parseInt(hex ?? "", 16);
      return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "";
    })
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A response's whole body as text, or undefined once it passes the largest page read. */
async function textOf(response: Response): Promise<string | undefined> {
  if (Number(response.headers.get("content-length") ?? 0) > LARGEST_PAGE) {
    await response.body?.cancel();
    return undefined;
  }
  if (response.body === null) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks).toString("utf8");
    length += value.length;
    if (length > LARGEST_PAGE) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(value);
  }
}
