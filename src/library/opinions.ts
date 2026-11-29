// Opinion files (issue #1, "Shape"; issue #24): fetches an opinion's PDF when
// the lawyer pins a case or opens a suggested case (issue #71), from the
// Judiciary's site or CourtListener only. It
// is one of the tool's two kinds of outside call (ADR 0001). It runs here, on
// the lawyer's computer, never in the browser, only at the lawyer's click, and
// the request carries only the opinion's address: no cookie, no referrer, and
// nothing about the provision or the matter.
//
// A file is kept only when it arrived whole (CODING_STANDARDS.md, "A read
// from outside is whole, or it fails"): the connection did not end early,
// every byte an uncompressed answer announced arrived, and the file starts as
// a PDF starts and ends as a whole PDF ends. Its last revision ends with
// "startxref", the place where its last cross-reference section begins, and
// "%%EOF", and that place does begin one. A revision added later and cut off
// therefore fails, even though an earlier revision's end is still in the
// file. No more of the PDF than that is read; the tool does not parse
// opinions.
//
// Every reason a fetch fails is one short line, made from the tool's own
// words and the address, so it can be kept in the additions file.
//
// Tests cannot reach the real sites, so a stand-in on this machine may answer
// in their place: LEX_WORKBENCH_OPINION_STAND_IN names it. Every address is
// still checked against the two sites first, and only then sent to the
// stand-in, with the same path.

import { STATUS_CODES } from "node:http";

/** The environment variable that names a stand-in for both opinion sites. */
export const STAND_IN_VARIABLE = "LEX_WORKBENCH_OPINION_STAND_IN";

/** The two sites the tool fetches opinions from. */
export type OpinionSite = "judiciary" | "courtListener";

/** The longest opinion PDF the tool keeps. The longest opinions of the Tribunal Supremo are a few megabytes. */
export const LARGEST_OPINION = 50 * 1024 * 1024;
/** How long a fetch may take before the tool gives up and keeps the links only. */
const LONGEST_FETCH_MS = 30_000;
/** How many times a site may send the tool on to another address. */
const MOST_REDIRECTS = 5;
/** The longest stretch at a PDF's end that holds its last "startxref", its number and "%%EOF". */
const PDF_END_WITHIN = 1024;
/** Spaces, tabs, line breaks, form feeds and NUL bytes, which may follow a PDF's "%%EOF". */
const AFTER_THE_END = new Set([0x20, 0x09, 0x0a, 0x0d, 0x0c, 0x00]);

/** What fetching an opinion came to: its bytes and the address they came from, after any move within the two sites; or why there are none. */
export type Fetched = { kind: "fetched"; bytes: Buffer; from: string } | { kind: "not fetched"; reason: string };

/**
 * The site an address is on, if it is one of the two: an https address on
 * poderjudicial.pr or courtlistener.com, or a site under either, with no
 * name or password in it and no other port.
 */
export function siteOf(address: string): OpinionSite | undefined {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return undefined;
  }
  if (url.protocol !== "https:" || url.username !== "" || url.password !== "" || url.port !== "") return undefined;
  const host = url.hostname.toLowerCase();
  if (host === "poderjudicial.pr" || host.endsWith(".poderjudicial.pr")) return "judiciary";
  if (host === "courtlistener.com" || host.endsWith(".courtlistener.com")) return "courtListener";
  return undefined;
}

/** A stand-in's address, if it is a plain http address on this machine; otherwise what is wrong with it, naming the variable that gave it. */
export function standInOf(value: string, variable = STAND_IN_VARIABLE): URL | string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return `${variable} is not an address: ${value}`;
  }
  const onThisMachine = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.protocol !== "http:" || !onThisMachine || url.pathname !== "/" || url.search !== "" || url.username !== "" || url.password !== "") {
    return `${variable} must be an http address on this machine, such as http://127.0.0.1:8080, and nothing more: ${value}`;
  }
  return url;
}

/**
 * Fetches the PDF at an address on one of the two sites. A site may send the
 * tool on to another address, which is fetched only if it is on one of the
 * two sites too. Whatever goes wrong is the reason no copy is kept.
 */
export async function fetchOpinion(address: string, standIn: URL | undefined): Promise<Fetched> {
  let current = address;
  try {
    for (let hop = 0; hop <= MOST_REDIRECTS; hop++) {
      if (siteOf(current) === undefined) {
        return { kind: "not fetched", reason: `the site sent the tool on to ${shortened(current)}, which is not on the Judiciary's site or CourtListener, so it was not fetched.` };
      }
      const real = new URL(current);
      // The path is set on the stand-in's own address, never resolved against it: a path such as //elsewhere/ would otherwise name another host.
      const sent = standIn ? Object.assign(new URL(standIn), { pathname: real.pathname, search: real.search }) : real;
      const response = await fetch(sent, {
        redirect: "manual",
        credentials: "omit",
        referrerPolicy: "no-referrer",
        headers: { accept: "application/pdf" },
        signal: AbortSignal.timeout(LONGEST_FETCH_MS),
      });
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location !== null) {
        await response.body?.cancel();
        current = new URL(location, real).href;
        continue;
      }
      if (response.status !== 200) {
        await response.body?.cancel();
        // The status is named by Node's own list, never by the words the site sent, which could be anything.
        return { kind: "not fetched", reason: `the site answered ${response.status} ${STATUS_CODES[response.status] ?? ""}`.trimEnd() + "." };
      }
      const bytes = await bodyOf(response);
      if (bytes === "too large") return { kind: "not fetched", reason: `the file is larger than ${LARGEST_OPINION / 1024 / 1024} MB.` };
      if (bytes === "cut short" || isShorterThanAnnounced(response, bytes)) {
        return { kind: "not fetched", reason: "the site's answer was cut short: fewer bytes arrived than it said it would send." };
      }
      if (!bytes.subarray(0, 5).equals(Buffer.from("%PDF-"))) return { kind: "not fetched", reason: "what the site sent is not a PDF, so there is no opinion file at that address: it may be a page about the case, not the opinion itself." };
      if (!endsAsAPdfEnds(bytes)) return { kind: "not fetched", reason: "the file the site sent is not a whole PDF: its end is missing or cut short." };
      return { kind: "fetched", bytes, from: current };
    }
    return { kind: "not fetched", reason: `the site sent the tool on more than ${MOST_REDIRECTS} times.` };
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "TimeoutError";
    return { kind: "not fetched", reason: timedOut ? `the site did not answer within ${LONGEST_FETCH_MS / 1000} seconds.` : "the site could not be reached." };
  }
}

/** The longest an address is written in a reason, so the reason stays one short line. */
const LONGEST_ADDRESS_IN_A_REASON = 200;

/** An address as a reason names it: whole if it is short, otherwise its start, marked as cut. */
function shortened(address: string): string {
  return address.length <= LONGEST_ADDRESS_IN_A_REASON ? address : `${address.slice(0, LONGEST_ADDRESS_IN_A_REASON)}… (cut short)`;
}

/**
 * A response's whole body; "too large" once it passes the largest size kept;
 * or "cut short" when the connection ends before the body does. Running out
 * of time is left to the caller, which says so.
 */
async function bodyOf(response: Response): Promise<Buffer | "too large" | "cut short"> {
  if (Number(response.headers.get("content-length") ?? 0) > LARGEST_OPINION) {
    await response.body?.cancel();
    return "too large";
  }
  if (response.body === null) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    let read: ReadableStreamReadResult<Uint8Array>;
    try {
      read = await reader.read();
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") throw error;
      return "cut short";
    }
    if (read.done) return Buffer.concat(chunks);
    length += read.value.length;
    if (length > LARGEST_OPINION) {
      await reader.cancel().catch(() => undefined);
      return "too large";
    }
    chunks.push(read.value);
  }
}

/**
 * Whether fewer bytes arrived than the response's Content-Length announced.
 * A compressed answer announces its compressed length, which says nothing of
 * the file's, so only an answer sent as it is can be checked this way.
 */
function isShorterThanAnnounced(response: Response, bytes: Buffer): boolean {
  const announced = response.headers.get("content-length");
  const encoding = (response.headers.get("content-encoding") ?? "identity").trim().toLowerCase();
  return announced !== null && /^\d+$/.test(announced.trim()) && encoding === "identity" && bytes.length < Number(announced);
}

/**
 * Whether a PDF ends as a whole one does. Apart from trailing spaces, line
 * breaks and NUL bytes, its last bytes are "startxref", a number, a line
 * break and "%%EOF"; and the number is a place earlier in the file where a
 * cross-reference section begins: "xref", or an object header such as
 * "12 0 obj", which begins a cross-reference stream.
 */
function endsAsAPdfEnds(bytes: Buffer): boolean {
  let end = bytes.length;
  while (end > 0 && AFTER_THE_END.has(bytes[end - 1])) end--;
  const start = Math.max(0, end - PDF_END_WITHIN);
  const last = /startxref[ \t\r\n\f\0]+(\d{1,15})[ \t\f\0]*(?:\r\n|\r|\n)[ \t\f\0]*%%EOF$/.exec(bytes.subarray(start, end).toString("latin1"));
  if (!last) return false;
  const section = Number(last[1]);
  if (section >= start + last.index) return false;
  return /^[ \t\r\n\f\0]*(?:xref|\d+[ \t\r\n\f\0]+\d+[ \t\r\n\f\0]+obj)/.test(bytes.subarray(section, section + 64).toString("latin1"));
}
