// What identifies a case: its name, citation, court, date and a link to the
// opinion on one of the two sites the tool fetches from. The lawyer types
// them to pin a case (additions.ts); an agent's suggested case (#4) gives the
// same, checked within the same limits and to the same two sites
// (suggestions.ts). Each is checked as it is sent or read (ADR 0004).

import { isLine } from "./attached.ts";
import { siteOf, type OpinionSite } from "./opinions.ts";
import { isCalendarDate } from "./watch.ts";

/** The longest each field of a pinned case may be, in characters. The Reader's form holds the same limits. */
export const CASE_LIMITS = { name: 300, citation: 100, court: 150, holds: 300, link: 2000 } as const;

/** What the lawyer types to pin a case. */
export interface CaseDetails {
  name: string;
  citation: string;
  court: string;
  /** The date of the decision, written as 2026-03-12. */
  decided: string;
  courtListener?: string;
  judiciary?: string;
  /** The lawyer's one-line note on what the case holds. */
  holds: string;
}

/**
 * The case the lawyer typed, or a pinned case as its file holds it, checked;
 * or what is wrong with it, for the caller to say. `field` gives each field
 * as it was sent or written. A link is kept only if it is on its own site,
 * so the tool never fetches from anywhere else.
 */
export function caseDetailsOf(field: (name: keyof CaseDetails) => unknown): CaseDetails | string {
  const text = (name: keyof CaseDetails) => {
    const value = field(name);
    return typeof value === "string" ? value.trim() : "";
  };
  const [name, citation, court, decided, holds, courtListener, judiciary] = (["name", "citation", "court", "decided", "holds", "courtListener", "judiciary"] as const).map(text);
  if (!isLine(name, CASE_LIMITS.name)) return "A pinned case needs the case's name, on one line.";
  if (!isLine(citation, CASE_LIMITS.citation)) return "A pinned case needs its citation, on one line, such as 2026 TSPR 41.";
  if (!isLine(court, CASE_LIMITS.court)) return "A pinned case needs the court that decided it, on one line.";
  if (!isCalendarDate(decided)) return "A pinned case needs the date of the decision, written as 2026-03-12.";
  if (!isLine(holds, CASE_LIMITS.holds)) return `A pinned case needs a note of one line, up to ${CASE_LIMITS.holds} characters, on what it holds.`;
  if (courtListener === "" && judiciary === "") return "A pinned case needs a link to its CourtListener page or to the Judiciary's copy.";
  if (courtListener !== "" && !isLinkTo(courtListener, "courtListener")) {
    return "The CourtListener link must be an https address on courtlistener.com. The tool fetches from nowhere else, so nothing was fetched.";
  }
  if (judiciary !== "" && !isLinkTo(judiciary, "judiciary")) {
    return "The Judiciary's link must be an https address on poderjudicial.pr. The tool fetches from nowhere else, so nothing was fetched.";
  }
  return {
    name,
    citation,
    court,
    decided,
    ...(courtListener !== "" ? { courtListener } : {}),
    ...(judiciary !== "" ? { judiciary } : {}),
    holds,
  };
}

/**
 * A citation however it is written, so that one case is one case: two
 * suggested cases (suggestions.ts), or two cases pinned to one provision
 * (additions.ts), whose citations give the same key are the same case, and a
 * suggested case whose citation is already pinned there is too. Agents and
 * the lawyer write one citation in more than one way: "2026 TSPR 41",
 * "2026  tspr 41" with a doubled or non-breaking space, "2026 T.S.P.R. 41".
 * So the key reads the citation with every run of spaces as one space,
 * without periods, and in small letters, after Unicode's compatibility forms
 * (a full-width digit, say) are read as the plain ones. Periods only
 * abbreviate in a citation, so dropping them joins no two that differ. The
 * spaces between its parts are kept: "2026 TSPR 4 1" is not 2026 TSPR 41. A
 * Court of Appeals docket number, which on CourtListener is often a ruling's
 * only citation (#68), is read without the spaces or hyphens between its
 * parts: KLAN202400781 and KLAN-2024-00781 are one case. No other citation
 * loses its hyphens. A citation is one line, so no other pair gives the same
 * key.
 */
export function citationKey(citation: string): string {
  const spaced = citation.normalize("NFKC").replace(/\./g, "").replace(/\s+/gu, " ").trim().toLowerCase();
  return spaced.replace(APPEALS_DOCKET, "kl$1$2$3");
}

/**
 * A Court of Appeals docket number: KL and two letters for the kind of
 * appeal, the year, and a five-digit number, such as KLAN202400781 or
 * KLCE-2024-01352, with spaces or hyphens (of any of Unicode's kinds) between
 * the parts or none. Read in small letters.
 */
const APPEALS_DOCKET = /\bkl([a-z]{2})[ \-\u2010-\u2015]*(\d{4})[ \-\u2010-\u2015]*(\d{5})\b/g;

/** Whether a value is a link of one line on the opinion site named. */
export function isLinkTo(value: unknown, site: OpinionSite): value is string {
  return isLine(value, CASE_LIMITS.link) && siteOf(value) === site;
}
