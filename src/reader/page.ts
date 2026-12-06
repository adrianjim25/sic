// The Reader's page: one body of law per page (issue #58), a continuous page
// of its provision cards, each headed by its number and title, after an
// opening section with what its text status says of the whole body. The rail
// lists every body of law held, and the chapters of the one being read. It
// shows only what the Library holds, and knows nothing about any one body of
// law. Each body of law says when its mechanical check ran and that it
// passed; one left out of the Library says why.
//
// The first body of law held is read at "/", and every other at
// "/?body=<short name>". Every link the tool makes to a card in another body
// of law leads to that body's page.
//
// Each cross-reference in a provision's words is a link to the card it names,
// with a peek button beside it that opens the target's words in a popover on
// the same page, so the lawyer need not leave the card. Every card shows at its
// top what refers to it, each entry with the words that make the reference.
//
// Every page shows each body of law's amendment register: its number, the day
// it was signed and its latest law (ADR 0004, issue #11). A provision that a
// law in the register changed, where the change is not approved, shows a
// "superseded" notice above its words; a provision such a law adds shows no
// wording. A provision whose amendment the lawyer approved shows the law's
// wording, and its text status says it was applied by hand (issue #12). The
// Reader's script remembers the newest register it has shown and
// warns on every page if it is later shown an older one.

import type { Address } from "../library/address.ts";
import { formatAddress, formatIdentity, provisionLink, quoteLink } from "../library/address.ts";
import type {
  CrossReference,
  LeftOut,
  BaseTextReport,
  BuiltBodyOfLaw,
  LibraryBuild,
  MechanicalCheck,
  NumberedText,
  Paragraph,
  Provision,
  RuleGroup,
  StructureUnit,
  Target,
} from "../library/build.ts";
import { pathsBefore, unitsEntered } from "../library/build.ts";
import { definitionReviewPathOf } from "./definition-review.ts";
import { inTextOrder, type Hit, type Jump, type SearchAnswer } from "../library/query.ts";
import { citeNotHeld } from "../library/second-cite.ts";
import type { AppliedOperation } from "../library/amendments.ts";
import { reviewPageFor, type RegisterContents } from "../library/register.ts";
import { addedNotApprovedOf, flagOf, numberingFingerprintOf, openedBy, referredToAsWholeOf, referredToByOf, registersOf, wholeOf, type ProvisionLink, type RegisterLine, type Referring } from "../library/served.ts";
import type { Renumbering } from "../library/history.ts";
import { checkQuote, type QuotedPlace } from "../library/quote.ts";
import { definitionOf, describeWhereItApplies, governedTermsUsedIn, isGoverned, membersOf, mentionsOf, provisionsUsingEach, termPlacesIn, termPlacesInTitle, termsUsedIn, withoutDismissed, type DefinedTerm, type GovernedTerm } from "../library/defined-terms.ts";
import { renumberingsInEffect } from "../library/history.ts";
import { inferredOn, type Concept, type Quoted } from "../library/inferred.ts";
import type { StatusMark, TextStatus } from "../library/status.ts";
import {
  billHeading,
  describeBill,
  describeLaterLaw,
  describeOfficial,
  describeStage,
  describeStatus,
  formatPages,
  markOf,
  supersededBy,
  textStatusOf,
} from "../library/status.ts";
import type { BodyOfLawWatch, MeasureNotice, Watch } from "../library/watch.ts";
import { LONGEST_NOTE, LONGEST_REASON, NOT_VOUCHED_FOR, noteFingerprintOf, type Additions, type PageComparison, type PinnedCase } from "../library/additions.ts";
import { CASE_LIMITS, type CaseDetails } from "../library/case-details.ts";
import { siteOf } from "../library/opinions.ts";
import type { FileProblems } from "../library/plain-files.ts";
import { CANNOT_BE_ACCEPTED_UNSEEN, type SuggestedCase, type SuggestedAlsoReadLink, type Suggestions } from "../library/suggestions.ts";
import type { KeptCopy } from "../library/kept-copies.ts";

/**
 * The superseded notice of every served provision and rule group that a law
 * in its register changed without an approved change, by provision identity.
 * Every place that shows such words shows the notice with them: the card, a
 * peek, a search result.
 */
export type SupersededNotices = Map<string, string>;

export function supersededNoticesOf({ library, checkReport }: LibraryBuild): SupersededNotices {
  const notices: SupersededNotices = new Map();
  for (const report of checkReport.bodiesOfLaw) {
    const body = library.bodiesOfLaw.find((b) => b.shortName === report.shortName);
    if (!body || !report.register || report.problem !== undefined) continue;
    for (const numbered of [...body.ruleGroups, ...body.provisions]) {
      const notice = renderSuperseded(body, textStatusOf(body, numbered, undefined, report.register, report.amendments?.applied ?? []));
      if (notice !== "") notices.set(formatIdentity(numbered.identity), notice);
    }
  }
  return notices;
}

/**
 * What a quote link (issue #20) shows on the card it opens: the places of the
 * quoted words, highlighted, or why they are not there.
 */
export type QuoteOnPage = { identity: string; places: QuotedPlace[] } | { identity: string; problem: string };

/** What the Reader shows for a quote link, from the Library alone; undefined when the link names no provision. */
export function quoteOnPage(build: LibraryBuild, link: ProvisionLink): QuoteOnPage | undefined {
  const opened = openedBy(build, link);
  const held = opened?.held;
  if (!held || link.quote === undefined) return undefined;
  const identity = formatIdentity(held.numbered.identity);
  const served = held.body.baseText.language;
  if (link.language !== undefined && link.language !== served) {
    return { identity, problem: `The quoted words cannot be checked here: this provision is served only in ${served}, and the link quotes it in ${link.language}.` };
  }
  const { words, places } = checkQuote(held.numbered, link.quote);
  if (words === "") return { identity, problem: "The link quotes no words." };
  return places.length > 0 ? { identity, places } : { identity, problem: `The quoted words are not in this provision: “${words}”.` };
}

/**
 * The Reader's page for one body of law, `reading`, by its short name: the
 * first body held when none is named. A quote link's page highlights the
 * quoted words; the page shown just after pinning a case opens the kept copy
 * it names, `shown`, beside its provision. The caller checks that the Library
 * holds the body named.
 */
export function renderReaderPage(
  wholeBuild: LibraryBuild,
  watch: Watch,
  additions: Additions,
  suggestions: Suggestions,
  reading?: string,
  quote?: QuoteOnPage,
  shown?: string,
  watchRunning = false,
): string {
  // Every view below reads the build as the lawyer is shown it.
  const build = withoutDismissedTerms(wholeBuild, additions);
  const { library, checkReport } = build;
  const first = firstBodyOf(build);
  const shortName = reading ?? first;
  const notices = supersededNoticesOf(build);
  const served = servedBodiesOf(build);
  const links = new Links(
    library.bodiesOfLaw,
    (numbered) => notices.get(formatIdentity(numbered.identity)) ?? "",
    additions,
    suggestions,
    numberingFingerprintOf(build),
    { reading: shortName, first, titles: new Map(checkReport.bodiesOfLaw.map((r) => [r.shortName, r.title])) },
    quote,
    shown,
  );
  const report = checkReport.bodiesOfLaw.find((r) => r.shortName === shortName);
  const body = served.find((b) => b.shortName === shortName);
  let shownBody = `<p class="empty">The Library holds no body of law yet. To add one, give your agent (Claude Code or Codex) the law's PDF and say “Ingest this”.</p>`;
  if (report && body && report.check && report.register) {
    const problems = {
      additions: additions.problems().find((p) => p.shortName === body.shortName),
      suggestions: suggestions.problems().find((p) => p.shortName === body.shortName),
    };
    const registerLine = registersOf(build).find((line) => line.shortName === body.shortName);
    shownBody = renderBodyOfLaw(body, report.check, report.register, registerLine, report.amendments?.applied ?? [], links, report.pdf !== undefined, watch.get(body.shortName), problems, watchRunning, report.reading?.inferredLeftOut?.length ?? 0);
  } else if (report) {
    shownBody = renderNotServed(report);
  }
  const rail = checkReport.bodiesOfLaw.length > 0 ? `${renderRail(build, served, shortName, first)}\n` : "";
  // The peeks are rendered last: rendering the cards is what finds the provisions they show.
  const content = `${rail}${links.renderSuggestionsWaiting(served)}${shownBody}`;
  // The side panel follows the provision in focus: the Reader's script fills it from that card's own panel.
  const sidePanel = `<aside id="side-panel" class="side-panel-following" aria-label="Side panel: the provision in focus" hidden></aside>`;
  return renderPage("Reader", content, registersOf(build), "", `${sidePanel}\n${links.renderPeeks()}`, mastheadOf(build, shortName));
}

/** The button that dismisses an item of the agent's reading shown on a provision's card or side panel. */
function dismissForm(identity: string, fingerprint: string): string {
  return `<form class="dismiss-reading" method="post" action="/additions/reading/dismiss"><input type="hidden" name="identity" value="${escapeHtml(identity)}"><input type="hidden" name="fingerprint" value="${escapeHtml(fingerprint)}"><button type="submit" title="Keeps it in your additions file as dismissed, so it is not shown again, even when an agent writes it again">Dismiss</button></form>`;
}

/** The build as the lawyer is shown it: each body of law without the governed terms the lawyer dismissed (issue #169). */
function withoutDismissedTerms(build: LibraryBuild, additions: Additions): LibraryBuild {
  const bodiesOfLaw = build.library.bodiesOfLaw.map((body) => withoutDismissed(body, (fingerprint) => additions.isDismissed(body.shortName, fingerprint)));
  return { ...build, library: { ...build.library, bodiesOfLaw } };
}

/** Where a concept's page is: by its body of law and its fingerprint. */
export function conceptHref(shortName: string, concept: Concept): string {
  return `/concept?${new URLSearchParams({ in: shortName, fingerprint: concept.fingerprint }).toString()}`;
}

/**
 * A concept's page (issue #163): its name and description, labelled as the
 * agent's reading, and every provision under it, each with the words it
 * rests on as a quote link. Undefined when the body of law serves no such
 * concept, or the lawyer dismissed it.
 */
export function renderConceptPage(build: LibraryBuild, additions: Additions, shortName: string, fingerprint: string): string | undefined {
  const body = servedBodiesOf(build).find((b) => b.shortName === shortName);
  const concept = body?.concepts.find((c) => c.fingerprint === fingerprint);
  if (!body || !concept || additions.isDismissed(shortName, fingerprint)) return undefined;
  const first = firstBodyOf(build);
  const numbered = [...body.ruleGroups, ...body.provisions];
  const rows = concept.provisions.flatMap((q) => {
    const n = numbered.find((x) => formatIdentity(x.identity) === formatIdentity(q.identity));
    if (!n) return [];
    const to = `<a href="${escapeHtml(cardHref(n.address, first))}">${escapeHtml(`${body.provisionWord} ${n.address.number}`)}</a>`;
    const quote = `<a class="reading-quote" href="${escapeHtml(quoteLink(q.identity, n.address, body.baseText.language, q.quote))}">“${escapeHtml(q.quote)}”</a>`;
    return [`<li>${to} <span class="title">${escapeHtml(n.title)}</span> <span class="rests-on">Rests on ${quote}</span></li>`];
  });
  const content = `<section class="concept-page agents-reading" data-whose="agent">
<p class="label">A concept of the agent's reading <span class="whose">inferred by an agent, not the text of the law</span></p>
<h1>${escapeHtml(concept.name)}</h1>
<p class="description">${escapeHtml(concept.description)}</p>
<p class="label">Provisions under it</p>
<ul class="concept-provisions">
${rows.join("\n")}
</ul>
<p><a class="button" href="${escapeHtml(readerHref(shortName, first))}">Back to ${escapeHtml(body.title)}</a></p>
</section>`;
  return renderPage("Concept", content, registersOf(build), "", "", mastheadOf(build, shortName));
}

/** The answer to a concept's page that is not there: none so named, or dismissed. */
export function renderNoSuchConcept(build: LibraryBuild, shortName: string): string {
  const back = holdsBody(build, shortName) ? readerHref(shortName, firstBodyOf(build)) : "/";
  return renderPage("Concept", `<p class="nothing-found">The agent's reading has no such concept, or you dismissed it.</p>\n<p><a class="button" href="${escapeHtml(back)}">Back to the Reader</a></p>`, registersOf(build), "", "", mastheadOf(build));
}

/** Where a body of law's terms page is. */
export function termsHref(shortName: string): string {
  return `/terms?${new URLSearchParams({ in: shortName }).toString()}`;
}

/**
 * A body of law's terms page (issue #162): its defined terms, then its
 * governed terms and concepts, labelled as the agent's reading, then the
 * sentences the sweep found that look like definitions and are not declared.
 * Each term has its provision, where it applies, its definition or its
 * governing provision's opening words with their superseded notice, and the
 * provisions that use it. Undefined when the Library does not hold the body.
 */
export function renderTermsPage(wholeBuild: LibraryBuild, additions: Additions, shortName: string): string | undefined {
  const build = withoutDismissedTerms(wholeBuild, additions);
  if (!holdsBody(build, shortName)) return undefined;
  const page = (content: string) => renderPage("Terms", content, registersOf(build), "", "", mastheadOf(build, shortName));
  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === shortName);
  const body = servedBodiesOf(build).find((b) => b.shortName === shortName);
  const first = firstBodyOf(build);
  if (!report || !body) return page(`<p class="nothing-found">${escapeHtml(notServedReason(build, shortName) ?? "")}</p>\n${backToReader}`);
  const notices = supersededNoticesOf(build);
  const numbered = [...body.ruleGroups, ...body.provisions];
  const link = (n: NumberedText) => `<a href="${escapeHtml(cardHref(n.address, first))}">${escapeHtml(`${body.provisionWord} ${n.address.number}`)}</a>`;
  const using = provisionsUsingEach(body);
  const usedIn = (term: DefinedTerm | GovernedTerm) => `<p class="used-in">Used in ${(using.get(term) ?? []).map(link).join(", ") || "no provision"}</p>`;
  const noneIfEmpty = (items: string[]) => (items.length > 0 ? items.join("\n") : `<li>None.</li>`);

  const defined = body.definedTerms.flatMap((term) => {
    const definition = definitionOf(body, term);
    if (!definition) return [];
    const { source, paragraphs } = definition;
    const words = paragraphs.map((p) => `<div class="depth-${Math.min(p.depth, MAX_DEPTH)}">${escapeHtml(p.words)}</div>`).join("\n");
    return [
      `<li class="term" data-term="${escapeHtml(term.term)}"><span class="term">${escapeHtml(term.term)}</span> <span class="defined-in">defined in ${link(source)}, ${escapeHtml(describeWhereItApplies(term, `${body.provisionWord} ${source.address.number}`))}</span>
${notices.get(formatIdentity(source.identity)) ?? ""}<div class="definition-words">
${words}
</div>
${usedIn(term)}</li>`,
    ];
  });
  const governed = body.governedTerms.map((term) => {
    const governing = term.governedBy.flatMap((identity) => numbered.find((n) => formatIdentity(n.identity) === formatIdentity(identity)) ?? []);
    const words = governing
      .map((g) => {
        // A rule group with no words of its own opens with its first member's, as on its card.
        const from = g.text.length > 0 ? g : membersOf(body, g)[0];
        const opening = from?.text[0];
        const notice = [g, ...(from && from !== g ? [from] : [])].map((n) => notices.get(formatIdentity(n.identity)) ?? "").join("");
        return `<div class="governing-words"><span class="governing-title">${escapeHtml(g.title)}</span>${opening ? ` ${escapeHtml(openingWords(opening.words))}` : ""}</div>${notice}`;
      })
      .join("\n");
    return `<li class="term" data-term="${escapeHtml(term.term)}"><span class="term">${escapeHtml(term.term)}</span> <span class="governed-by">governed by ${governing.map(link).join(" and ")}, as an agent reads it</span>
${words}
${usedIn(term)}</li>`;
  });
  const concepts = body.concepts
    .filter((c) => !additions.isDismissed(shortName, c.fingerprint))
    .map((c) => `<li><a href="${escapeHtml(conceptHref(shortName, c))}">${escapeHtml(c.name)}</a> <span class="description">${escapeHtml(c.description)}</span></li>`);
  const unaccounted = (report.reading?.unaccounted ?? []).map(({ provision, words }) => {
    const n = numbered.find((x) => formatAddress(x.address) === provision);
    // The sentence is the provision's words, so their superseded notice goes with them, as on its card.
    return `<li>${n ? link(n) : escapeHtml(shownAddress(body, provision))} <q>${escapeHtml(words)}</q>${n ? (notices.get(formatIdentity(n.identity)) ?? "") : ""}</li>`;
  });

  const reading = report.reading;
  const title = escapeHtml(body.title);
  const whose =
    reading?.refused !== undefined
      ? `The agent's reading of ${title} is refused, so it has no terms. ${escapeHtml(reading.refused)}`
      : reading?.written
        ? `From the agent's reading, written by ${escapeHtml(reading.written.by)} on ${escapeHtml(reading.written.on)}. Every term is checked against the text at each build.`
        : `${title} has no agent's reading, so it has no terms.`;
  return page(`<section class="terms-page">
<h1>Terms: ${title}</h1>
<p class="reading-line">${whose}</p>
<h2>Defined terms</h2>
<ul class="terms defined-terms">
${noneIfEmpty(defined)}
</ul>
<div class="agents-reading" data-whose="agent">
<h2>Governed terms <span class="whose">an agent's reading, not the text</span></h2>
<ul class="terms governed-terms">
${noneIfEmpty(governed)}
</ul>
<h2>Concepts <span class="whose">an agent's reading, not the text</span></h2>
<ul class="concepts">
${noneIfEmpty(concepts)}
</ul>
</div>
<h2>Sentences that look like definitions and are not declared</h2>
<ul class="unaccounted">
${noneIfEmpty(unaccounted)}
</ul>
<p><a class="button" href="${escapeHtml(readerHref(shortName, first))}">Back to ${title}</a></p>
</section>`);
}

/** The answer to a page asked for a body of law the Library does not hold: said plainly, with no nearest guess. */
export function renderNoSuchBody(build: LibraryBuild, shortName: string): string {
  return renderPage("Reader", `<p class="nothing-found">${noSuchBody(build, shortName)}</p>\n${backToReader}`, registersOf(build), "", "", mastheadOf(build));
}

/**
 * Why a body of law the Library holds serves no text, from its check report;
 * undefined when its text is served or the Library does not hold it.
 */
export function notServedReason(build: LibraryBuild, shortName: string): string | undefined {
  const report = build.checkReport.bodiesOfLaw.find((r) => r.shortName === shortName);
  if (!report || servedBodiesOf(build).some((body) => body.shortName === shortName)) return undefined;
  return `No text of ${report.title} is served. ${report.problem ?? "Its base text was not checked."}`;
}

/**
 * The answer to a jump or a search asked of a body of law whose text is set
 * aside, or of none when the Library holds none: why, and nothing from any
 * other body of law in its place.
 */
export function renderNotServedAnswer(build: LibraryBuild, place: "Jump" | "Search", shortName: string | undefined): string {
  const why = (shortName === undefined ? undefined : notServedReason(build, shortName)) ?? "The Library holds no body of law yet.";
  const outcome = place === "Jump" ? "The Reader has not moved." : "Nothing was searched.";
  return renderPage(place, `<p class="nothing-found">${escapeHtml(why)} ${outcome}</p>\n${backToReader}`, registersOf(build), "", "", mastheadOf(build, shortName));
}

/** That the Library holds no body of law with a short name, and which it holds. */
function noSuchBody(build: LibraryBuild, shortName: string): string {
  const held = build.checkReport.bodiesOfLaw.map((report) => report.title);
  const holds = held.length === 0 ? "It holds none." : `It holds ${held.length === 1 ? held[0] : `${held.slice(0, -1).join(", ")} and ${held.at(-1)}`}.`;
  return `The Library holds no body of law with the short name “${escapeHtml(shortName)}”. ${escapeHtml(holds)}`;
}

/** The short name of the first body of law the Library holds, read at "/"; undefined when it holds none. */
export function firstBodyOf(build: LibraryBuild): string | undefined {
  return build.checkReport.bodiesOfLaw[0]?.shortName;
}

/** Whether the Library holds a body of law with this short name, whether or not its text is served. */
export function holdsBody(build: LibraryBuild, shortName: string): boolean {
  return build.checkReport.bodiesOfLaw.some((report) => report.shortName === shortName);
}

/** The bodies of law whose text is served, in the Library's order. */
function servedBodiesOf({ library, checkReport }: LibraryBuild): BuiltBodyOfLaw[] {
  return checkReport.bodiesOfLaw.flatMap((report) => {
    const body = library.bodiesOfLaw.find((b) => b.shortName === report.shortName);
    return body && report.check?.passed && report.register ? [body] : [];
  });
}

/**
 * What the masthead's boxes know of the body of law being read, and every
 * body held, whether or not its text is served: a search asked of one whose
 * text is set aside is answered with why, never from another body.
 */
export function mastheadOf(build: LibraryBuild, reading?: string, searchedIn?: string): Masthead {
  const served = servedBodiesOf(build).map((body) => body.shortName);
  return { reading: reading ?? firstBodyOf(build), bodies: build.checkReport.bodiesOfLaw.map(({ shortName, title }) => ({ shortName, title, served: served.includes(shortName) })), searchedIn };
}

/**
 * The link to a body of law's page, at an anchor when one is given, with any
 * other fields the page is asked with: "/#rpc-52.2" for the first body held,
 * "/?body=lpau#lpau-3.14" for another.
 */
export function readerHref(shortName: string, first: string | undefined, anchor = "", fields: [string, string][] = []): string {
  const query = new URLSearchParams();
  if (shortName !== first) query.set("body", shortName);
  for (const [name, value] of fields) query.set(name, value);
  const asked = query.toString().replace(/\+/g, "%20");
  return `/${asked === "" ? "" : `?${asked}`}${anchor === "" ? "" : `#${encodeURIComponent(anchor)}`}`;
}

/** The link to a provision's or rule group's card, or an inciso's paragraph, on its body of law's page. */
export function cardHref(address: Address, first: string | undefined, fields: [string, string][] = []): string {
  return readerHref(address.bodyOfLaw, first, idOf(address), fields);
}

/**
 * The rail: every body of law the Library holds, each a link to its page, one
 * whose text is not served with the reason; and under the one being read, a
 * link to its terms page and its outermost units of structure, such as the Rules' chapters, each a link to
 * its heading. The keys hint sits at its foot.
 */
function renderRail({ checkReport }: LibraryBuild, served: BuiltBodyOfLaw[], reading: string | undefined, first: string | undefined): string {
  const items = checkReport.bodiesOfLaw.map((report) => {
    const body = served.find((b) => b.shortName === report.shortName);
    const current = report.shortName === reading;
    const name = `<a href="${escapeHtml(readerHref(report.shortName, first))}"${current ? ` aria-current="page"` : ""}>${escapeHtml(report.title)}</a>`;
    const note = body ? "" : `\n<p class="rail-note">No text of this body of law is served. ${escapeHtml(report.problem ?? "Its base text was not checked.")}</p>${finishSettingUp(report)}`;
    const chapters = body && current ? `\n<a class="rail-terms button" href="${escapeHtml(termsHref(body.shortName))}">Terms</a>\n${renderChapters(body)}` : "";
    return `<li class="rail-body${current ? " current" : ""}">${name}${note}${chapters}</li>`;
  });
  const keys = `<p class="keys">Keys: <kbd>j</kbd> next provision, <kbd>k</kbd> previous, <kbd>g</kbd> go to a number, <kbd>/</kbd> search.</p>`;
  return `<nav class="rail" aria-label="Bodies of law and chapters">\n<ul>\n${items.join("\n")}\n</ul>\n${keys}\n</nav>`;
}

/** A body of law's outermost units of structure, each a link to its heading on its page. */
function renderChapters(body: BuiltBodyOfLaw): string {
  const outermost: StructureUnit[] = [];
  let previous: StructureUnit[] = [];
  for (const provision of body.provisions) {
    for (const { unit, depth } of unitsEntered(previous, provision.structure)) if (depth === 0) outermost.push(unit);
    previous = provision.structure;
  }
  const items = outermost.map(
    (unit) =>
      `<li><a href="#${escapeHtml(encodeURIComponent(structureAnchorOf(body, unit)))}">${structureHeadingWords(unit)}</a></li>`,
  );
  return `<ol>\n${items.join("\n")}\n</ol>`;
}

/** A structure unit's heading: its level and number, then its name; a unit with no number shows its line as printed. */
function structureHeadingWords(unit: StructureUnit): string {
  const name = `<span class="name">${escapeHtml(unit.name)}</span>`;
  return unit.number === "" ? name : `<span class="level">${escapeHtml(unit.level)} ${escapeHtml(unit.number)}</span> ${name}`;
}

/** Where an outermost unit of structure's heading sits on the Reader page: "rpc-capitulo-IV". */
function structureAnchorOf(body: BuiltBodyOfLaw, unit: StructureUnit): string {
  const level = unit.level
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
  return `${body.shortName}-${level}-${unit.number || unit.name}`;
}

/** Where a provision's or rule group's card sits on the Reader page: "rpc-52.2". */
export function anchorOf(address: Address): string {
  return `${address.bodyOfLaw}-${address.number}`;
}

/**
 * The notice at the top of the Reader when a link or a jump opened it
 * (ADR 0003): a link made before a renumbering, or a number that belonged to
 * another provision before one. It is made from the Library alone; the
 * link's words are used only to look up what it names. Empty when there is
 * nothing to say.
 */
export function renderOpenedNotice(build: LibraryBuild, link: ProvisionLink): string {
  const opened = openedBy(build, link);
  if (!opened) return "";
  const name = (body: BuiltBodyOfLaw, numbered: NumberedText) =>
    `<a href="#${escapeHtml(idOf(numbered.address))}">${escapeHtml(body.provisionWord)} ${escapeHtml(numbered.address.number)}</a>`;
  if ("renumbered" in opened) {
    const [first] = opened.renumbered;
    if (!first) return "";
    const laws = opened.renumbered.map((r) => `${escapeHtml(r.law)} renumbered it as ${escapeHtml(r.to)}`).join("; ");
    return `<p class="opened-notice">The link you opened names this provision as ${escapeHtml(first.from)}. ${laws}, so it is ${name(opened.held.body, opened.held.numbered)} today.</p>`;
  }
  if (opened.formerHolders.length === 0) return "";
  const today = opened.held ? `${escapeHtml(opened.address)} is ${name(opened.held.body, opened.held.numbered)} today.` : `No provision has the address ${escapeHtml(opened.address)} today.`;
  const before = opened.formerHolders.map(
    ({ renumbering, held }) => ` Before ${escapeHtml(renumbering.law)} renumbered it, the number belonged to another provision, which is ${name(held.body, held.numbered)} today.`,
  );
  return `<p class="opened-notice">${today}${before.join("")}</p>`;
}

/** The Reader's page with a notice at the top of its content. */
export function withNotice(page: string, notice: string): string {
  return notice === "" ? page : page.replace("<main>\n", () => `<main>\n${notice}\n`);
}

/**
 * The answer to a typed jump that lands on no card (issue #58): nothing was
 * typed, the Library holds no body of law with the short name typed, the
 * body named or being read has no provision with that number, no provision
 * carries the second cite typed, or the words are none of these (issue #61).
 * Never a near guess.
 * The page's boxes stay on the body that was being read.
 */
export function renderJumpAnswer(build: LibraryBuild, jumped: Exclude<Jump, { kind: "found" }>, reading: string | undefined): string {
  const what =
    jumped.kind === "nothing typed"
      ? "No number was typed."
      : jumped.kind === "no such body"
        ? noSuchBody(build, jumped.shortName)
        : jumped.kind === "cite not held"
          ? escapeHtml(citeNotHeld(jumped.cite, jumped.name))
          : jumped.kind === "not reached"
            ? `“${escapeHtml(jumped.typed)}” is not a provision number in ${escapeHtml(jumped.body.title)}, an address, or a second cite in a written style the Library accepts.`
            : `No provision is numbered “${escapeHtml(jumped.number)}” in ${escapeHtml(jumped.body.title)}.`;
  const back = reading === undefined ? backToReader : `<p><a class="button" href="${escapeHtml(readerHref(reading, firstBodyOf(build)))}">Back to the Reader</a></p>`;
  return renderPage("Jump", `<p class="nothing-found">${what} The Reader has not moved.</p>\n${back}`, registersOf(build), "", "", mastheadOf(build, reading));
}

/**
 * The answer to a word search, in the body of law with the short name `only`
 * or in every one: each sentence the words appear in, with the words marked,
 * or a plain statement that nothing was found. A search of every body of law,
 * where the Library holds more than one, names each hit's body.
 */
export function renderSearchAnswer(build: LibraryBuild, { words, hits }: SearchAnswer, notices: SupersededNotices, only: string | undefined, reading: string | undefined): string {
  const registers = registersOf(build);
  // The page's boxes stay on the body of law that was being read, whatever the search covered.
  const masthead = mastheadOf(build, only ?? reading, only ?? "all");
  const back = masthead.reading === undefined ? backToReader : `<p><a class="button" href="${escapeHtml(readerHref(masthead.reading, firstBodyOf(build)))}">Back to the Reader</a></p>`;
  if (words === "") return renderPage("Search", `<p class="nothing-found">Nothing was found: no words were searched for.</p>\n${back}`, registers, words, "", masthead);
  if (hits.length === 0) {
    return renderPage("Search", `<p class="nothing-found">Nothing was found for “${escapeHtml(words)}”.</p>\n${back}`, registers, words, "", masthead);
  }
  const count = `${hits.length} ${hits.length === 1 ? "sentence" : "sentences"}`;
  const nameBodies = only === undefined && masthead.bodies.length > 1;
  const first = firstBodyOf(build);
  return renderPage(
    "Search",
    `<p class="found">“${escapeHtml(words)}” is in ${count}.</p>\n<ol class="results">\n${hits.map((hit) => renderHit(hit, notices, first, nameBodies)).join("\n")}\n</ol>`,
    registers,
    words,
    "",
    masthead,
  );
}

/** One search result, naming its body of law when asked to. Words a law has superseded carry the same notice as on their card. */
function renderHit({ body, numbered, sentence, matches }: Hit, notices: SupersededNotices, first: string | undefined, nameBody: boolean): string {
  let marked = "";
  let at = 0;
  for (const { start, end } of matches) {
    marked += `${escapeHtml(sentence.slice(at, start))}<mark>${escapeHtml(sentence.slice(start, end))}</mark>`;
    at = end;
  }
  marked += escapeHtml(sentence.slice(at));
  const heading = `${escapeHtml(body.provisionWord)} ${escapeHtml(numbered.address.number)} <span class="title">${escapeHtml(numbered.title)}</span>`;
  const notice = notices.get(formatIdentity(numbered.identity)) ?? "";
  const inBody = nameBody ? `<p class="hit-body">In ${escapeHtml(body.title)}</p>` : "";
  return `<li class="result"><a href="${escapeHtml(cardHref(numbered.address, first))}">${heading}</a>${inBody}${notice}<p class="sentence">${marked}</p></li>`;
}

const backToReader = `<p><a class="button" href="/">Back to the Reader</a></p>`;

/** The answer to a change to the lawyer's additions that was refused: why, and the way back to the card. */
export function renderAdditionAnswer(message: string, back: string | undefined, registers: RegisterLine[], masthead: Masthead, draft?: string): string {
  const link = backToCard(back);
  // A note the lawyer typed is shown back, so a refused change never loses it.
  const typed = draft === undefined || draft.trim() === "" ? "" : `\n<p>What you typed, to copy before you go back:</p>\n<pre class="draft">${escapeHtml(draft)}</pre>`;
  return renderPage("Your additions", `<p class="refused">${escapeHtml(message)}</p>${typed}\n${link}`, registers, "", "", masthead);
}

/** The answer to opening a suggested case (issue #71) or a decision on a suggestion (issue #70) that was refused: why, and the way back to the card it was on. */
export function renderSuggestionAnswer(message: string, back: string | undefined, registers: RegisterLine[], masthead: Masthead): string {
  return renderPage("Suggestions from agents", `<p class="refused">${escapeHtml(message)}</p>\n${backToCard(back)}`, registers, "", "", masthead);
}

/** The link from an answer back to the card it came from (`back`, as cardHref gives it), or to the Reader when there is none. */
function backToCard(back: string | undefined): string {
  return back === undefined ? backToReader : `<p><a class="button" href="${escapeHtml(back)}">Back to the card</a></p>`;
}

/** What the masthead's jump and search boxes know: the body of law being read, every body whose text is served, and what a search covered. */
export interface Masthead {
  reading: string | undefined;
  bodies: { shortName: string; title: string; served: boolean }[];
  /** The short name of the body a search covered, or "all". */
  searchedIn?: string;
  /** Whether the page is one of the review pages, which the masthead's Review link then marks. */
  review?: boolean;
}

/**
 * Every page of the Reader: the masthead with its jump and search boxes and
 * each body of law's amendment register, then the given content, then
 * anything that sits outside it, such as peeks.
 */
export function renderPage(place: string, content: string, registers: RegisterLine[], searched = "", outside = "", masthead?: Masthead): string {
  // A typed number is looked for in the body of law being read. A search covers it or every body, as the
  // lawyer chooses; with only one body held there is nothing to choose. Either box always sends the body
  // being read, even one whose text is set aside, so its answer says why rather than coming from another.
  const reading = masthead?.reading === undefined ? "" : `<input type="hidden" name="in" value="${escapeHtml(masthead.reading)}">`;
  const readingBody = masthead?.bodies.find((body) => body.shortName === masthead.reading);
  const covered = masthead?.searchedIn ?? masthead?.reading;
  const from = masthead?.reading === undefined ? "" : `<input type="hidden" name="from" value="${escapeHtml(masthead.reading)}">`;
  const scope =
    masthead && masthead.bodies.length > 1
      ? `${from} <select name="in" aria-label="Search in">${readingBody ? `<option value="${escapeHtml(readingBody.shortName)}"${covered === readingBody.shortName ? " selected" : ""}>In ${escapeHtml(readingBody.title)}</option>` : ""}<option value="all"${covered === "all" || !readingBody ? " selected" : ""}>In every body of law</option></select>`
      : reading;
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(place)} · Sic</title>
<link rel="stylesheet" href="/reader.css">
<script src="/theme.js"></script>
<script type="module" src="/reader.js"></script>
</head>
<body>
<header class="masthead">
<a class="tool" href="/">Sic</a> <span class="place">${escapeHtml(place)}</span>
${masthead ? renderPicker(masthead) : ""}
<form class="jump" action="/jump" method="get" role="search"><label>Go to <input name="to" size="8" placeholder="52.2" autocomplete="off"></label>${reading}<button type="submit">Go</button></form>
<form class="search" action="/search" method="get" role="search"><label>Search <input type="search" name="q" value="${escapeHtml(searched)}" placeholder="apelación" autocomplete="off"></label>${scope}<button type="submit">Search</button></form>
<a class="review-link button" href="/review"${masthead?.review ? ` aria-current="page"` : ""}>Review</a>
<button type="button" class="theme-toggle" hidden>Dark mode</button>
${renderRegisters(registers)}
</header>
<main>
${content}
</main>
${outside}
</body>
</html>
`;
}

/** A page with the number of items that wait for the lawyer on its Review button (issue #191). */
export function withWaitingCount(html: string, count: number): string {
  if (count === 0) return html;
  return html.replace(/(<a class="review-link button"[^>]*>)Review<\/a>/, `$1Review <span class="waiting-count">${count}</span></a>`);
}

/**
 * The masthead's dropdown of every body of law held, by its full title, the
 * one being read marked: a served body opens its page, one that is not served
 * its definition's review page. A menu of links, so it needs no script.
 */
function renderPicker({ reading, bodies }: Masthead): string {
  const items = bodies.map(({ shortName, title, served }) => {
    const href = served ? readerHref(shortName, undefined) : definitionReviewPathOf(shortName);
    const status = served ? "" : ` <span class="status">Not yet turned on: finish its review</span>`;
    return `<li><a href="${escapeHtml(href)}"${shortName === reading ? ` aria-current="page"` : ""}>${escapeHtml(title)}</a>${status}</li>`;
  });
  const current = bodies.find((body) => body.shortName === reading)?.title ?? "Choose a body of law";
  return `<details class="picker"><summary>${escapeHtml(current)}</summary><ul>\n${items.join("\n")}\n</ul></details>`;
}

/**
 * The line in the masthead with each register's number, signing date and
 * latest law. The Reader's script reads its data attributes to compare each
 * register with the newest one this browser has shown.
 */
function renderRegisters(registers: RegisterLine[]): string {
  if (registers.length === 0) return "";
  const items = registers.map(
    ({ shortName, title, number, signedOn, latestLaw }) =>
      `<span class="register" data-body-of-law="${escapeHtml(shortName)}" data-number="${number}" data-signed-on="${escapeHtml(signedOn)}" data-latest-law="${escapeHtml(latestLaw ?? "")}" data-title="${escapeHtml(title)}">${escapeHtml(title)}: amendment register no. ${number}, signed on <time datetime="${escapeHtml(signedOn)}">${escapeHtml(signedOn)}</time>; ${latestLaw === undefined ? "no law entered" : `latest law ${escapeHtml(latestLaw)}`}</span>`,
  );
  return `<p class="registers">${items.join("\n")}</p>`;
}

/** A body of law whose base text could not be read, split or checked: its name, and why none of its text is served. */
function renderNotServed(report: BaseTextReport): string {
  return `<section class="body-of-law not-served" data-body-of-law="${escapeHtml(report.shortName)}">
<h1>${escapeHtml(report.title)}</h1>
<p class="problem">No text of this body of law is served. ${escapeHtml(report.problem ?? "Its base text was not checked.")}</p>${finishSettingUp(report)}
</section>`;
}

/** A link to the review page that a body's problem sends the lawyer to, so its address is not left as text to retype. */
function finishSettingUp(report: BaseTextReport): string {
  const page = reviewPageFor(report.shortName);
  return report.problem?.includes(page) ? `\n<a class="button" href="${escapeHtml(page)}">Finish setting up</a>` : "";
}

function renderBodyOfLaw(
  body: BuiltBodyOfLaw,
  check: MechanicalCheck,
  register: RegisterContents,
  registerLine: RegisterLine | undefined,
  applied: readonly AppliedOperation[],
  links: Links,
  hasPages: boolean,
  watch: BodyOfLawWatch | undefined,
  problems: { additions: FileProblems | undefined; suggestions: FileProblems | undefined },
  watchRunning: boolean,
  readingLeftOut: number,
): string {
  const parts: string[] = [`<section class="body-of-law" data-body-of-law="${escapeHtml(body.shortName)}">`];
  parts.push(`<h1>${escapeHtml(body.title)}</h1>`);
  // One line of what the text rests on; the rest behind "More". What asks for the lawyer's attention stays in view.
  const watched = renderWatch(watch, watchRunning);
  parts.push(renderSummaryLine(body, registerLine));
  parts.push(`<details class="more"><summary>More</summary>`);
  parts.push(renderOpening(body, registerLine));
  parts.push(
    `<p class="check passed">Mechanical check passed on <time datetime="${escapeHtml(check.on)}">${escapeHtml(check.on)}</time>: every word of the base text is in the Library once, in order, as a second reading of it finds them.</p>`,
  );
  parts.push(watched.detail);
  parts.push(`</details>`);
  if (watched.attention !== "") parts.push(watched.attention);
  const referredToAsWhole = links.renderReferredToAsWhole(body.shortName);
  if (referredToAsWhole !== "") parts.push(referredToAsWhole);
  if (readingLeftOut > 0) {
    const items = readingLeftOut === 1 ? "1 concept or implied meaning of the agent's reading does not match" : `${readingLeftOut} concepts and implied meanings of the agent's reading do not match`;
    parts.push(`<p class="reading-left-out" role="status">${items} the text, and ${readingLeftOut === 1 ? "is" : "are"} not shown. The check report says why. Run the reading recipe again (docs/agents/read-a-body-of-law.md).</p>`);
  }
  parts.push(renderFileProblems(problems.additions, "Your additions file", "additions"));
  parts.push(renderFileProblems(problems.suggestions, "The agents' suggestions file", "suggestions"));
  // Front matter and compiler's notes are shown apart from the provisions and have no address.
  // They mostly repeat the title, so they wait behind one line and the first provision is reached sooner.
  const front = [
    ...(body.frontMatter.length > 0 ? [renderAside("front-matter", body.frontMatter)] : []),
    ...(body.compilersNotes.length > 0 ? [renderAside("compilers-notes", body.compilersNotes, "Compiler's note")] : []),
  ];
  if (front.length > 0) parts.push(`<details class="front"><summary>Front matter and compiler's notes</summary>\n${front.join("\n")}\n</details>`);
  // A rule group's heading is shown just before its first member.
  const groupStartingAt = new Map(body.ruleGroups.map((group) => [group.members[0], group]));

  // Provisions added by laws that the base text does not include, with no approved operation, by the provision each follows.
  const addedAfter = new Map(
    [...addedNotApprovedOf(body, register)].map(([after, added]) => [
      after,
      added.map((a) => ({ identity: a.identity, card: renderAddedNotApproved(body, a.address, a.identity, a.law, a.link) })),
    ]),
  );

  // The renumberings in the served text: in its base text, or approved and applied.
  const renumberings = renumberingsInEffect(register, body.baseText.language, applied);

  // A structure heading is shown where a provision's place differs from the one before.
  let previous: StructureUnit[] = [];
  const enter = (path: StructureUnit[]) => {
    for (const { unit, depth } of unitsEntered(previous, path)) parts.push(renderStructureHeading(body, unit, depth));
    previous = path;
  };
  for (const provision of body.provisions) {
    // A unit the definition declares has no provision is shown where the text prints it.
    for (const path of pathsBefore(body, provision)) enter(path);
    // An added provision follows the provision or rule group the register names; one added after it follows it in turn.
    const follow = (identity: string) => {
      for (const added of addedAfter.get(identity) ?? []) {
        parts.push(added.card);
        follow(added.identity);
      }
    };
    const group = groupStartingAt.get(provision.address.number);
    if (group) {
      parts.push(renderRuleGroup(body, group, links, renumberings.filter((r) => r.identity === formatIdentity(group.identity)), register));
      follow(formatIdentity(group.identity));
    }
    const moved = renumberings.filter((r) => r.identity === formatIdentity(provision.identity));
    const comparison = links.comparisonOf(provision);
    parts.push(renderCard(body, provision, textStatusOf(body, provision, watch, register, applied, comparison), links, hasPages, moved, register));
    follow(formatIdentity(provision.identity));
  }
  for (const path of pathsBefore(body)) enter(path);
  parts.push(`</section>`);
  return parts.join("\n");
}

/**
 * What the text status says of a whole body of law, at the top of its page
 * (issue #58): its compilation, publisher, the publisher's statement of how
 * current it is, whether the publisher calls it official, and its amendment
 * register. Each card's status says the same of its own provision, and more.
 */
function renderOpening(body: BuiltBodyOfLaw, register: RegisterLine | undefined): string {
  const { compilation, publisher, upToDate, official } = body.baseText;
  const line = (term: string, description: string) => `<dt>${escapeHtml(term)}</dt><dd>${description}</dd>`;
  const registerLine = register
    ? line(
        "Amendment register",
        `no. ${register.number}, signed on <time datetime="${escapeHtml(register.signedOn)}">${escapeHtml(register.signedOn)}</time>; ${register.latestLaw === undefined ? "no law entered" : `latest law ${escapeHtml(register.latestLaw)}`}`,
      )
    : "";
  return `<dl class="body-status">
${line("Source", escapeHtml(compilation))}
${line("Publisher", escapeHtml(publisher))}
${line("Publisher's statement of how current it is", `“${escapeHtml(upToDate)}”`)}
${line("Official", escapeHtml(describeOfficial(official)))}
${registerLine}
</dl>`;
}

/** The opening's one line: that the text is served, its amendment register, and whether its publisher calls it official. */
function renderSummaryLine(body: BuiltBodyOfLaw, register: RegisterLine | undefined): string {
  const { says } = body.baseText.official;
  const facts = [
    ...(register
      ? [
          `Amendment register no. ${register.number}, signed <time datetime="${escapeHtml(register.signedOn)}">${escapeHtml(register.signedOn)}</time>`,
          register.latestLaw === undefined ? "no law entered" : `latest law ${escapeHtml(register.latestLaw)}`,
        ]
      : []),
    says === "official" ? "official, its publisher says" : says === "not official" ? "not official, its publisher says" : "its publisher does not say whether it is official",
  ];
  return `<p class="summary-line"><span class="chip served">Served</span> <span>${facts.join(" · ")}</span></p>`;
}

function renderStructureHeading(body: BuiltBodyOfLaw, unit: StructureUnit, depth: number): string {
  // Only the outermost units are on the rail, and only they are numbered uniquely within a body of law.
  const id = depth === 0 ? ` id="${escapeHtml(structureAnchorOf(body, unit))}"` : "";
  return `<h2 class="structure depth-${depth}"${id}>${structureHeadingWords(unit)}</h2>`;
}

function renderAside(className: string, paragraphs: string[], label?: string): string {
  const heading = label === undefined ? "" : `<p class="label">${escapeHtml(label)}</p>\n`;
  return `<aside class="${className}">\n${heading}${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n")}\n</aside>`;
}

/**
 * The compiler's notes kept with a provision or rule group, each apart from
 * its text and marked as the words of the publisher the definition names,
 * never the law's (issue #57). Empty when it has none.
 */
function renderCompilersNotes(body: BuiltBodyOfLaw, numbered: NumberedText): string {
  const label = `Compiler's note, by ${body.baseText.publisher}. It is not part of the provision's text.`;
  return (numbered.compilersNotes ?? []).map((note) => renderAside("compilers-note", [note], label)).join("\n");
}

/** A rule group's heading card: what refers to it, its own words, and its members, each a link to its card (issue #19). */
function renderRuleGroup(body: BuiltBodyOfLaw, group: RuleGroup, links: Links, moved: Renumbering[], register: RegisterContents): string {
  const text = group.text.length > 0 ? `\n<div class="text">\n${renderParagraphs(group, links)}\n</div>` : "";
  const notes = renderCompilersNotes(body, group);
  const members = group.members.map((number) => {
    const member = body.provisions.find((p) => p.address.number === number);
    const title = member ? ` <span class="title">${escapeHtml(member.title)}</span>` : "";
    // A title shown here is the member's words, so its superseded notice goes with it, as on its card.
    const notice = member ? links.noticeOf(member) : "";
    return `<li><a href="#${escapeHtml(idOf({ bodyOfLaw: body.shortName, number }))}">${escapeHtml(body.provisionWord)} ${escapeHtml(number)}</a>${title}${notice}</li>`;
  });
  const renumbered = moved.length > 0 ? `\n${renderRenumbered(body, moved, register)}` : "";
  const flags = links.renderLeftBehind(group);
  return `<div class="rule-group" id="${escapeHtml(idOf(group.address))}" data-rule-group="${escapeHtml(formatAddress(group.address))}">
${renderHeading(body, group)}${renumbered}
${links.renderReferredToBy(group)}${links.renderMentions(group)}
<div class="additions">
${links.renderAlsoRead(group)}
${links.renderNote(group)}
${links.renderPinnedCases(group)}
</div>
${links.renderSuggestions(group)}
${links.renderAgentsReading(group)}
${links.noticeOf(group)}${flags === "" ? "" : `\n${flags}`}${links.renderQuoteNotFound(group)}${text}${notes === "" ? "" : `\n${notes}`}
<p class="label">Members</p>
<ul class="members">
${members.join("\n")}
</ul>
${links.renderSidePanel(group)}
</div>`;
}

/** The second cite a provision's heading prints, labelled with its name, on a line of its own; nothing when it has none (issue #59). */
function renderSecondCite(body: BuiltBodyOfLaw, numbered: NumberedText): string {
  if (!numbered.secondCite || body.secondCiteName === undefined) return "";
  return `\n<p class="second-cite"><span class="label">${escapeHtml(body.secondCiteName)}</span> ${escapeHtml(numbered.secondCite.printed)}</p>`;
}

/** A heading: the provision word and number, then the title with its defined terms coloured. */
function renderHeading(body: BuiltBodyOfLaw, numbered: NumberedText): string {
  let title = "";
  let at = 0;
  for (const place of termPlacesInTitle(body, numbered)) {
    title += escapeHtml(numbered.title.slice(at, place.start)) + renderTerm(place.term, numbered.title.slice(place.start, place.end));
    at = place.end;
  }
  title += escapeHtml(numbered.title.slice(at));
  return `<h3><span class="number">${escapeHtml(body.provisionWord)} ${escapeHtml(numbered.address.number)}</span> <span class="title">${title}</span></h3>`;
}

/**
 * Each paragraph indented as the original indents it, so the lawyer sees which
 * paragraph belongs to which inciso. With `links`, its cross-references are
 * marked in its words; an inciso's first paragraph carries the inciso's id.
 */
function renderParagraphs(numbered: NumberedText, links?: Links): string {
  const ids = new Set<string>();
  return numbered.text
    .map((p, index) => {
      let attributes = "";
      if (p.inciso !== undefined) {
        attributes += ` data-inciso="${escapeHtml(p.inciso)}"`;
        const id = idOf({ ...numbered.address, inciso: p.inciso });
        if (links && !ids.has(id)) attributes += ` id="${escapeHtml(id)}"`;
        ids.add(id);
      }
      const words = links ? links.markQuoted(numbered, index, links.renderWords(numbered, index, p)) : escapeHtml(p.words);
      return `<p class="depth-${Math.min(p.depth, MAX_DEPTH)}"${attributes}>${hangLabel(p.inciso, words)}</p>`;
    })
    .join("\n");
}

/**
 * An inciso's own label, such as "(a)", set apart in a span so the stylesheet can hang it in a column to the
 * left of the words. The words are unchanged: the span holds exactly the label they start with, or there is none.
 */
function hangLabel(inciso: string | undefined, words: string): string {
  const label = inciso === undefined ? undefined : /\([^()]+\)$/.exec(inciso)?.[0];
  if (label === undefined) return words;
  const escaped = escapeHtml(label);
  return words.startsWith(`${escaped} `) ? `<span class="inciso">${escaped}</span>${words.slice(escaped.length)}` : words;
}

// The stylesheet indents up to this many steps; anything deeper shows at the deepest.
const MAX_DEPTH = 4;

/**
 * The notice above a provision's words for each law the register knows that
 * changed it and whose change is not approved: the words (or the number)
 * shown are the base text's, and are not current.
 */
function renderSuperseded(body: BuiltBodyOfLaw, { laterLaws, handApplied }: TextStatus): string {
  return laterLaws
    .filter((law) => law.state === "not approved")
    .map((law) => {
      const shown = law.touch.operation === "renumber" ? "The number shown is that" : "The words below are those";
      // Only a notice that the words are superseded greys them; a renumbering leaves the words current.
      const what = law.touch.operation === "renumber" ? "number" : "wording";
      // Words applied by hand are that law's, not the compilation's.
      const of = handApplied !== undefined && law.touch.operation !== "renumber"
        ? `of ${escapeHtml(handApplied.law)}, applied by hand`
        : `of the ${escapeHtml(body.baseText.compilation)} (“${escapeHtml(body.baseText.upToDate)}”)`;
      return `<p class="superseded" data-superseded="${what}">Superseded. ${renderLawLink(law.law, law.link)} ${escapeHtml(supersededBy(law))}. ${shown} ${of}, and ${law.touch.operation === "renumber" ? "is" : "are"} not current.</p>`;
    })
    .join("\n");
}

/** A provision a law adds, where that law's operation is not approved: its place, and no wording. */
function renderAddedNotApproved(body: BuiltBodyOfLaw, address: string, identity: string, law: string, link: string): string {
  const number = address.startsWith(`${body.shortName} `) ? address.slice(body.shortName.length + 1) : address;
  return `<article class="added-not-approved" data-added-address="${escapeHtml(address)}" data-identity="${escapeHtml(identity)}">
<h3><span class="number">${escapeHtml(body.provisionWord)} ${escapeHtml(number)}</span></h3>
<p class="no-wording">${renderLawLink(law, link)} adds this provision. It has no wording here until its wording is approved.</p>
</article>`;
}

function renderLawLink(law: string, link: string): string {
  return `<a class="law" href="${escapeHtml(link)}" rel="noreferrer">${escapeHtml(law)}</a>`;
}

/** The line under a renumbered provision's heading for each law that renumbered it: "Formerly <word> 57.5: Ley 132-2025 renumbered it as <word> 57.6." */
function renderRenumbered(body: BuiltBodyOfLaw, moved: Renumbering[], register: RegisterContents): string {
  return moved
    .map((r) => {
      const link = register.laws[r.lawIndex]?.link ?? "";
      return `<p class="renumbered">Formerly ${escapeHtml(body.provisionWord)} ${escapeHtml(numberIn(body, r.from))}: ${renderLawLink(r.law, link)} renumbered it as ${escapeHtml(body.provisionWord)} ${escapeHtml(numberIn(body, r.to))}.</p>`;
    })
    .join("\n");
}

/** An address as a page prints it, by the body of law's title, never its short name (issue #176): "<word> 52.2, <title>". */
export function shownAddress(body: { shortName: string; provisionWord: string; title: string }, address: string): string {
  return `${body.provisionWord} ${numberIn(body, address)}, ${body.title}`;
}

/**
 * An address as copied text cites it: "<word> 52.2 de las <title>", with the article the title's first word takes.
 * shortcut: the article is guessed from the title's first word, so a title that starts with its own article reads "de El …"; upgrade to a stated article if a title needs one.
 */
export function citationOf(body: { provisionWord: string; title: string }, address: Address): string {
  const word = (body.title.split(" ")[0] ?? "").toLowerCase();
  const plural = word.endsWith("s");
  const feminine = word === "ley" || word === "leyes" || /(a|as|ión|iones|dad|dades)$/.test(word);
  const of = plural ? (feminine ? "de las" : "de los") : feminine ? "de la" : "del";
  return `${body.provisionWord} ${address.number}${address.inciso ?? ""} ${of} ${body.title}`;
}

/** The number in an address of this body of law: "3" in "riego 3". */
function numberIn(body: { shortName: string }, address: string): string {
  return address.startsWith(`${body.shortName} `) ? address.slice(body.shortName.length + 1) : address;
}

function renderCard(
  body: BuiltBodyOfLaw,
  provision: Provision,
  status: TextStatus,
  links: Links,
  hasPages: boolean,
  moved: Renumbering[],
  register: RegisterContents,
): string {
  const paragraphs = renderParagraphs(provision, links);
  const renumbered = moved.length > 0 ? `${renderRenumbered(body, moved, register)}\n` : "";
  const mark = markOf(status);
  const statusMark = renderStatus(body, status, formatAddress(provision.address), formatIdentity(provision.identity));
  const band = mark === "clear" ? "" : `<div class="status-band">\n${statusMark}\n</div>\n`;
  return `<article class="provision" id="${escapeHtml(idOf(provision.address))}" data-mark="${mark}" data-address="${escapeHtml(formatAddress(provision.address))}" data-identity="${escapeHtml(formatIdentity(provision.identity))}">
<header class="card-head">
${renderHeading(body, provision)}${renderSecondCite(body, provision)}
<div class="card-tools">
${mark === "clear" ? `${statusMark}\n` : ""}<a class="copy-link" href="${escapeHtml(provisionLink(provision.identity, provision.address))}" title="Copy a link that opens this provision, even after a renumbering">${ICON.link}<span class="tool-label">Copy link</span></a>
<button type="button" class="copy-text" title="Copy the words, with the address and the text status">${ICON.copy}<span class="tool-label">Copy text</span></button>
${renderCourtListenerLink(body, provision)}
</div>
</header>
${band}${renumbered}<template class="copy-text-content">${escapeHtml(copyText(body, provision, status))}</template>
${links.renderReferredToBy(provision)}${links.renderMentions(provision)}
<div class="additions">
${links.renderAlsoRead(provision)}
${links.renderNote(provision)}
${links.renderPinnedCases(provision)}
</div>
${links.renderSuggestions(provision)}
${links.renderAgentsReading(provision)}
${links.noticeOf(provision)}
${links.renderLeftBehind(provision)}${links.renderQuoteNotFound(provision)}
<div class="text">
${paragraphs}
</div>
${renderCompilersNotes(body, provision)}
${hasPages && provision.pages.length > 0 ? renderOfficialPage(body, provision, status.handApplied?.law) : ""}
${links.renderSidePanel(provision)}
</article>`;
}

/**
 * A plain link that opens CourtListener's own opinion search in the browser,
 * with search words for the provision: its heading word and number as a
 * phrase, then the body of law's title (issue #23). The tool itself sends
 * nothing: the lawyer's browser follows the link, in a new tab, and does not
 * tell CourtListener the Reader's address. The lawyer can change the words on
 * CourtListener's page.
 */
function renderCourtListenerLink(body: BuiltBodyOfLaw, provision: Provision): string {
  const search = new URL("https://www.courtlistener.com/");
  search.searchParams.set("q", `"${body.provisionWord} ${provision.address.number}" ${body.title}`);
  search.searchParams.set("type", "o");
  return `<a class="courtlistener" href="${escapeHtml(search.href)}" target="_blank" rel="noopener noreferrer" title="Opens CourtListener's own search for opinions, in your browser. The tool sends nothing.">${ICON.search}<span class="tool-label">Search CourtListener</span></a>`;
}

/** The card tools' line icons (Lucide, 16px, 1.5 stroke), drawn in the text's colour. */
const ICON = {
  link: icon('<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>'),
  copy: icon('<rect width="14" height="14" x="8" y="8" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>'),
  search: icon('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>'),
};

function icon(paths: string): string {
  return `<svg class="icon" aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;
}

/**
 * The official pages a provision came from, shown beside its card when the
 * lawyer opens them. The Reader's script loads each image only then; the tool
 * renders it from the verified PDF at that moment.
 */
function renderOfficialPage(body: BuiltBodyOfLaw, provision: Provision, replacedBy: string | undefined): string {
  const images = provision.pages
    .map((page) => `<img data-src="/page/${encodeURIComponent(body.shortName)}/${page}.png" alt="Page ${page} of the base PDF">`)
    .join("\n");
  return `<details class="official-page" name="official-page">
<summary>${replacedBy === undefined ? "Official page" : `The base text's page, with the words ${escapeHtml(replacedBy)} replaced`} (${escapeHtml(formatPages(provision.pages))})</summary>
${images}
</details>`;
}

/** What copy text copies: the heading, the words as paragraphs indented as the card shows them, the address, and the text status. */
function copyText(body: BuiltBodyOfLaw, provision: Provision, status: TextStatus): string {
  return [
    `${body.provisionWord} ${provision.address.number} ${provision.title}`,
    "",
    provision.text.map((p) => "    ".repeat(p.depth) + p.words).join("\n\n"),
    "",
    citationOf(body, provision.address),
    describeStatus(status),
  ].join("\n");
}

/**
 * Anything in one of the body of law's plain files that could not be used:
 * the additions file, "Your additions file", or the suggestions file, "The
 * agents' suggestions file", whose entries are its `entries`.
 */
function renderFileProblems(problems: FileProblems | undefined, file: string, entries: string): string {
  if (!problems) return "";
  const lines = problems.unreadable === undefined
    ? []
    : [`<p class="problem">${file} for this body of law could not be read: ${escapeHtml(problems.unreadable)} None of its ${entries} are shown, and it will not be changed until it can be read.</p>`];
  for (const problem of problems.problems) lines.push(`<p class="problem">${escapeHtml(problem)}</p>`);
  return lines.join("\n");
}

/**
 * The body of law's "amendments checked through" date; whether the amendment
 * watch is checking now, or its last check failed; the "check now" button;
 * the notices of new measures whose title names the body of law; and anything
 * in the watch's file that could not be used (issue #27).
 */
function renderWatch(watch: BodyOfLawWatch | undefined, running: boolean): { detail: string; attention: string } {
  const checked = watch?.amendmentsCheckedThrough;
  // What asks for the lawyer's attention is kept apart, so it is never folded behind the opening's "More".
  const attention: string[] = [];
  const lines = [
    checked === undefined
      ? `<p class="watch">No check of the legislature's record for amendments is recorded.</p>`
      : `<p class="watch">Amendments checked through <time datetime="${escapeHtml(checked)}">${escapeHtml(checked)}</time>.</p>`,
  ];
  const last = watch?.lastCheck;
  if (running) {
    lines.push(`<p class="watch-running">The amendment watch is checking the legislature's record now. Reload the page in a moment to see what it found.</p>`);
  } else if (last?.failed !== undefined) {
    attention.push(
      `<p class="problem watch-failed">The last check of the legislature's record, at ${renderMoment(last.at)}, failed: ${escapeHtml(last.failed)} The “checked through” date was left where it was.</p>`,
    );
  } else if (last !== undefined) {
    lines.push(`<p class="watch-last">Last checked at ${renderMoment(last.at)}.</p>`);
  }
  lines.push(`<form class="check-now" method="post" action="/watch/check"><button type="submit">Check now</button></form>`);
  if (watch?.unreadable !== undefined) {
    attention.push(`<p class="problem">The amendment watch's file for this body of law could not be read: ${escapeHtml(watch.unreadable)} No bill awaiting signature is shown.</p>`);
  }
  for (const problem of watch?.problems ?? []) attention.push(`<p class="problem">${escapeHtml(problem)}</p>`);
  if ((watch?.notices.length ?? 0) > 0) attention.push(renderNotices(watch?.notices ?? []));
  return { detail: lines.join("\n"), attention: attention.join("\n") };
}

/** A moment the watch recorded, as this computer's date and time, with the moment itself for machines. */
function renderMoment(at: string): string {
  const moment = new Date(at);
  const two = (n: number) => String(n).padStart(2, "0");
  const shown = `${moment.getFullYear()}-${two(moment.getMonth() + 1)}-${two(moment.getDate())} ${two(moment.getHours())}:${two(moment.getMinutes())}`;
  return `<time datetime="${escapeHtml(at)}">${escapeHtml(shown)}</time>`;
}

/**
 * The notices of measures whose title names the body of law: each one's
 * number, linked to its page on the legislature's site, the day it was filed,
 * where it stands and its title. Never its wording. A measure the lawyer
 * finds touches a provision is entered in the watch's file with the
 * provisions it touches, and flags them from then on.
 */
function renderNotices(notices: MeasureNotice[]): string {
  const items = notices.map((notice) => {
    const filed = notice.filedOn === undefined ? "" : `, filed on <time datetime="${escapeHtml(notice.filedOn)}">${escapeHtml(notice.filedOn)}</time>`;
    return `<li data-bill="${escapeHtml(notice.bill)}"><a class="measure" href="${escapeHtml(notice.page)}" rel="noreferrer">${escapeHtml(notice.bill)}</a>${filed}; ${escapeHtml(describeStage(notice))}. <q class="measure-title">${escapeHtml(notice.title)}</q></li>`;
  });
  return `<details class="watch-notices">
<summary>New measures whose title names this body of law (${notices.length})</summary>
<p>The amendment watch found these on the legislature's site. It does not know which provisions they touch.</p>
<ul>
${items.join("\n")}
</ul>
</details>`;
}

const MARK_LABEL: Record<StatusMark, string> = {
  superseded: "Superseded",
  "new-law": "New law not yet in the register",
  attention: "Bill awaiting signature",
  "hand-applied": "Applied by hand",
  clear: "No unapproved law known",
};

/**
 * The status mark, which opens to show what is vouched for about the text,
 * and the lawyer's own record of comparing the words with their page, with
 * the button that records a comparison made today.
 */
function renderStatus(body: BuiltBodyOfLaw, status: TextStatus, address: string, identity: string): string {
  const mark = markOf(status);
  const { source } = status;
  // Each row is a term and its value as HTML.
  const text = (term: string, value: string): [string, string] => [term, escapeHtml(value)];
  const { handApplied } = status;
  // Hand-applied words come from the law, read against its scan; the compilation is what they replace.
  const sourceRows: [string, string][] =
    handApplied === undefined
      ? [
          text("Source", source.compilation),
          text("Publisher", source.publisher),
          text("Publisher's statement of how current it is", `“${source.upToDate}”`),
          text("Official", describeOfficial(source.official)),
          text("Page", formatPages(source.pages)),
        ]
      : [
          text("Source", `${handApplied.law}, applied by hand`),
          ["Law's PDF on SUTRA", renderLawLink(`${handApplied.law} (PDF)`, handApplied.pdf)],
          text("Transcription", handApplied.transcribedBy),
          text("Approved against the scan on", handApplied.approvedOn),
          status.addedBy !== undefined
            ? text("Added by", `${status.addedBy}; the ${source.compilation} does not hold it`)
            : text("Replaces the words of", `${source.compilation}, ${formatPages(source.pages)}`),
        ];
  const rows: [string, string][] = [
    ...sourceRows,
    text("Amendments checked through", status.amendmentsCheckedThrough ?? "No check is recorded."),
    ...(status.laterLaws.length === 0
      ? [text("Later laws", `No law in amendment register no. ${status.register.number} touches this provision.`)]
      : status.laterLaws.map((law): [string, string] => ["Later laws", `${renderLawLink(law.law, law.link)}: ${escapeHtml(describeLaterLaw(law))}`])),
    ...status.pendingBills.map((flag) =>
      text(billHeading(flag), describeBill(flag) + (flag.addressAtTheTime === address ? "" : ` (it named this provision ${shownAddress(body, flag.addressAtTheTime)})`)),
    ),
  ];
  const list = rows.map(([term, value]) => `<dt>${escapeHtml(term)}</dt><dd>${value}</dd>`).join("\n");
  // The lawyer's own record stands above what is vouched for, set apart as the lawyer's.
  // A comparison of words since replaced never passes for one of these words.
  const record = status.comparedWithPage;
  const date = record && `<time datetime="${escapeHtml(record.on)}">${escapeHtml(record.on)}</time>`;
  const compared = record === undefined
    ? "No comparison is recorded."
    : record.ofTheseWords
      ? date
      : `<span class="earlier-words">not these words. You compared earlier words on ${date}; the words have changed since.</span>`;
  return `<details class="status" data-status="${mark}">
<summary class="status-mark" title="${escapeHtml(MARK_LABEL[mark])}"><span class="tool-label">${escapeHtml(MARK_LABEL[mark])}</span></summary>
<div class="status-panel">
<div class="compared lawyers-own" data-whose="lawyer">Compared with its page by you: ${compared}
<form class="record-comparison" method="post" action="/additions/compared"><input type="hidden" name="identity" value="${escapeHtml(identity)}"><input type="hidden" name="wordingFingerprint" value="${escapeHtml(status.wordingFingerprint)}"><button type="submit" title="Records today's date as the day you compared these words with their PDF page">I compared it with its page today</button></form>
</div>
<dl class="status-detail">
${list}
</dl>
</div>
</details>`;
}

/**
 * One suggested case in a tray: marked as an agent's and unchecked, by whom
 * and when, where it was left if a renumbering has moved its provision since,
 * the case and the link to its opinion, and the agent's own words on why it
 * matters and on CourtListener's citation check. Then `opening`: its kept
 * copy of the opinion, or the form that opens it (issue #71). Last, the
 * button that dismisses it (issue #70), naming it as the file does: its
 * provision and its citation.
 */
function renderSuggestedCase(shown: (address: string) => string, suggested: SuggestedCase, addressToday: string, opening: string): string {
  const moved =
    suggested.addressAtTheTime === addressToday
      ? ""
      : `\n<div class="left-on">Left on ${escapeHtml(shown(suggested.addressAtTheTime))}, which is ${escapeHtml(shown(addressToday))} today.</div>`;
  const site = siteOf(suggested.link) === "judiciary" ? "The opinion on the Judiciary's site" : "The opinion on CourtListener";
  return `<li class="suggestion" data-whose="agent">
<div class="mark">An agent's suggestion, unchecked.</div> <div class="left-by">Left by <span class="agent">${escapeHtml(suggested.agent)}</span> at ${renderMoment(suggested.leftAt)}.</div>${moved}
<div class="case"><span class="case-name">${escapeHtml(suggested.name)}</span>, <span class="citation">${escapeHtml(suggested.citation)}</span> (<span class="court">${escapeHtml(suggested.court)}</span>, <time datetime="${escapeHtml(suggested.decided)}">${escapeHtml(suggested.decided)}</time>) <a href="${escapeHtml(suggested.link)}" target="_blank" rel="noopener noreferrer">${site}</a></div>
<div class="why">Why it matters, as the agent says: ${escapeHtml(suggested.whyItMatters)}</div>
<div class="citation-check">CourtListener's citation check, as the agent reports it: ${escapeHtml(suggested.citationCheck)}</div>
${opening}
<form class="dismiss-suggestion" method="post" action="/suggestions/dismiss"><input type="hidden" name="identity" value="${escapeHtml(suggested.identity)}"><input type="hidden" name="citation" value="${escapeHtml(suggested.citation)}"><button type="submit" title="Keeps it in the suggestions file, marked as dismissed with today's date, and stops showing it">Dismiss</button></form>
</li>`;
}

/**
 * The fields of the pin-a-case form, each filled with `values` where one is
 * given: the lawyer's own form (issue #24), empty, and the form that accepts
 * a suggested case (issue #72), filled with the agent's details.
 */
function renderCaseFields(values: Partial<Record<keyof CaseDetails, string>>): string {
  const field = (label: string, name: keyof CaseDetails, attributes: string) => {
    const value = values[name];
    return `<label>${label} <input name="${name}" ${attributes}${value === undefined ? "" : ` value="${escapeHtml(value)}"`} autocomplete="off"></label>`;
  };
  return `${field("Case name", "name", `required maxlength="${CASE_LIMITS.name}"`)}
${field("Citation", "citation", `required maxlength="${CASE_LIMITS.citation}" placeholder="2026 TSPR 41"`)}
${field("Court", "court", `required maxlength="${CASE_LIMITS.court}"`)}
${field("Decided", "decided", 'type="date" required')}
${field("CourtListener link", "courtListener", `type="url" maxlength="${CASE_LIMITS.link}" placeholder="The case's page on CourtListener"`)}
${field("The Judiciary's link", "judiciary", `type="url" maxlength="${CASE_LIMITS.link}" placeholder="https://dts.poderjudicial.pr/ts/…pdf"`)}
${field("What it holds", "holds", `required maxlength="${CASE_LIMITS.holds}"`)}`;
}

/**
 * The form that accepts a suggested case as a pinned case (issue #72): the
 * pin-a-case form, filled with the agent's details for the lawyer to correct,
 * the opinion's link in its own site's field. The note on what the case holds
 * is left empty: it is the lawyer's own, and never the agent's line on why
 * the case matters. It names the suggestion as the file does, by its
 * provision and its citation as the agent gave it, so the lawyer may correct
 * the citation the pinned case keeps, and carries the fingerprint of the kept
 * copy shown, so the case is pinned only with the copy the lawyer saw.
 */
function renderAcceptForm(suggested: SuggestedCase, identity: string): string {
  const site = siteOf(suggested.link) === "judiciary" ? "judiciary" : "courtListener";
  const fields = renderCaseFields({ name: suggested.name, citation: suggested.citation, court: suggested.court, decided: suggested.decided, [site]: suggested.link });
  return `<details class="accept-suggestion-form"><summary class="button">Accept as a pinned case</summary>
<form class="accept-suggestion" method="post" action="/suggestions/accept"><input type="hidden" name="identity" value="${escapeHtml(identity)}"><input type="hidden" name="suggestedCitation" value="${escapeHtml(suggested.citation)}">${suggested.keptCopy ? `<input type="hidden" name="keptCopy" value="${suggested.keptCopy.sha256}">` : ""}
${fields}
<div class="accept-explained">Accepting pins this case to the provision with the copy kept above, and records that it began as this agent's suggestion. Correct anything the agent got wrong. Write what it holds yourself: the agent's line on why it matters is not carried over.</div>
<button type="submit">Accept and pin</button></form>
</details>`;
}

/** The id of an address's card, or of an inciso's first paragraph: "rpc-52.2", "rpc-52.2(e)". */
function idOf(address: Address): string {
  return `${anchorOf(address)}${address.inciso ?? ""}`;
}

/** The cross-references between the Library's provisions, read both ways, and the peeks they need. */
class Links {
  /** Each provision and rule group by its address, with its body of law. */
  private readonly numbered = new Map<string, { body: BuiltBodyOfLaw; numbered: NumberedText }>();
  /** For each address, every provision or rule group that refers to it, with the words of each reference, in the Library's order. */
  private readonly referredToBy: Map<string, Referring[]>;
  /** Each provision and rule group by its identity, with its body of law. */
  private readonly byIdentity = new Map<string, { body: BuiltBodyOfLaw; numbered: NumberedText }>();
  private readonly additions: Additions;
  private readonly suggestions: Suggestions;
  /** The body of law this page shows, the first body held, whose page is "/", and every body held's title, whether or not its text is served. */
  private readonly places: { reading: string | undefined; first: string | undefined; titles: Map<string, string> };
  /** Every body of law whose text is served, in the Library's order. */
  private readonly bodies: BuiltBodyOfLaw[];
  /** The fingerprint of the numbering this page shows, which every form that adds a link carries. */
  private readonly numbering: string;
  /** For each address, every provision or rule group that names it as a whole. */
  private readonly referredToAsWhole: Map<string, Referring[]>;
  /** For each rule group's member, by its address, its rule group. */
  private readonly groupOf = new Map<string, { body: BuiltBodyOfLaw; group: RuleGroup }>();
  /** The addresses whose words some peek shows, in the order first needed. */
  private readonly peeked = new Set<string>();

  /**
   * `noticeOf` gives a provision's superseded notice, shown above its words on
   * its card and in every peek at it. It is asked only once the cards are
   * rendered.
   */
  readonly noticeOf: (numbered: NumberedText) => string;

  /** The quoted words a quote link opened the page for, shown on their provision's card only. */
  private readonly quote: QuoteOnPage | undefined;
  /** The fingerprint of the kept copy to show open, just after its case was pinned. */
  private readonly shown: string | undefined;

  constructor(
    bodies: BuiltBodyOfLaw[],
    noticeOf: (numbered: NumberedText) => string,
    additions: Additions,
    suggestions: Suggestions,
    numbering: string,
    places: { reading: string | undefined; first: string | undefined; titles: Map<string, string> },
    quote?: QuoteOnPage,
    shown?: string,
  ) {
    this.places = places;
    this.bodies = bodies;
    this.noticeOf = noticeOf;
    this.additions = additions;
    this.suggestions = suggestions;
    this.numbering = numbering;
    this.quote = quote;
    this.shown = shown;
    for (const body of bodies) {
      for (const numbered of [...body.ruleGroups, ...body.provisions]) {
        this.numbered.set(formatAddress(numbered.address), { body, numbered });
        this.byIdentity.set(formatIdentity(numbered.identity), { body, numbered });
      }
    }
    this.referredToBy = referredToByOf(bodies);
    this.referredToAsWhole = referredToAsWholeOf(bodies);
    for (const body of bodies) {
      for (const group of body.ruleGroups) {
        for (const number of group.members) this.groupOf.set(formatAddress({ bodyOfLaw: body.shortName, number }), { body, group });
      }
    }
  }

  /**
   * The "Referred to by" section at the top of a card, each entry linking back,
   * with the words that make the reference. A rule group's member also lists
   * the references made to its whole rule, marked as such (issue #19).
   */
  renderReferredToBy(numbered: NumberedText): string {
    const entries = this.referredToBy.get(formatAddress(numbered.address)) ?? [];
    const inGroup = this.groupOf.get(formatAddress(numbered.address));
    const toWholeRule = inGroup ? (this.referredToAsWhole.get(formatAddress(inGroup.group.address)) ?? []).filter((e) => e.from !== numbered) : [];
    if (entries.length === 0 && toWholeRule.length === 0) {
      return `<div class="referred-to-by" data-empty><span class="label">Referred to by:</span> none</div>`;
    }
    // A provision of another body of law is named with its body's title (issue #60).
    const item = ({ from, body, words }: Referring) =>
      `<a href="${escapeHtml(this.hrefTo(from.address))}">${escapeHtml(this.nameOf(body, from.address))}</a>${body.shortName === numbered.address.bodyOfLaw ? "" : ` <span class="in-body">in ${escapeHtml(body.title)}</span>`} ${words.map((w) => `<q>${escapeHtml(w)}</q>`).join(" ")}`;
    // The whole rule is named in its own body of law's words, whichever law refers to it.
    const wholeRule = inGroup ? ` <span class="whole-rule-mark">(to the whole ${escapeHtml(this.nameOf(inGroup.body, inGroup.group.address))})</span>` : "";
    const items = [
      ...entries.map((entry) => `<li>${item(entry)}</li>`),
      ...toWholeRule.map((entry) => `<li class="whole-rule">${item(entry)}${wholeRule}</li>`),
    ];
    return `<div class="referred-to-by">
<span class="label">Referred to by</span>
<ul>
${items.join("\n")}
</ul>
</div>`;
  }

  /**
   * The lawyer's also-read links from a provision, at the top of its card,
   * each with its reason and the forms to edit or remove it, and the one small
   * form that adds another. It is marked as the lawyer's and stands apart from
   * the words, so copied text never carries it. Each link names the provision
   * it leads to by its identity, so it shows that provision's address today.
   */
  renderAlsoRead(provision: NumberedText): string {
    const from = formatIdentity(provision.identity);
    const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
    const reasonBox = (value: string) =>
      `<label>Reason <input name="reason" value="${escapeHtml(value)}" maxlength="${LONGEST_REASON}" required autocomplete="off"></label>`;
    const items = this.additions.alsoReadFrom(from).map((link) => {
      const held = this.byIdentity.get(link.to.identity);
      const target = held
        ? this.linkToCard(held.body, held.numbered.address)
        : `<span class="gone">${escapeHtml(this.shownAddress(link.to.addressAtTheTime))}, which is no longer in the Library</span>`;
      return `<li>${target} <span class="reason">${escapeHtml(link.reason)}</span>
<details class="change-also-read"><summary class="button">Edit</summary>
<form class="edit-also-read" method="post" action="/additions/also-read/edit">${hidden("from", from)}${hidden("to", link.to.identity)}${reasonBox(link.reason)} <button type="submit">Save</button></form>
<form class="remove-also-read" method="post" action="/additions/also-read/remove">${hidden("from", from)}${hidden("to", link.to.identity)}<button type="submit">Remove this link</button></form>
</details></li>`;
    });
    const list = items.length === 0 ? "" : `\n<ul>\n${items.join("\n")}\n</ul>`;
    return `<div class="also-read addition" data-whose="lawyer"${items.length === 0 ? " data-empty" : ""}>
<span class="label">Also read <span class="whose">your links, not the text</span></span>${list}
<details class="add-also-read-form"><summary class="button">Add an also-read link</summary>
<form class="add-also-read" method="post" action="/additions/also-read/add">${hidden("from", from)}${hidden("numbering", this.numbering)}<label>To <input name="to" size="10" placeholder="52.2" required autocomplete="off"></label> ${reasonBox("")} <button type="submit">Add</button></form>
</details>
</div>`;
  }

  /**
   * The lawyer's note on a provision, below its also-read links, with the
   * forms to edit or remove it, or the one small form that adds one. Like the
   * links, it is marked as the lawyer's and stands apart from the words, so
   * copied text never carries it. Its line breaks are kept as written.
   */
  renderNote(provision: NumberedText): string {
    const identity = formatIdentity(provision.identity);
    const hidden = `<input type="hidden" name="identity" value="${escapeHtml(identity)}">`;
    const textBox = (value: string) =>
      `<label>Note <textarea name="text" rows="4" maxlength="${LONGEST_NOTE}" required autocomplete="off">${escapeHtml(value)}</textarea></label>`;
    const note = this.additions.noteOn(identity);
    if (!note) {
      return `<div class="note addition" data-whose="lawyer" data-empty>
<details class="add-note-form"><summary class="button">Add a note</summary>
<form class="add-note" method="post" action="/additions/note/add">${hidden}${textBox("")} <button type="submit">Add</button></form>
</details>
</div>`;
    }
    // The note as this page shows it, so a change sent from it after the note was changed elsewhere is refused.
    const seen = `<input type="hidden" name="seen" value="${noteFingerprintOf(note.text)}">`;
    return `<div class="note addition" data-whose="lawyer">
<span class="label">Note <span class="whose">yours, not the text</span></span>
<p class="note-text">${escapeHtml(note.text)}</p>
<details class="change-note"><summary class="button">Edit</summary>
<form class="edit-note" method="post" action="/additions/note/edit">${hidden}${seen}${textBox(note.text)} <button type="submit">Save</button></form>
<form class="remove-note" method="post" action="/additions/note/remove">${hidden}${seen}<button type="submit">Remove this note</button></form>
</details>
</div>`;
  }

  /**
   * The cases the lawyer pinned to a provision, below its also-read links:
   * each with its name, citation, court and date, its links, the lawyer's note
   * on what it holds, its kept copy of the opinion (or why none is kept), and
   * the notice that nothing is vouched for about it. Then the form that pins
   * another. Marked as the lawyer's, apart from the words.
   */
  renderPinnedCases(provision: NumberedText): string {
    const identity = formatIdentity(provision.identity);
    const items = this.additions.pinnedTo(identity).map((pinned) => this.renderPinnedCase(pinned));
    const list = items.length === 0 ? "" : `\n<ul>\n${items.join("\n")}\n</ul>`;
    return `<div class="pinned-cases addition" data-whose="lawyer"${items.length === 0 ? " data-empty" : ""}>
<span class="label">Pinned cases <span class="whose">your choice, not vouched for</span></span>${list}
<details class="pin-case-form"><summary class="button">Pin a case</summary>
<form class="pin-case" method="post" action="/additions/pinned/add"><input type="hidden" name="identity" value="${escapeHtml(identity)}">
${renderCaseFields({})}
<div class="pin-explained">Pinning fetches the opinion's PDF from the Judiciary's link, or else the CourtListener link, and keeps it here with this case. Only the opinion's address is sent.</div>
<button type="submit">Pin and fetch the opinion</button></form>
</details>
</div>`;
  }

  private renderPinnedCase(pinned: PinnedCase): string {
    const external = (href: string, label: string) => `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    const caseLinks = [
      ...(pinned.courtListener !== undefined ? [external(pinned.courtListener, "CourtListener")] : []),
      ...(pinned.judiciary !== undefined ? [external(pinned.judiciary, "The Judiciary's copy")] : []),
    ];
    let copy: string;
    if (!pinned.keptCopy) {
      const because = pinned.noCopyBecause !== undefined ? ` The opinion's PDF could not be fetched: ${escapeHtml(pinned.noCopyBecause)}` : "";
      copy = `<div class="kept-none">No copy of the opinion is kept; this case has its links only.${because}</div>`;
    } else {
      copy = this.renderKeptCopy(pinned.keptCopy, pinned.name, "The links above still open the opinion on its site.");
    }
    // A case that began as an agent's suggestion says so, with the agent's name and when it was left (issue #72).
    const origin = pinned.suggestedBy
      ? `\n<div class="suggested-by">Began as a suggestion left by <span class="agent">${escapeHtml(pinned.suggestedBy.agent)}</span> at ${renderMoment(pinned.suggestedBy.leftAt)}; you accepted it on ${escapeHtml(pinned.pinnedOn)}.</div>`
      : "";
    return `<li class="pinned-case"><span class="case-name">${escapeHtml(pinned.name)}</span>, <span class="citation">${escapeHtml(pinned.citation)}</span> (<span class="court">${escapeHtml(pinned.court)}</span>, <time datetime="${escapeHtml(pinned.decided)}">${escapeHtml(pinned.decided)}</time>)
<span class="holds">${escapeHtml(pinned.holds)}</span>${origin}
<span class="case-links">${caseLinks.join(" · ")}</span>
${copy}
<div class="not-vouched">${NOT_VOUCHED_FOR}</div></li>`;
  }

  /**
   * A kept copy of an opinion, a pinned case's or a suggested case's: where
   * and when it was fetched and its fingerprint, and the copy itself, shown
   * here, open when it was just fetched. A copy that no longer matches its
   * fingerprint is not shown, and `stillOpen` says where the opinion can
   * still be read.
   */
  private renderKeptCopy({ from, fetchedOn, sha256 }: KeptCopy, name: string, stillOpen: string): string {
    const href = `/opinion/${sha256}.pdf`;
    const state = this.additions.keptCopies.stateOf(sha256);
    const fetched = `Kept copy fetched on ${escapeHtml(fetchedOn)} from <span class="kept-from">${escapeHtml(from)}</span>, with the fingerprint <code class="fingerprint">${sha256}</code>.`;
    if (state === "matches") {
      return `<div class="kept">${fetched} <a href="${href}" target="_blank" rel="noopener">Open the kept copy</a></div>
<details class="kept-copy"${this.shown === sha256 ? " open" : ""}><summary>Show it here</summary><iframe src="${href}" loading="lazy" title="${escapeHtml(`The kept copy of ${name}`)}"></iframe></details>`;
    }
    const what = { changed: "no longer matches the fingerprint recorded when it was fetched", missing: "is missing from the additions folder", unreadable: "could not be read" }[state];
    return `<div class="kept problem">${fetched} The kept copy ${what}, so it is not shown: it may not be the copy you saw. Restore it from git. ${stillOpen}</div>`;
  }

  /**
   * What opening a suggested case shows in its tray (issue #71): its kept
   * copy once one is kept, with the form that accepts it (issue #72) while the
   * copy still matches its fingerprint; why the opinion could not be fetched,
   * and that the suggestion cannot be accepted until it has been seen, with
   * the button to try again; or, before it is opened, the button that opens it.
   */
  private renderOpening(suggested: SuggestedCase, identity: string): string {
    if (suggested.keptCopy) {
      const copy = this.renderKeptCopy(suggested.keptCopy, suggested.name, `The link above still opens the opinion on its site. ${CANNOT_BE_ACCEPTED_UNSEEN}`);
      return this.additions.keptCopies.stateOf(suggested.keptCopy.sha256) === "matches" ? `${copy}\n${renderAcceptForm(suggested, identity)}` : copy;
    }
    const form = (label: string) =>
      `<form class="open-suggestion" method="post" action="/suggestions/open"><input type="hidden" name="identity" value="${escapeHtml(identity)}"><input type="hidden" name="citation" value="${escapeHtml(suggested.citation)}"><button type="submit">${label}</button></form>`;
    if (suggested.noCopyBecause !== undefined) {
      return `<div class="kept-none problem">The opinion's PDF could not be fetched: ${escapeHtml(suggested.noCopyBecause)} ${CANNOT_BE_ACCEPTED_UNSEEN} Try again, dismiss it, or read the opinion elsewhere and pin the case by hand.</div>
${form("Try again")}`;
    }
    return `<div class="open-explained">Opening fetches the opinion's PDF from the link above and keeps it here with this suggestion. Only the opinion's address is sent.</div>
${form("Open the opinion")}`;
  }

  /**
   * A provision's concepts and implied meanings (issue #163): apart from its
   * words, headed as the agent's reading and in the agent's colour, each with
   * the words it rests on as a quote link, which opens them highlighted, and a
   * button that dismisses it. A dismissed item is not shown.
   */
  renderAgentsReading(numbered: NumberedText): string {
    const held = this.byIdentity.get(formatIdentity(numbered.identity));
    if (!held) return "";
    const { body } = held;
    const { concepts, impliedMeanings } = inferredOn(body, numbered, (fingerprint) => this.additions.isDismissed(body.shortName, fingerprint));
    if (concepts.length + impliedMeanings.length === 0) return "";
    const identity = formatIdentity(numbered.identity);
    const quoted = (q: Quoted) => `<a class="reading-quote" href="${escapeHtml(quoteLink(q.identity, numbered.address, body.baseText.language, q.quote))}">“${escapeHtml(q.quote)}”</a>`;
    const dismiss = (fingerprint: string) => dismissForm(identity, fingerprint);
    const items = [
      ...concepts.map(
        (c) =>
          `<li class="concept"><span class="kind">Concept</span> <a class="concept-link" href="${escapeHtml(conceptHref(body.shortName, c))}">${escapeHtml(c.name)}</a> — ${escapeHtml(c.description)} <span class="rests-on">Rests on ${c.provisions
            .filter((q) => formatIdentity(q.identity) === identity)
            .map(quoted)
            .join(", ")}</span>${dismiss(c.fingerprint)}</li>`,
      ),
      ...impliedMeanings.map(
        (m) =>
          `<li class="implied-meaning"><span class="kind">Implied meaning</span> <q class="words">${escapeHtml(m.words)}</q> — ${escapeHtml(m.meaning)} <span class="applies">(${m.appliesIn === "body of law" ? "for the whole body of law" : "in this provision"})</span> <span class="rests-on">Rests on ${quoted(m)}</span>${dismiss(m.fingerprint)}</li>`,
      ),
    ];
    return `<div class="agents-reading" data-whose="agent">
<p class="label">The agent's reading <span class="whose">inferred by an agent, not the text of the law</span></p>
<ul>
${items.join("\n")}
</ul>
</div>`;
  }

  /**
   * The tray of suggestions agents left on a provision or rule group, which
   * wait for the lawyer (issue #69): collapsed, its summary counting them,
   * below the lawyer's additions and apart from them and from the words.
   * Each is marked as an agent's and unchecked, with the agent's name and
   * the time, and the citation check is shown as what the agent reports,
   * never as something the tool checked. Suggested also-read links from it
   * follow its suggested cases (issue #73), but for one the lawyer already
   * has, whoever made it first. A card with none has no tray.
   */
  renderSuggestions(numbered: NumberedText): string {
    const identity = formatIdentity(numbered.identity);
    const { cases, links } = this.waitingOn(numbered);
    const count = cases.length + links.length;
    if (count === 0) return "";
    const addressToday = formatAddress(numbered.address);
    const items = [
      ...cases.map((suggested) => renderSuggestedCase((a) => this.shownAddress(a), suggested, addressToday, this.renderOpening(suggested, identity))),
      ...links.map((link) => this.renderSuggestedAlsoRead(link, addressToday)),
    ];
    const explained = [
      cases.length === 0
        ? ""
        : `<div class="suggestions-explained">The tool did not check these cases. CourtListener's coverage of Puerto Rico has gaps, so “not found” does not show that a case is invented. Open the opinion itself before you rely on one.</div>\n`,
      links.length === 0 ? "" : `<div class="suggestions-explained">A suggested also-read link is the agent's reading of the two provisions: neither yours nor the text of the law.</div>\n`,
    ].join("");
    // Open on the page shown just after a suggestion in it was opened, so its kept copy shows beside the provision.
    const open = cases.some((suggested) => suggested.keptCopy !== undefined && suggested.keptCopy.sha256 === this.shown);
    return `<details class="suggestions" data-whose="agent"${open ? " open" : ""}>
<summary>Suggestions from agents, unchecked (${count})</summary>
${explained}<ul>
${items.join("\n")}
</ul>
</details>`;
  }

  /**
   * One suggested also-read link in a tray (issue #73): marked as an agent's
   * and unchecked, by whom and when, where it was left if a renumbering has
   * moved its provision since, the provision it leads to, by its number today
   * and as named when it was left if that differs, and the agent's reason.
   * Then the also-read form, with the agent's reason filled in for the lawyer
   * to edit, that accepts it, and the button that dismisses it, each naming
   * it as the file does: the two provisions' identities.
   */
  private renderSuggestedAlsoRead(link: SuggestedAlsoReadLink, addressToday: string): string {
    const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
    const moved = link.from.addressAtTheTime === addressToday ? "" : `\n<div class="left-on">Left on ${escapeHtml(this.shownAddress(link.from.addressAtTheTime))}, which is ${escapeHtml(this.shownAddress(addressToday))} today.</div>`;
    const held = this.byIdentity.get(link.to.identity);
    const target = held
      ? `${this.linkToCard(held.body, held.numbered.address)}${formatAddress(held.numbered.address) === link.to.addressAtTheTime ? "" : ` <span class="named-then">(${escapeHtml(this.shownAddress(link.to.addressAtTheTime))} when it was left)</span>`}`
      : `<span class="gone">${escapeHtml(this.shownAddress(link.to.addressAtTheTime))}, which is no longer in the Library</span>`;
    const naming = `${hidden("from", link.from.identity)}${hidden("to", link.to.identity)}`;
    return `<li class="suggestion suggested-link" data-whose="agent">
<div class="mark">An agent's suggestion, unchecked.</div> <div class="left-by">Left by <span class="agent">${escapeHtml(link.agent)}</span> at ${renderMoment(link.leftAt)}.</div>${moved}
<div class="link-to">Also read ${target}</div>
<div class="why">Why, as the agent says: ${escapeHtml(link.reason)}</div>
<details class="accept-suggested-link-form"><summary class="button">Accept</summary>
<div class="accept-explained">Accepting adds this also-read link as yours, with the reason as you leave it here.</div>
<form class="accept-suggested-link" method="post" action="/suggestions/also-read/accept">${naming}${hidden("numbering", this.numbering)}<label>Reason <input name="reason" value="${escapeHtml(link.reason)}" maxlength="${LONGEST_REASON}" required autocomplete="off"></label> <button type="submit">Add the also-read link</button></form>
</details>
<form class="dismiss-suggestion" method="post" action="/suggestions/also-read/dismiss">${naming}<button type="submit" title="Keeps it in the suggestions file, marked as dismissed with today's date, and stops showing it">Dismiss</button></form>
</li>`;
  }

  /**
   * The suggestions waiting on a provision or rule group: the cases (#69),
   * and the also-read links from it but for one the lawyer already has,
   * whoever made it first (#73).
   */
  private waitingOn(numbered: NumberedText): { cases: SuggestedCase[]; links: SuggestedAlsoReadLink[] } {
    const identity = formatIdentity(numbered.identity);
    const linkedByTheLawyer = new Set(this.additions.alsoReadFrom(identity).map((link) => link.to.identity));
    return { cases: this.suggestions.pendingCasesFor(identity), links: this.suggestions.pendingAlsoReadFrom(identity).filter((link) => !linkedByTheLawyer.has(link.to.identity)) };
  }

  /**
   * The link to a card or an inciso: on this page, its anchor; in another
   * body of law, its body's page at the anchor.
   */
  private hrefTo(address: Address): string {
    return address.bodyOfLaw === this.places.reading ? `#${idOf(address)}` : cardHref(address, this.places.first);
  }

  /** The line at the top of the Reader counting every suggestion waiting on the cards rendered, with a link to the first card that has one; empty when none waits. */
  renderSuggestionsWaiting(bodies: BuiltBodyOfLaw[]): string {
    // Every body of law's, not only the one this page shows, in the order of the Library's pages.
    let count = 0;
    let first: Address | undefined;
    for (const numbered of bodies.flatMap(inTextOrder)) {
      const { cases, links } = this.waitingOn(numbered);
      if (cases.length + links.length === 0) continue;
      count += cases.length + links.length;
      first ??= numbered.address;
    }
    if (count === 0 || first === undefined) return "";
    const waiting = count === 1 ? "1 suggestion from an agent is waiting" : `${count} suggestions from agents are waiting`;
    return `<p class="suggestions-waiting">${waiting}, unchecked. <a class="button" href="${escapeHtml(this.hrefTo(first))}">Go to the first</a></p>\n`;
  }

  /**
   * A card's own side panel (issue #26): the definitions of the defined terms
   * its words use, each collapsed, in the defining provision's own words; the
   * reasons of the lawyer's also-read links from it; and the cases pinned to
   * it. The forms that change those stay on the card. The Reader's script shows the panel of the provision in focus beside the
   * page; without the script, or on a narrow screen, it shows at the foot of
   * its card.
   */
  renderSidePanel(numbered: NumberedText): string {
    const held = this.byIdentity.get(formatIdentity(numbered.identity));
    const sections: string[] = [];
    const definitions = held ? termsUsedIn(held.body, numbered).map((term) => this.renderDefinition(held.body, numbered, term)) : [];
    if (definitions.length > 0) sections.push(`<div class="definitions">\n<div class="label">Defined terms</div>\n${definitions.join("\n")}\n</div>`);
    const governed = held ? governedTermsUsedIn(held.body, numbered).map((term) => this.renderGoverned(numbered, term)) : [];
    if (governed.length > 0) {
      sections.push(`<div class="governed-terms" data-whose="agent">\n<div class="label">Governed terms <span class="whose">an agent's reading, not the text</span></div>\n${governed.join("\n")}\n</div>`);
    }
    const identity = formatIdentity(numbered.identity);
    const reasons = this.additions.alsoReadFrom(identity).map((link) => {
      const target = this.byIdentity.get(link.to.identity);
      const to = target
        ? this.linkToCard(target.body, target.numbered.address)
        : `<span class="gone">${escapeHtml(this.shownAddress(link.to.addressAtTheTime))}, which is no longer in the Library</span>`;
      return `<li>${to} <span class="reason">— ${escapeHtml(link.reason)}</span></li>`;
    });
    if (reasons.length > 0) {
      sections.push(`<div class="also-read-reasons" data-whose="lawyer">
<div class="label">Also read <span class="whose">your links, not the text</span></div>
<ul>
${reasons.join("\n")}
</ul>
</div>`);
    }
    const cases = this.additions.pinnedTo(identity).map(
      (pinned) => `<li><span class="case-name">${escapeHtml(pinned.name)}</span>, <span class="citation">${escapeHtml(pinned.citation)}</span> (<span class="court">${escapeHtml(pinned.court)}</span>, <time datetime="${escapeHtml(pinned.decided)}">${escapeHtml(pinned.decided)}</time>) <span class="holds">— ${escapeHtml(pinned.holds)}</span></li>`,
    );
    if (cases.length > 0) {
      sections.push(`<div class="pinned-cases-in-panel" data-whose="lawyer">
<div class="label">Pinned cases <span class="whose">your choice, not vouched for</span></div>
<ul>
${cases.join("\n")}
</ul>
<div class="not-vouched">${NOT_VOUCHED_FOR}</div>
</div>`);
    }
    const name = held ? this.nameOf(held.body, numbered.address) : this.shownAddress(numbered.address);
    const content = sections.length > 0 ? sections.join("\n") : `<div class="panel-empty">No defined terms, also-read links or pinned cases for ${escapeHtml(name)}.</div>`;
    return `<aside class="side-panel" data-for="${escapeHtml(formatAddress(numbered.address))}" aria-label="${escapeHtml(`Side panel for ${name}`)}">
<div class="panel-for">${escapeHtml(name)}</div>
${content}
</aside>`;
  }

  /**
   * One defined term's definition, collapsed: the term, the provision that
   * defines it, where it applies, and the paragraphs of the defining provision
   * that use it. Those words are the Library's own, with the defining
   * provision's superseded notice where it has one.
   */
  private renderDefinition(body: BuiltBodyOfLaw, numbered: NumberedText, term: DefinedTerm): string {
    const definition = definitionOf(body, term);
    if (!definition) return "";
    const { source, paragraphs } = definition;
    const here = formatIdentity(source.identity) === formatIdentity(numbered.identity);
    const sourceName = this.nameOf(body, source.address);
    const link = here ? escapeHtml(sourceName) : this.linkToCard(body, source.address);
    const words = paragraphs
      .map((p) => `<div class="depth-${Math.min(p.depth, MAX_DEPTH)}">${escapeHtml(p.words)}</div>`)
      .join("\n");
    return `<details class="definition" data-term="${escapeHtml(term.term)}">
<summary><span class="term">${escapeHtml(term.term)}</span> <span class="defined-in">defined in ${link}, ${escapeHtml(describeWhereItApplies(term, sourceName))}</span></summary>
${this.noticeOf(source)}<div class="definition-words">
${words}
</div>
</details>`;
  }

  /**
   * One governed term (issue #161), collapsed: the term, which provision
   * governs it as an agent reads it, and each governing provision's title and
   * opening words from the Library, with a link to it.
   */
  private renderGoverned(numbered: NumberedText, term: GovernedTerm): string {
    const governing = term.governedBy.flatMap((identity) => {
      const held = this.byIdentity.get(formatIdentity(identity));
      return held ? [held] : [];
    });
    const by = governing
      .map(({ body, numbered: g }) => (formatIdentity(g.identity) === formatIdentity(numbered.identity) ? escapeHtml(this.nameOf(body, g.address)) : this.linkToCard(body, g.address)))
      .join(" and ");
    const words = governing
      .map(({ body, numbered: g }) => {
        // A rule group with no words of its own opens with its first member's, which carry that member's notice too.
        const from = g.text.length > 0 ? g : membersOf(body, g)[0];
        const first = from?.text[0];
        const fromNotice = from && from !== g ? this.noticeOf(from) : "";
        return `<div class="governing-words"><span class="governing-title">${escapeHtml(g.title)}</span>${first ? ` ${escapeHtml(openingWords(first.words))}` : ""}</div>${this.noticeOf(g)}${fromNotice}`;
      })
      .join("\n");
    return `<details class="governed" data-term="${escapeHtml(term.term)}">
<summary><span class="term">${escapeHtml(term.term)}</span> <span class="governed-by">governed by ${by}, as an agent reads it</span></summary>
${words}
${dismissForm(formatIdentity(numbered.identity), term.fingerprint)}
</details>`;
  }

  /**
   * "Mentioned by name in" on a governing provision's card (issue #161): each
   * provision whose words use a term it governs, as an agent's reading says.
   * It is kept apart from "Referred to by", which is for provisions that name
   * its number.
   */
  renderMentions(numbered: NumberedText): string {
    const held = this.byIdentity.get(formatIdentity(numbered.identity));
    if (!held) return "";
    const items = mentionsOf(held.body, numbered)
      .filter((m) => m.provisions.length > 0)
      .map(({ term, provisions }) => `<li><q>${escapeHtml(term.term)}</q>: ${provisions.map((p) => this.linkToCard(held.body, p.address)).join(", ")}</li>`);
    if (items.length === 0) return "";
    return `
<div class="mentioned-in" data-whose="agent">
<span class="label">Mentioned by name in</span> <span class="whose">an agent's reading, not the text</span>
<ul>
${items.join("\n")}
</ul>
</div>`;
  }

  /** The lawyer's last record of comparing a provision with its page, if they have made one. */
  comparisonOf(numbered: NumberedText): PageComparison | undefined {
    return this.additions.comparisonOf(formatIdentity(numbered.identity));
  }

  /**
   * A paragraph's words, each cross-reference in them marked: a link with
   * peeks, or words shown as not linked. Each defined term outside a
   * cross-reference's words is coloured (issue #26).
   */
  renderWords(numbered: NumberedText, index: number, paragraph: Paragraph): string {
    const references = numbered.crossReferences.filter((r) => r.at.paragraph === index).sort((a, b) => a.at.start - b.at.start);
    const body = this.byIdentity.get(formatIdentity(numbered.identity))?.body;
    const terms = body ? termPlacesIn(body, numbered).filter((p) => p.paragraph === index) : [];
    const plain = (start: number, end: number) => {
      let out = "";
      let at = start;
      for (const place of terms) {
        if (place.start < at || place.end > end) continue;
        out += escapeHtml(paragraph.words.slice(at, place.start)) + renderTerm(place.term, paragraph.words.slice(place.start, place.end));
        at = place.end;
      }
      return out + escapeHtml(paragraph.words.slice(at, end));
    };
    let out = "";
    let at = 0;
    for (const reference of references) {
      if (reference.at.start < at) continue;
      out += plain(at, reference.at.start);
      out += this.renderReference(reference, paragraph.words);
      at = reference.at.end;
    }
    return out + plain(at, paragraph.words.length);
  }

  /**
   * A paragraph's rendered words with the quoted words in it highlighted. The
   * rendered words hold exactly the paragraph's words as text (a peek button
   * holds none), so a place in the words is a place in that text; a highlight
   * stops at each tag and starts again after it, so it can run into a link.
   */
  markQuoted(numbered: NumberedText, index: number, html: string): string {
    const quote = this.quoteOn(numbered);
    if (!quote || !("places" in quote)) return html;
    const places = quote.places.filter((p) => p.paragraph === index);
    if (places.length === 0) return html;
    const quoted = (at: number) => places.some((p) => at >= p.start && at < p.end);
    let out = "";
    let at = 0;
    let open = false;
    for (let i = 0; i < html.length; ) {
      if (html[i] === "<") {
        const end = html.indexOf(">", i) + 1;
        if (open) out += "</mark>";
        open = false;
        out += html.slice(i, end);
        i = end;
        continue;
      }
      // An escaped character, "&amp;", is one character of the words.
      const character = html[i] === "&" ? html.slice(i, html.indexOf(";", i) + 1) : html[i];
      if (quoted(at) !== open) {
        open = !open;
        out += open ? `<mark class="quote">` : "</mark>";
      }
      out += character;
      i += character.length;
      at++;
    }
    return open ? `${out}</mark>` : out;
  }

  /** The message on the card a quote link opened when the quoted words are not in it. */
  renderQuoteNotFound(numbered: NumberedText): string {
    const quote = this.quoteOn(numbered);
    if (!quote || !("problem" in quote)) return "";
    return `\n<p class="quote-not-found" role="alert">${escapeHtml(quote.problem)} Nothing is highlighted.</p>`;
  }

  /** The quote link's words, when they are this provision's. */
  private quoteOn(numbered: NumberedText): QuoteOnPage | undefined {
    return this.quote?.identity === formatIdentity(numbered.identity) ? this.quote : undefined;
  }

  /**
   * The renumbering flag for each reference in a provision's words that a
   * renumbering left behind: the words, the law, and both candidate
   * provisions, each a link. It stands above the words, so the words copied
   * from the card stay the provision's own.
   */
  renderLeftBehind(numbered: NumberedText): string {
    const flags: string[] = [];
    for (const reference of numbered.crossReferences) {
      if (reference.kind !== "refers") continue;
      // A provision a range covered when its words were written, which a renumbering moved out of it.
      for (const out of reference.leftOut ?? []) {
        const now = this.numbered.get(formatAddress(out.now));
        const today = now ? this.linkToCard(now.body, out.now) : escapeHtml(this.shownAddress(out.now));
        flags.push(
          `<p class="left-behind">Renumbering flag: “${escapeHtml(reference.words)}” was written before ${escapeHtml(out.law)} renumbered the provisions. It covered ${escapeHtml(this.shownAddress(out.from))}, which is ${today} today and outside it.</p>`,
        );
      }
      const seen = new Set<string>();
      for (const target of reference.targets) {
        for (const left of target.leftBehind ?? []) {
          const today = wholeOf(target.address);
          const key = `${left.law} ${formatAddress(today)}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const holder = this.numbered.get(formatAddress(today));
          const former = this.numbered.get(formatAddress(left.formerly));
          const nowHeld = holder ? `It may name ${this.linkToCard(holder.body, today)}, which holds the number today, or ` : "No provision holds the number today; it may name ";
          const before = `${former ? this.linkToCard(former.body, left.formerly) : escapeHtml(this.shownAddress(left.formerly))}, which held it before`;
          flags.push(
            `<p class="left-behind">Renumbering flag: “${escapeHtml(reference.words)}” was written before ${escapeHtml(left.law)} renumbered the provisions. ${nowHeld}${before}.</p>`,
          );
        }
      }
    }
    return flags.join("\n");
  }

  private linkToCard(body: BuiltBodyOfLaw, address: Address): string {
    return `<a href="${escapeHtml(this.hrefTo(wholeOf(address)))}">${escapeHtml(this.nameOf(body, wholeOf(address)))}</a>`;
  }

  /** A body of law's title, or its short name if the Library does not hold it. */
  private titleOf(shortName: string): string {
    return this.places.titles.get(shortName) ?? shortName;
  }

  /** Words of a provision that name a body of law, linked to its page. */
  private bodyLink(className: string, shortName: string, words: string, title: string): string {
    return `<a class="xref ${className}" href="${escapeHtml(readerHref(shortName, this.places.first))}" title="${escapeHtml(title)}">${escapeHtml(words)}</a>`;
  }

  /**
   * Every provision or rule group of another body of law whose words name this
   * one as a whole, each linking back, with its body and the naming words, for
   * the body's opening section (issue #60). Empty when nothing does: a
   * reference to a body as a whole is not shown on each of its provisions.
   */
  renderReferredToAsWhole(shortName: string): string {
    const entries: string[] = [];
    for (const body of this.bodies) {
      for (const from of inTextOrder(body)) {
        const words = [...new Set(from.crossReferences.flatMap((r) => (r.kind === "body of law" && r.bodyOfLaw === shortName ? [r.words] : [])))];
        if (words.length === 0) continue;
        entries.push(
          `<li><a href="${escapeHtml(this.hrefTo(from.address))}">${escapeHtml(this.nameOf(body, from.address))}</a> <span class="in-body">in ${escapeHtml(body.title)}</span> ${words.map((w) => `<q>${escapeHtml(w)}</q>`).join(" ")}</li>`,
        );
      }
    }
    if (entries.length === 0) return "";
    return `<div class="referred-to-as-a-whole">
<span class="label">Referred to as a whole by</span>
<ul>
${entries.join("\n")}
</ul>
</div>`;
  }

  /** Every popover a peek opens: each one holds the target's heading and words, and a link to its card. */
  renderPeeks(): string {
    const peeks = [...this.peeked].map((key) => {
      const found = this.numbered.get(key);
      if (!found) return "";
      const { body, numbered } = found;
      return `<div class="peek" id="${escapeHtml(peekIdOf(numbered.address))}" popover>
${renderHeading(body, numbered)}
${this.noticeOf(numbered)}
<div class="text">
${renderParagraphs(numbered)}
</div>
<p class="go"><a class="button" href="${escapeHtml(this.hrefTo(numbered.address))}">Go to ${escapeHtml(this.nameOf(body, numbered.address))}</a></p>
</div>`;
    });
    return peeks.join("\n");
  }

  private renderReference(reference: CrossReference, words: string): string {
    const marked = (className: string, title: string) =>
      `<span class="xref ${className}" title="${escapeHtml(title)}">${escapeHtml(reference.words)}</span>`;
    switch (reference.kind) {
      case "points back":
        return marked("points-back", "These words point back to an earlier reference. They are not linked.");
      case "outside":
        return marked("outside", `Outside reference: the Library does not hold ${reference.body}.`);
      case "body of law":
        // It leads to that body's page, where its opening section lists what refers to it as a whole (issue #60).
        return this.bodyLink("body-of-law", reference.bodyOfLaw, reference.words, `A reference to ${this.titleOf(reference.bodyOfLaw)} as a whole.`);
      case "set aside":
        // Its page says why its text is not served.
        return this.bodyLink(
          "set-aside",
          reference.bodyOfLaw,
          reference.words,
          `The Library holds ${this.titleOf(reference.bodyOfLaw)}, but its text is not served, so what these words name cannot be looked up.`,
        );
      case "cite not held":
        return marked("cite-not-held", citeNotHeld(reference.cite));
      case "refers":
        break;
    }
    // Targets that share their words, as a range's provisions do, make one link.
    const places = new Map<string, Target[]>();
    for (const target of reference.targets) {
      const key = `${target.at.start}:${target.at.end}`;
      places.set(key, [...(places.get(key) ?? []), target]);
    }
    // A reference that names one place is a link on all its words; one that names several, a link on each.
    if (places.size === 1) return this.renderLink(reference.words, reference.targets, reference.leftOut ?? []);
    let out = "";
    let at = reference.at.start;
    for (const targets of places.values()) {
      const { start, end } = targets[0].at;
      if (start < at) continue;
      out += escapeHtml(words.slice(at, start)) + this.renderLink(words.slice(start, end), targets);
      at = end;
    }
    return out + escapeHtml(words.slice(at, reference.at.end));
  }

  /**
   * A link to the first target, and a peek button for each provision or rule
   * group named. The button holds no text, so text copied from the card has the
   * provision's words only; the stylesheet draws its mark. A target that does
   * not exist is shown as missing.
   */
  private renderLink(words: string, targets: Target[], leftOut: LeftOut[] = []): string {
    const held = targets.filter((t) => t.status !== "missing");
    const first = held[0];
    if (!first) {
      const missing = targets.map((t) => this.shownAddress(t.address)).join("; ");
      return `<span class="xref missing" title="${escapeHtml(`No provision has the address ${missing}.`)}">${escapeHtml(words)}</span>`;
    }
    const flags = held.flatMap((t) => flagOf(t, (a) => this.shownAddress(a)) ?? []);
    const left = targets.flatMap((t) => t.leftBehind ?? []);
    const renumbered = [
      ...left.map((l) => `${l.law} renumbered the provisions after these words were written; the provision that held the number is ${this.shownAddress(l.formerly)} today.`),
      ...leftOut.map((l) => `${l.law} renumbered ${this.shownAddress(l.from)}, which these words covered, as ${this.shownAddress(l.now)}.`),
    ];
    const classes = [
      "xref",
      ...(held.some((t) => t.status === "inciso not found") ? ["inciso-not-found"] : []),
      ...(held.some((t) => t.status === "member not determined") ? ["member-not-determined"] : []),
      ...(renumbered.length > 0 ? ["left-behind"] : []),
    ];
    const notes = [...flags, ...renumbered];
    const title = notes.length > 0 ? notes.join(" ") : this.shownAddress(first.address);
    const link = `<a class="${classes.join(" ")}" href="${escapeHtml(this.hrefTo(first.address))}" title="${escapeHtml(title)}">${escapeHtml(words)}</a>`;
    // Both candidates can be peeked at: the provision that holds the number today, and the one that held it.
    const named = [
      ...new Map([...held.map((t) => wholeOf(t.address)), ...left.map((l) => wholeOf(l.formerly)), ...leftOut.map((l) => wholeOf(l.now))].map((a) => [formatAddress(a), a])).values(),
    ];
    const peeks = named.map((address) => {
      const key = formatAddress(address);
      const found = this.numbered.get(key);
      if (!found) return "";
      this.peeked.add(key);
      return `<button type="button" class="peek-button" popovertarget="${escapeHtml(peekIdOf(address))}" aria-label="${escapeHtml(`Peek at ${this.nameOf(found.body, address)}`)}" title="${escapeHtml(`Peek at ${this.nameOf(found.body, address)}`)}"></button>`;
    });
    return link + peeks.join("");
  }

  /** An address printed as text, by its body of law's title; one in a body the Library no longer holds stays as stored. */
  private shownAddress(address: Address | string): string {
    const text = typeof address === "string" ? address : formatAddress(address);
    const body = this.bodies.find((b) => text.startsWith(`${b.shortName} `));
    return body ? shownAddress(body, text) : text;
  }

  /** How the Reader names a provision: its heading word and number. */
  private nameOf(body: BuiltBodyOfLaw, address: Address): string {
    return `${body.provisionWord} ${address.number}${address.inciso ?? ""}`;
  }
}

/**
 * A defined term in a provision's title or words, coloured. It holds exactly the
 * words, so copied text and quote highlighting see the provision's own words;
 * its definition is in the side panel.
 */
function renderTerm(found: DefinedTerm | GovernedTerm, words: string): string {
  const { term } = found;
  if (isGoverned(found)) {
    return `<span class="governed-term" data-term="${escapeHtml(term)}" title="${escapeHtml(`A governed term, as an agent reads it: “${term}”. The provision that governs it is in the side panel.`)}">${escapeHtml(words)}</span>`;
  }
  return `<span class="defined-term" data-term="${escapeHtml(term)}" title="${escapeHtml(`A defined term: “${term}”. Its definition is in the side panel.`)}">${escapeHtml(words)}</span>`;
}

/** A paragraph's first words, cut at a word with "…" when it runs on. */
function openingWords(words: string): string {
  const cut = words.split(/\s+/u);
  return cut.length <= 30 ? words : `${cut.slice(0, 30).join(" ")}…`;
}

/** The id of the popover that peeks at an address's words. */
function peekIdOf(address: Address): string {
  return `peek-${idOf(wholeOf(address))}`;
}

export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
