// The tool's one local process: it serves the Reader, and agent access at
// /mcp, over HTTP, bound to the local machine only (ADR 0001).
//
// The Reader writes two kinds of thing: an approval, from the review page
// (issue #13), and the lawyer's additions, from the forms on each card
// (issues #21 and #23). Every request that writes is refused unless it comes from the
// Reader's own pages, so another website open in the lawyer's browser cannot
// approve or add anything. Pinning a case also makes one of the tool's two
// kinds of outside call (ADR 0001): it fetches the opinion's PDF (opinions.ts). For approvals, the passphrase is what keeps out
// programs on this computer; for additions, that refusal and git history are
// the whole safeguard (issue #1, "An accepted limit on additions"). Agent
// access writes one thing, an agent's suggestion (issue #69), which the
// Reader shows in each card's tray and no agent answer carries. The lawyer
// dismisses a suggestion from its tray (issue #70), a write like any other.
// Opening a suggested case (issue #71) is the other outside call for an
// opinion: it fetches and keeps the opinion's PDF, so it is a writing request
// too. Accepting a suggestion writes both files: a suggested case (issue #72)
// is pinned in the lawyer's additions, and a suggested also-read link (issue
// #73) becomes the lawyer's own also-read link, made as any other is; then the
// suggestion is marked as accepted. Either kind may be dismissed instead.
// On a definition's review page the lawyer marks each page the page check
// flagged as compared (issue #89): that mark is saved per base PDF in a
// git-ignored folder (issue #191, 2b), and is refused unless it comes from the
// Reader's own pages like every other write. After every signing in the
// browser the Library is built again and served at once (issue #191, 2a). On the same page the lawyer signs
// the body of law's amendment register with the passphrase (issue #90), as an
// approval is made on a record's review page.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import { relative } from "node:path";

import { agentAccess } from "./agent/access.ts";
import type { Loaded } from "./load.ts";
import { formatAddress, formatIdentity } from "./library/address.ts";
import type { LibraryBuild, Paragraph } from "./library/build.ts";
import { findByAddress, findByNumber, jumpTarget, searchWords, type Jump } from "./library/query.ts";
import { join } from "node:path";
import { inferredOn } from "./library/inferred.ts";
import { governedTermsUsedIn, mentionsOf, withoutDismissed } from "./library/defined-terms.ts";
import { notTheCopySeen, samePinnedCase, type Additions, type PinnedCase } from "./library/additions.ts";
import { CANNOT_BE_ACCEPTED_UNSEEN, noLongerWaiting, type Decision, type Opened, type Suggestions } from "./library/suggestions.ts";
import { CASE_LIMITS, caseDetailsOf } from "./library/case-details.ts";
import { isLine } from "./library/attached.ts";
import type { Change } from "./library/plain-files.ts";
import { isFingerprint, type StagedCopy } from "./library/kept-copies.ts";
import { fetchOpinion } from "./library/opinions.ts";
import { runPoppler } from "./library/pdf.ts";
import { approveRecord } from "./library/amendments.ts";
import { isShortName, pagesOf, readForReview, type RecordName, type RecordUnderReview } from "./library/review.ts";
import { renderApprovalAnswer, renderInbox, renderInboxAnswer, renderReviewPage } from "./reader/review.ts";
import { bodyAsServed, bodyStanding, isPrepared, readInbox, receivedPdfOf, standingOf, waitingCount } from "./library/inbox.ts";
import { clearEnteredNotices, dismissNotice, followNotice, stillInTheLegislature, type WatchEdit } from "./library/amendment-watch.ts";
import { checkRegister } from "./library/register.ts";
import { readVerificationKey } from "./library/keys.ts";
import { checkSignedBaseText, sha256Of, signatureFileOf, signBaseText } from "./library/signed-base-text.ts";
import { basePdfPage, readForDefinitionReview, registerToSignFromReview, verifiedBasePdf } from "./library/definition-review.ts";
import { signRegister } from "./library/register.ts";
import { access } from "node:fs/promises";
import { PageChecks, pagesSetAsideWhole, passageMatching, ScanReadings } from "./library/page-check.ts";
import { definitionReviewPathOf, flaggedPageAnchorOf, renderDefinitionReviewPage, renderPageCheck, renderSigningAnswer, type PageCheckOnPage } from "./reader/definition-review.ts";
import type { AmendmentWatch } from "./library/amendment-watch.ts";
import { heldAt, heldWithIdentity, numberingFingerprintOf, openedBy, registersOf, statusOf, type Held, type ProvisionLink } from "./library/served.ts";
import {
  anchorOf,
  cardHref,
  escapeHtml,
  firstBodyOf,
  holdsBody,
  mastheadOf,
  notServedReason,
  quoteOnPage,
  renderAdditionAnswer,
  renderJumpAnswer,
  renderNoSuchBody,
  renderConceptPage,
  renderTermsPage,
  renderNoSuchConcept,
  renderNotServedAnswer,
  renderOpenedNotice,
  renderReaderPage,
  renderSearchAnswer,
  renderSuggestionAnswer,
  supersededNoticesOf,
  type QuoteOnPage,
  withNotice,
  withWaitingCount,
} from "./reader/page.ts";

/** What a signing's answer says when the Library could not be built again after it. */
const NOT_BUILT = "The Library could not be built again, so nothing is served until it is: the tool's pages say why.";

/** The only address the tool listens on. Nothing on the network can reach it. */
export const LOOPBACK = "127.0.0.1";

/** Where agents reach the Library over the Model Context Protocol. */
export const AGENT_PATH = "/mcp";

const STYLESHEET = new URL("./reader/reader.css", import.meta.url);
const SCRIPT = new URL("./reader/reader.js", import.meta.url);
/** The module the Reader's script loads to decide which card the side panel shows (issue #26). */
const SIDE_PANEL_SCRIPT = new URL("./reader/side-panel.js", import.meta.url);
const REGISTERS_SEEN_SCRIPT = new URL("./reader/registers-seen.js", import.meta.url);
/** The page head's script that sets light or dark before the page paints; a file, as the security policy refuses inline scripts. */
const THEME_SCRIPT = new URL("./reader/theme.js", import.meta.url);

export interface ServingTool {
  server: Server;
  url: string;
}

/** Where the tool fetches opinions from: the real sites, or a stand-in on this machine that answers for both (opinions.ts). */
export interface ServeOptions {
  opinionStandIn?: URL;
}

/** What every build's request handlers share: the page checks and their marks, the readings of scans, and the rebuild. */
interface Shared {
  pageChecks: PageChecks;
  scanReadings: ScanReadings;
  /** Builds the Library again and serves the result; resolves to the new build, or undefined when none could be made. */
  rebuild: () => Promise<LibraryBuild | undefined>;
}

/** What a press on a flagged page of the page check does (issues #89, #195). */
type PageMark = "compared" | "keep-earlier" | "mismatched" | "withdraw-mismatch";

type Answer = (request: IncomingMessage, response: ServerResponse) => void;

/**
 * Serves the Library a start loaded, and, after every signing in the browser, the Library loaded again
 * (issue #191, 2a). Each build has its own request handler, and a request is answered whole by the handler
 * current when it arrived: one whole build, the earlier or the new one, never a mix. Rebuilds run one after
 * another, in the order they were asked for, so the last to finish read the files last. A rebuild that fails
 * serves no earlier build in its place.
 */
export async function serve(libraryDir: string, loaded: Loaded, reload: () => Promise<Loaded>, amendmentWatch: AmendmentWatch, port: number, options: ServeOptions = {}): Promise<ServingTool> {
  let last: Promise<unknown> = Promise.resolve();
  const rebuild = (): Promise<LibraryBuild | undefined> => {
    const done = last.then(async () => {
      try {
        const next = await reload();
        // The watch is read again for the new build in turn with every edit and check, and the new handler takes it.
        await amendmentWatch.useLibrary(next.build.library);
        answer = await answererOf(libraryDir, next, amendmentWatch, options, shared);
        return next.build;
      } catch (error) {
        // A start that failed so would serve nothing: neither does this.
        console.error(`The Library could not be built: ${error instanceof Error ? error.message : error}`);
        answer = notBuilt(error instanceof Error ? error.message : String(error));
        return undefined;
      }
    });
    last = done;
    return done;
  };
  const shared: Shared = { pageChecks: new PageChecks(libraryDir), scanReadings: new ScanReadings(), rebuild };
  let answer: Answer = await answererOf(libraryDir, loaded, amendmentWatch, options, shared);

  // One bad request must never stop the Reader for every later one.
  const server = createServer((request, response) => {
    try {
      // The button that builds the Library again is answered whatever the build, a failed one included.
      if (request.url === "/rebuild" && fromThisMachine(request)) return onlyByPost(request, response, () => buildAgain(request, response, rebuild));
      answer(request, response);
    } catch (error) {
      console.error(`A request to ${request.url} failed: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The tool could not answer this request.\n");
      else response.destroy();
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, LOOPBACK, () => resolve());
  });
  const address = server.address();
  const boundPort = typeof address === "object" && address ? address.port : port;
  return { server, url: `http://${LOOPBACK}:${boundPort}/` };
}

/** Builds the Library again at the lawyer's press, from the Review page, and returns them there. */
async function buildAgain(request: IncomingMessage, response: ServerResponse, rebuild: () => Promise<LibraryBuild | undefined>) {
  request.resume();
  if (!fromTheReader(request)) return send(response, 403, "text/plain; charset=utf-8", "Writing is refused unless it comes from the Reader's own pages. The Library was not built again.\n");
  await rebuild();
  response.writeHead(303, { location: "/review", "cache-control": "no-store" }).end();
}

/** What is answered while the last build could not be made at all: why, and the button to try again. */
function notBuilt(problem: string): Answer {
  return (request, response) => {
    if (!fromThisMachine(request)) return send(response, 403, "text/plain; charset=utf-8", "This tool answers only on the local machine.\n");
    send(
      response,
      503,
      "text/html; charset=utf-8",
      `<!doctype html><meta charset="utf-8"><title>Not built</title><p>The Library could not be built, so nothing is served: ${escapeHtml(problem)}</p><p>Mend it, then build it again.</p><form method="post" action="/rebuild"><button type="submit">Build the Library again</button></form>`,
    );
  };
}

/** The request handler of one build's Library, which must be one the start or a rebuild loaded whole. */
async function answererOf(libraryDir: string, { build, additions, suggestions }: Loaded, amendmentWatch: AmendmentWatch, options: ServeOptions, { pageChecks, scanReadings, rebuild }: Shared): Promise<Answer> {
  // The watch's files as last read; a check of the legislature's record replaces their entries when it ends.
  const watch = amendmentWatch.watch;
  // The page is rendered again only after the lawyer changes an addition, an agent leaves a suggestion,
  // a kept copy is found changed, or the amendment watch starts or ends a check.
  const versionNow = () => `${additions.version}/${suggestions.version}/${additions.keptCopies.version}/${amendmentWatch.version}/${amendmentWatch.isRunning}`;
  const render = (reading: string | undefined, quote?: QuoteOnPage, shown?: string) => renderReaderPage(build, watch, additions, suggestions, reading, quote, shown, amendmentWatch.isRunning);
  // Each body of law's page as last rendered, by its short name (issue #58).
  const rendered = new Map<string | undefined, { version: string; page: string }>();
  // A kept copy is served while a pinned case or a pending suggestion names it.
  const keptFingerprints = () => [...additions.keptFingerprints(), ...suggestions.keptFingerprints()];
  const readerPage = async (reading: string | undefined) => {
    // Another copy of the tool may have received a suggestion, or the lawyer may have changed an addition through
    // it, since the page was last rendered (#69, #77). An unchanged file is not parsed again; a damaged one is
    // reported, and nothing from it shown.
    await suggestions.refresh();
    await additions.refresh();
    await additions.keptCopies.check(keptFingerprints());
    const last = rendered.get(reading);
    if (last?.version === versionNow()) return last.page;
    const page = render(reading);
    rendered.set(reading, { version: versionNow(), page });
    return page;
  };
  // Where a card is: "/#rpc-52.2" for the first body of law held, "/?body=lpau#lpau-3.14" for another.
  const first = firstBodyOf(build);
  const cardAt = (held: Held | undefined, fields: [string, string][] = []) => (held ? cardHref(held.numbered.address, first, fields) : undefined);
  const registers = registersOf(build);
  const masthead = mastheadOf(build, undefined, "all");
  const notices = supersededNoticesOf(build);
  const stylesheet = await readFile(STYLESHEET, "utf8");
  const script = await readFile(SCRIPT, "utf8");
  const sidePanelScript = await readFile(SIDE_PANEL_SCRIPT, "utf8");
  const registersSeenScript = await readFile(REGISTERS_SEEN_SCRIPT, "utf8");
  const themeScript = await readFile(THEME_SCRIPT, "utf8");
  const answerAgentRequest = agentAccess(build, watch, additions, suggestions);
  const numbering = numberingFingerprintOf(build);

  const answer = (request: IncomingMessage, response: ServerResponse) => {
    if (!fromThisMachine(request)) {
      send(response, 403, "text/plain; charset=utf-8", "This tool answers only on the local machine.\n");
      return;
    }
    if (request.url === AGENT_PATH || request.url?.startsWith(`${AGENT_PATH}?`)) {
      void toAgent(request, response);
      return;
    }
    const target = targetOf(request.url);
    const approving = target === undefined ? undefined : /^\/review\/([^/]+)\/([^/]+)\/approve$/.exec(target.pathname);
    if (approving) return onlyByPost(request, response, () => approve(request, response, { shortName: approving[1], name: approving[2] }));
    const markingPage = target === undefined ? undefined : /^\/definition-review\/([^/]+)\/page-check\/(compared|keep-earlier|mismatched|withdraw-mismatch)$/.exec(target.pathname);
    if (markingPage) return onlyByPost(request, response, () => markPage(request, response, markingPage[1], markingPage[2] as PageMark));
    const signing = target === undefined ? undefined : /^\/definition-review\/([^/]+)\/sign$/.exec(target.pathname);
    if (signing) return onlyByPost(request, response, () => signOnReviewPage(request, response, signing[1]));
    const adding = target === undefined ? undefined : /^\/additions\/(also-read\/add|also-read\/edit|also-read\/remove|note\/add|note\/edit|note\/remove|compared|pinned\/add|reading\/dismiss)$/.exec(target.pathname);
    if (adding) return onlyByPost(request, response, () => writeAddition(request, response, adding[1]));
    if (target?.pathname === "/suggestions/open") return onlyByPost(request, response, () => openSuggestion(request, response));
    if (target?.pathname === "/suggestions/accept") return onlyByPost(request, response, () => acceptSuggestion(request, response));
    if (target?.pathname === "/suggestions/dismiss") return onlyByPost(request, response, () => dismissSuggestion(request, response));
    const decidingLink = target === undefined ? undefined : /^\/suggestions\/also-read\/(accept|dismiss)$/.exec(target.pathname);
    if (decidingLink) return onlyByPost(request, response, () => decideSuggestedAlsoRead(request, response, decidingLink[1] === "accept" ? ACCEPTING : DISMISSING));
    if (target?.pathname === "/watch/check") return onlyByPost(request, response, () => checkNow(request, response));
    const editingWatch = target === undefined ? undefined : /^\/watch\/(follow|dismiss|clear-entered|in-the-legislature)$/.exec(target.pathname);
    if (editingWatch) return onlyByPost(request, response, () => editWatch(request, response, editingWatch[1]));
    if (target?.pathname === "/sign-received") return onlyByPost(request, response, () => signReceived(request, response));
    if (request.method !== "GET" && request.method !== "HEAD") {
      response.writeHead(405, { allow: "GET, HEAD" }).end();
      return;
    }
    if (target === undefined) {
      send(response, 400, "text/plain; charset=utf-8", "Bad request\n");
      return;
    }
    const path = target.pathname;
    const reviewing = /^\/review\/([^/]+)\/([^/]+)(?:\/scan\/([1-9]\d{0,4})\.png|\/(scan-reading))?$/.exec(path);
    const opinion = /^\/opinion\/([0-9a-f]{64})\.pdf$/.exec(path);
    const reviewingDefinition = /^\/definition-review\/([^/]+)(?:\/page\/([1-9]\d{0,4})\.png|\/(page-check))?$/.exec(path);
    if (path === "/review") {
      void answerOrReportFailure(response, "the Review inbox", async () => send(response, 200, "text/html; charset=utf-8", renderInbox(await readInbox(libraryDir, build), registers, masthead)));
    } else if (reviewingDefinition) {
      const shortName = reviewingDefinition[1];
      const pdf = target.searchParams.get("pdf") ?? "";
      void answerOrReportFailure(response, "a definition's review page", () =>
        reviewingDefinition[2] !== undefined
          ? showBasePdfPage(response, shortName, pdf, Number(reviewingDefinition[2]))
          : reviewingDefinition[3] !== undefined
            ? showPageCheckProgress(response, shortName, pdf)
            : showDefinitionReview(response, shortName),
      );
    } else if (reviewing) {
      const named = { shortName: reviewing[1], name: reviewing[2] };
      void answerOrReportFailure(response, "a review page", () =>
        reviewing[4] !== undefined ? showScanReading(response, named) : reviewing[3] === undefined ? showReview(response, named) : showScanPage(response, named, Number(reviewing[3])),
      );
    } else if (opinion) {
      void answerOrReportFailure(response, "a kept copy of an opinion", () => showKeptCopy(response, opinion[1]));
    } else if (path === "/concept") {
      void answerOrReportFailure(response, "a concept's page", async () => {
        // The lawyer may have dismissed it from another copy of the tool.
        await additions.refresh();
        const shortName = target.searchParams.get("in") ?? "";
        const page = renderConceptPage(build, additions, shortName, target.searchParams.get("fingerprint") ?? "");
        send(response, page ? 200 : 404, "text/html; charset=utf-8", page ?? renderNoSuchConcept(build, shortName));
      });
    } else if (path === "/terms") {
      void answerOrReportFailure(response, "a terms page", async () => {
        // The lawyer may have dismissed a concept from another copy of the tool.
        await additions.refresh();
        const shortName = target.searchParams.get("in") ?? "";
        const page = renderTermsPage(build, additions, shortName);
        send(response, page ? 200 : 404, "text/html; charset=utf-8", page ?? renderNoSuchBody(build, shortName));
      });
    } else if (path === "/provision") {
      openProvision(build, target.searchParams, response);
    } else if (path.startsWith("/page/")) {
      void renderOfficialPage(build, path, response);
    } else if (path === "/jump") {
      jump(response, target.searchParams.get("to") ?? "", target.searchParams.get("in") ?? undefined);
    } else if (path === "/search") {
      // A search covers the body of law named, or every one when none is named or "all" is (issue #58).
      const scope = target.searchParams.get("in") ?? "all";
      const only = scope === "all" ? undefined : scope;
      if (only !== undefined && !holdsBody(build, only)) send(response, 404, "text/html; charset=utf-8", renderNoSuchBody(build, only));
      else if (only !== undefined && notServedReason(build, only) !== undefined) send(response, 404, "text/html; charset=utf-8", renderNotServedAnswer(build, "Search", only));
      else {
        // The body of law the search was typed on, which the answer's boxes stay on; one the Library does not hold is left out.
        const from = target.searchParams.get("from") ?? undefined;
        const reading = from !== undefined && holdsBody(build, from) ? from : undefined;
        send(response, 200, "text/html; charset=utf-8", renderSearchAnswer(build, searchWords(build.library, target.searchParams.get("q") ?? "", only), notices, only, reading));
      }
    } else if (path === "/") {
      void answerOrReportFailure(response, "the Reader's page", async () => {
        // Opening the Reader runs the amendment watch when its last check is more than a day old (issue #27).
        amendmentWatch.runIfStale();
        // One body of law per page: the one named, or the one a link opens, or the first held (issue #58).
        const named = target.searchParams.get("body") ?? undefined;
        if (named !== undefined && !holdsBody(build, named)) return send(response, 404, "text/html; charset=utf-8", renderNoSuchBody(build, named));
        // A link or jump that opened the Reader may come with a notice of a renumbering (ADR 0003).
        const link = linkOf(target.searchParams);
        // A link that names a provision opens its body's page, so its card is always on the page shown.
        const reading = bodyOpenedBy(build, link) ?? named ?? first;
        const notice = target.search === "" ? "" : renderOpenedNotice(build, link);
        // A quote link's page is made for it, with the quoted words highlighted on their card; so is the page
        // shown just after a case is pinned, with its kept copy open beside its provision.
        const copy = target.searchParams.get("shown") ?? "";
        // Read first in every case: it reads the suggestions again and checks the kept copies, which a page made for a link shows too.
        const page = await readerPage(reading);
        const shown = link.quote !== undefined || isFingerprint(copy) ? render(reading, quoteOnPage(build, link), isFingerprint(copy) ? copy : undefined) : page;
        send(response, 200, "text/html; charset=utf-8", withWaitingCount(withNotice(shown, notice), waitingCount(await readInbox(libraryDir, build))));
      });
    } else if (path === "/reader.css") {
      send(response, 200, "text/css; charset=utf-8", stylesheet);
    } else if (path === "/reader.js") {
      send(response, 200, "text/javascript; charset=utf-8", script);
    } else if (path === "/side-panel.js") {
      send(response, 200, "text/javascript; charset=utf-8", sidePanelScript);
    } else if (path === "/registers-seen.js") {
      send(response, 200, "text/javascript; charset=utf-8", registersSeenScript);
    } else if (path === "/theme.js") {
      send(response, 200, "text/javascript; charset=utf-8", themeScript);
    } else {
      send(response, 404, "text/plain; charset=utf-8", "Not found\n");
    }
  };

  // Agent access takes JSON-RPC by POST and keeps no session, so it has no
  // stream to open by GET and none to close by DELETE. A request a web page
  // sends carries that page's origin, and is refused.
  const toAgent = async (request: IncomingMessage, response: ServerResponse) => {
    // The Reader links in agent answers start here. The Host header is safe to
    // use only because fromThisMachine, run before this, allows just this
    // machine's two names for the tool.
    const origin = `http://${request.headers.host}`;
    if (request.headers.origin !== undefined && request.headers.origin !== origin) {
      send(response, 403, "text/plain; charset=utf-8", "Agent access answers only programs on the local machine, not web pages.\n");
      return;
    }
    if (request.method !== "POST") {
      response.writeHead(405, { allow: "POST" }).end();
      return;
    }
    try {
      await answerAgentRequest(request, response, origin);
    } catch (error) {
      console.error(`An agent's request failed: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The tool could not answer this request.\n");
      else response.destroy();
    }
  };

  const showReview = async (response: ServerResponse, named: RecordName) => {
    const review = await readForReview(libraryDir, named);
    if (review.kind === "not found") return send(response, 404, "text/plain; charset=utf-8", "No such amendment record.\n");
    if (review.kind === "problem") return send(response, 409, "text/plain; charset=utf-8", `The amendment record could not be read: ${review.problem}\n`);
    const pages = review.scan.kind === "matches" ? await pagesOf(review.scan.bytes) : 0;
    // Each provision the Library holds, headed as the Reader heads it, so the lawyer knows it by its number and title.
    // And its wording as served now, shown beside the draft's.
    const names = new Map<string, string>();
    const before = new Map<string, Paragraph[]>();
    for (const { operation } of review.operations) {
      const held = operation.operation === "renumber" ? undefined : heldWithIdentity(build, operation.identity);
      if (operation.operation !== "renumber" && held) {
        names.set(operation.identity, `${held.body.provisionWord} ${held.numbered.address.number} ${held.numbered.title}`);
        // Only beside wording in the language served: an English change is not compared with the Spanish.
        if (operation.language === held.body.baseText.language) before.set(operation.identity, held.numbered.text);
      }
    }
    // The tool's own OCR of the scan, beside each draft wording in the scan's language: for comparison only, never stored or served
    // (issue #191, 2c). It is read in the background: the page, and its approval form, never wait for it.
    const language = scanLanguageOf(review);
    const reading = review.scan.kind === "matches" && language !== undefined ? scanReadings.begin(review.scan.bytes, review.record.scan.sha256, language) : undefined;
    let ocrProblem: string | undefined;
    if (reading?.kind === "cannot") ocrProblem = reading.problem;
    else if (reading?.kind === "read") {
      for (const under of review.operations) {
        const { operation } = under;
        if (operation.operation === "renumber" || operation.language !== language) continue;
        const passage = passageMatching(reading.text, operation.wording.flatMap((p) => p.words.split(/\s+/)));
        if (passage === undefined) ocrProblem = "The scan is too long to find each change's passage in it, so the tool's reading is not shown.";
        else under.second = { transcribedBy: "read by the tool's OCR", wording: [{ depth: 0, words: passage.join(" ") }] };
      }
    }
    send(response, 200, "text/html; charset=utf-8", renderReviewPage(review, pages, registers, masthead, standingOf(review, await bodyAsServed(libraryDir, build, review.shortName)), names, before, reading?.kind === "reading" ? { reading: true } : ocrProblem === undefined ? undefined : { problem: ocrProblem }));
  };

  // Whether the tool's reading of a record's scan is still running (202) or has ended (200), for the review page's script. It starts nothing.
  const showScanReading = async (response: ServerResponse, named: RecordName) => {
    const review = await readForReview(libraryDir, named);
    const language = review.kind === "review" ? scanLanguageOf(review) : undefined;
    const state = review.kind === "review" && language !== undefined ? scanReadings.stateOf(review.record.scan.sha256, language) : undefined;
    if (state === undefined) return send(response, 404, "text/plain; charset=utf-8", "No reading of that scan is held. Open the review page again.\n");
    send(response, state.kind === "reading" ? 202 : 200, "text/plain; charset=utf-8", `${state.kind}\n`);
  };

  // The review page for a definition runs the trial build each time it is opened, and writes nothing (issue #88).
  // Opening it starts the page check of the base PDF it shows, unless one of those bytes is running or finished (issue #89).
  const showDefinitionReview = async (response: ServerResponse, shortName: string) => {
    const read = await readForDefinitionReview(libraryDir, shortName);
    if (read.kind === "not offered") return send(response, 404, "text/plain; charset=utf-8", "No definition of that body of law is offered for review.\n");
    const baseText = read.review.baseText;
    let pageCheck: PageCheckOnPage = { kind: "none", why: "The page check runs once the base PDF's signature verifies." };
    if (baseText?.isPdf) {
      const pdf = await verifiedBasePdf(libraryDir, shortName, baseText.sha256);
      if (pdf.kind === "none") pageCheck = { kind: "none", why: `The page check cannot read the base PDF. ${pdf.why}` };
      else {
        await pageChecks.open(shortName, { file: baseText.file, sha256: baseText.sha256, bytes: pdf.bytes, language: baseText.language });
        // Which pages are set aside whole is asked of the definition the trial build read now: the check outlives a change to it (issue #195).
        const state = pageChecks.stateOf(shortName, baseText.sha256, pagesSetAsideWhole(read.review.trial.report?.setAside ?? []));
        // Another opening of the page may have started the check of a newer base PDF meanwhile.
        pageCheck = state ? { kind: "state", state } : { kind: "none", why: "The base PDF changed while this page was being opened. Open the review page again." };
      }
    }
    send(response, 200, "text/html; charset=utf-8", renderDefinitionReviewPage(read.review, pageCheck, registers, masthead, bodyStanding(await bodyAsServed(libraryDir, build, shortName))));
  };

  // The page check's section alone, for the review page's script to follow it while it runs. It starts nothing, and runs no
  // trial build, so a finished check is shown with no page set aside whole: the script opens the whole page again then.
  const showPageCheckProgress = async (response: ServerResponse, shortName: string, sha256: string) => {
    const state = pageChecks.stateOf(shortName, sha256, []);
    if (!state) return send(response, 404, "text/plain; charset=utf-8", "No page check of that base PDF is held. Open the review page again.\n");
    send(response, 200, "text/html; charset=utf-8", renderPageCheck(shortName, { sha256, isPdf: true }, { kind: "state", state }));
  };

  // A page of the base PDF the review page showed, only from bytes with the fingerprint it showed, which the lawyer signed or is about to.
  const showBasePdfPage = async (response: ServerResponse, shortName: string, sha256: string, page: number) => {
    const read = await basePdfPage(libraryDir, shortName, sha256, page);
    if (read.kind === "none") return send(response, 404, "text/plain; charset=utf-8", `No page is shown. ${read.why}\n`);
    send(response, 200, "image/png", await renderPdfPage(read.bytes, page));
  };

  // A kept copy is served only while a pinned case or a pending suggestion names it, and only while it still has the
  // fingerprint it was kept under. It may be shown inside the Reader's own page, beside its provision, and nowhere else.
  const showKeptCopy = async (response: ServerResponse, sha256: string) => {
    // The suggestions and additions files may have been changed since they were last read, by another copy of the
    // tool or by hand: a case pinned through another copy keeps its copy served here too (#77).
    await suggestions.refresh();
    await additions.refresh();
    if (!keptFingerprints().includes(sha256)) return send(response, 404, "text/plain; charset=utf-8", "No pinned case or suggestion keeps that copy.\n");
    const kept = await additions.keptCopies.read(sha256);
    await additions.keptCopies.check([sha256]);
    if (kept.state !== "matches") {
      if (kept.state === "missing") return send(response, 404, "text/plain; charset=utf-8", "The kept copy is missing from the additions folder. Restore it from git.\n");
      if (kept.state === "unreadable") return send(response, 500, "text/plain; charset=utf-8", "The kept copy could not be read. Restore it from git.\n");
      return send(
        response,
        409,
        "text/plain; charset=utf-8",
        "The kept copy no longer matches the fingerprint recorded when it was fetched, so it is not shown: it may not be the copy you saw. Restore it from git.\n",
      );
    }
    send(response, 200, "application/pdf", kept.bytes, { frameAncestors: "'self'", disposition: `inline; filename="${sha256}.pdf"` });
  };

  // A scan's page is rendered only from bytes that have the fingerprint the record names. Nothing rendered is stored.
  const showScanPage = async (response: ServerResponse, named: RecordName, page: number) => {
    const review = await readForReview(libraryDir, named);
    if (review.kind !== "review" || review.scan.kind !== "matches" || page > (await pagesOf(review.scan.bytes))) {
      return send(response, 404, "text/plain; charset=utf-8", "No such page of the scan.\n");
    }
    send(response, 200, "image/png", await renderPdfPage(review.scan.bytes, page));
  };

  /**
   * Marks a page the page check flagged as compared, or as not matching with
   * the lawyer's note, or withdraws that, for the base PDF the review page
   * showed (issues #89, #195); or keeps the marks made before the tool last
   * started. Returns the lawyer to that page on the review page.
   */
  const markPage = async (request: IncomingMessage, response: ServerResponse, shortName: string, mark: PageMark) => {
    try {
      const form = await readerFormOf(request, response, { what: "mark", from: "the review page's form", nothing: "No page was marked." }, (status, message) => send(response, status, "text/plain; charset=utf-8", `${message}\n`));
      if (form === undefined) return;
      if (mark === "keep-earlier") {
        // The marks read back from the file count only from this press, made by the lawyer in this run of the tool.
        const kept = pageChecks.keepEarlier(shortName, form.get("pdf") ?? "");
        if (kept.kind === "refused") return send(response, 409, "text/plain; charset=utf-8", `${kept.why} No page was marked.\n`);
        return response.writeHead(303, { location: `${definitionReviewPathOf(shortName)}#page-check`, "cache-control": "no-store" }).end();
      }
      const page = Number(form.get("page") ?? "");
      const pdf = form.get("pdf") ?? "";
      const outcome = !Number.isInteger(page)
        ? { kind: "refused" as const, why: "The form named no page." }
        : mark === "compared"
          ? await pageChecks.markCompared(shortName, pdf, page)
          : mark === "mismatched"
            ? await pageChecks.markMismatched(shortName, pdf, page, (form.get("note") ?? "").trim())
            : await pageChecks.withdrawMismatch(shortName, pdf, page);
      if (outcome.kind === "refused") return send(response, 409, "text/plain; charset=utf-8", `${outcome.why} No page was marked.\n`);
      response.writeHead(303, { location: `${definitionReviewPathOf(shortName)}#${flaggedPageAnchorOf(page)}`, "cache-control": "no-store" }).end();
    } catch (error) {
      console.error(`Marking a page of ${shortName} failed: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The page could not be marked.\n");
      else response.destroy();
    }
  };

  /**
   * Signs a body of law's amendment register from its definition's review
   * page (issue #90), with the definition's fingerprint in it as a record of
   * that day (ADR 0009). It is signed only over the base text and register the page showed,
   * once the page check of that base PDF has finished with every flagged page
   * compared, and the trial build of those bytes passed. A base PDF with no
   * signature yet is signed first, by that fingerprint, with the same
   * passphrase entry (issue #192); if the register then cannot be signed, the
   * PDF's signature stays and the answer says so. The passphrase is held
   * in memory for this one request and is never written down, logged or put
   * into an answer. The Library is then built again, and the answer says where
   * the body of law stands in the new build (issue #191, 2a).
   */
  const signOnReviewPage = async (request: IncomingMessage, response: ServerResponse, shortName: string) => {
    const refuse = (status: number, message: string) => send(response, status, "text/html; charset=utf-8", renderSigningAnswer(shortName, { signed: false, message: `${message} Nothing was signed.` }, registers, masthead));
    try {
      const form = await readerFormOf(request, response, { what: "signing", from: "the review page's form", nothing: "Nothing was signed." }, (status, message) => send(response, status, "text/html; charset=utf-8", renderSigningAnswer(shortName, { signed: false, message }, registers, masthead)));
      if (form === undefined) return;
      const shown = { baseText: form.get("pdf") ?? "", register: form.get("register") ?? "" };
      // A page check held for the base PDF shown is asked first, as it answers at once; the trial build takes longer. Until
      // that build says which pages are set aside whole, every page is taken as one, so only what no definition changes refuses here.
      const checkHeld = pageChecks.stateOf(shortName, shown.baseText, []) !== undefined;
      const early = checkHeld ? pageChecks.refusalToSign(shortName, shown.baseText, [{ rule: "", first: 1, last: Number.MAX_SAFE_INTEGER }]) : undefined;
      if (early !== undefined) return refuse(409, early);
      const read = await registerToSignFromReview(libraryDir, shortName, shown);
      if (read.kind === "not offered") return send(response, 404, "text/plain; charset=utf-8", "No definition of that body of law is offered for review. Nothing was signed.\n");
      if (read.kind === "refused") return refuse(409, read.why);
      // A base text that is not a PDF has no pages to check.
      // The pages set aside whole are those of the trial build run for this signing, never of the page as it was shown.
      // The last check of the page check, and the signing, take their turn with the marks of that PDF: a "does not match"
      // pressed meanwhile waits for the signing to end, and one pressed before it is seen here (issue #195).
      const signNow = async () => {
        const passphrase = form.get("passphrase") ?? "";
        if (passphrase === "") return refuse(400, "No passphrase was typed.");
        // A base PDF not signed yet is signed first, by the fingerprint the page showed and the trial build read again (issue #192).
        let pdfSignature: string | undefined;
        if (read.unsignedPdf !== undefined) {
          // The bytes are read once more just before signing, as "Sign as received" does, so a PDF changed since the trial build is not signed.
          if (sha256Of(await readFile(read.unsignedPdf)) !== shown.baseText) return refuse(409, "The base PDF has changed since the review page showed it. Open the review page again and review it before signing.");
          const pdf = await signBaseText(libraryDir, read.unsignedPdf, shown.baseText, passphrase);
          if (pdf.kind === "refused") return refuse(403, pdf.reason);
          pdfSignature = relative(libraryDir, pdf.path);
        }
        let outcome: Awaited<ReturnType<typeof signRegister>>;
        try {
          outcome = await signRegister(libraryDir, read.register, passphrase);
        } catch (error) {
          if (pdfSignature === undefined) throw error;
          console.error(`Signing the register of ${shortName} failed: ${error instanceof Error ? error.message : error}`);
          outcome = { kind: "refused", reason: "Its file could not be written." };
        }
        if (outcome.kind === "refused") {
          if (pdfSignature === undefined) return refuse(403, outcome.reason);
          // The PDF's signature stays, and the review page then offers the register's signing alone.
          const rebuilt = await rebuild();
          const message = `The base PDF is signed, but the amendment register could not be signed, so nothing of it is served yet. ${outcome.reason} The PDF's signature stays: open the review page again to sign the register alone.`;
          return send(response, 500, "text/html; charset=utf-8", renderSigningAnswer(shortName, { signed: false, message, details: [pdfSignature] }, rebuilt ? registersOf(rebuilt) : registers, rebuilt ? mastheadOf(rebuilt, undefined, "all") : masthead));
        }
        const title = masthead.bodies.find((b) => b.shortName === shortName)?.title ?? shortName;
        const signed = pdfSignature === undefined
          ? `Signed amendment register no. ${read.register.number} of ${title}.`
          : `Signed the base PDF and amendment register no. ${read.register.number} of ${title}.`;
        const files = [...(pdfSignature === undefined ? [] : [pdfSignature]), relative(libraryDir, outcome.path)];
        const rebuilt = await rebuild();
        if (!rebuilt) return send(response, 200, "text/html; charset=utf-8", renderSigningAnswer(shortName, { signed: true, message: `${signed} ${NOT_BUILT}`, details: files }, registers, masthead));
        const standing = bodyStanding(await bodyAsServed(libraryDir, rebuilt, shortName));
        const message = `${signed} The Library was built again: ${standing.state}. ${standing.says}`;
        send(response, 200, "text/html; charset=utf-8", renderSigningAnswer(shortName, { signed: true, message, details: [...files, ...standing.details] }, registersOf(rebuilt), mastheadOf(rebuilt, undefined, "all")));
      };
      if (!read.isPdf) return await signNow();
      const blocked = await pageChecks.signWhenClear(shortName, shown.baseText, read.setAsideWhole, signNow);
      if (blocked !== undefined) return refuse(409, blocked);
    } catch (error) {
      // The message names what failed, never what was sent.
      console.error(`Signing the register of ${shortName} failed: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The register could not be signed. Nothing was signed.\n");
      else response.destroy();
    }
  };

  /**
   * Approves every operation in a record, as the review page showed it, with
   * the passphrase typed there. The passphrase is held in memory for this one
   * request and is never written down, logged or put into an answer.
   */
  const approve = async (request: IncomingMessage, response: ServerResponse, named: RecordName) => {
    const refuse = (status: number, message: string, law?: string) =>
      send(response, status, "text/html; charset=utf-8", renderApprovalAnswer({ ...named, law }, { approved: false, message }, registers, masthead));
    try {
      const body = await readerFormOf(request, response, { what: "approval", from: "the review page's form", nothing: "Nothing was approved." }, refuse);
      if (body === undefined) return;
      if (!isShortName(named.shortName) || !isShortName(named.name)) return send(response, 404, "text/plain; charset=utf-8", "No such amendment record.\n");
      const review = await readForReview(libraryDir, named);
      if (review.kind === "not found") return send(response, 404, "text/plain; charset=utf-8", "No such amendment record.\n");
      if (review.kind === "problem") return refuse(409, `The amendment record could not be read: ${review.problem} Nothing was approved.`);
      const law = review.record.law;
      if (review.scan.kind !== "matches") return refuse(409, `The scan beside the record is not the one it names, so its wording cannot be approved against it. Nothing was approved.`, law);
      // What the lawyer read is what is signed: a record changed since the page was shown is not approved.
      const shown = body.getAll("fingerprint");
      const current = review.operations.map((o) => o.fingerprint);
      if (current.length === 0 || shown.length !== current.length || shown.some((f, i) => f !== current[i])) {
        return refuse(409, `The record has changed since the review page showed it. Read it again before approving. Nothing was approved.`, law);
      }
      const passphrase = body.get("passphrase") ?? "";
      if (passphrase === "") return refuse(400, "No passphrase was typed. Nothing was approved.", law);
      const outcome = await approveRecord(libraryDir, review.path, review.record, passphrase);
      if (outcome.kind === "refused") return refuse(403, `${outcome.reason} Nothing was approved.`, law);
      const approved = `Approved ${law}.`;
      const details = [relative(libraryDir, outcome.path)];
      const answerWith = (message: string, rebuilt: LibraryBuild) =>
        send(response, 200, "text/html; charset=utf-8", renderApprovalAnswer({ ...named, law }, { approved: true, message, details }, registersOf(rebuilt), mastheadOf(rebuilt, undefined, "all")));
      const rebuilt = await rebuild();
      if (!rebuilt) return answerWith(`${approved} ${NOT_BUILT}`, build);
      // Where the law stands in the new build, by the one calculation the Review pages use.
      const now = await readForReview(libraryDir, named);
      if (now.kind !== "review") return answerWith(`${approved} The Library was built again, but the record can no longer be read: open the review page.`, rebuilt);
      const standing = standingOf(now, await bodyAsServed(libraryDir, rebuilt, named.shortName));
      details.push(...standing.details);
      answerWith(`${approved} The Library was built again: ${standing.state}. ${standing.says}`, rebuilt);
    } catch (error) {
      // The message names what failed, never what was sent.
      console.error(`Approving ${named.shortName}/${named.name} failed: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The approval could not be made. Nothing was approved.\n");
      else response.destroy();
    }
  };

  /**
   * Makes one change to the lawyer's additions, from a form on a card: adds,
   * edits or removes an also-read link or a note, or records that the lawyer compared a
   * provision with its page today. A change that is made returns the lawyer
   * to the card; one that is refused says why, and changes nothing.
   */
  const writeAddition = async (request: IncomingMessage, response: ServerResponse, what: string) => {
    let draft: string | undefined;
    const refuse = (status: number, message: string, back?: Held) =>
      send(response, status, "text/html; charset=utf-8", renderAdditionAnswer(message, cardAt(back), registers, masthead, draft));
    try {
      const form = await readerFormOf(request, response, { what: "change", from: "a form on the Reader's page", nothing: "Nothing was changed." }, refuse);
      if (form === undefined) return;
      if (what === "note/add" || what === "note/edit") draft = form.get("text") ?? undefined;
      const from = heldWithIdentity(build, form.get(what.startsWith("also-read/") ? "from" : "identity") ?? "");
      if (!from) return refuse(404, "The provision the form was on is not in the Library. Nothing was changed.");
      const fromBody = from.body.shortName;
      const fromIdentity = formatIdentity(from.numbered.identity);
      if (what === "pinned/add") return await pinCase(response, form, from, refuse);
      let change: Change;
      if (what === "reading/dismiss") {
        // Only an item shown on this provision's card is dismissed from it; the file names what it was.
        const fingerprint = form.get("fingerprint") ?? "";
        const { concepts, impliedMeanings } = inferredOn(from.body, from.numbered, () => false);
        const concept = concepts.find((c) => c.fingerprint === fingerprint);
        const meaning = impliedMeanings.find((m) => m.fingerprint === fingerprint);
        // A governed term is on it when its words use it or it governs it, as the lawyer is shown them.
        const shown = withoutDismissed(from.body, (f) => additions.isDismissed(fromBody, f));
        const governed = [...governedTermsUsedIn(shown, from.numbered), ...mentionsOf(shown, from.numbered).map((m) => m.term)].find((g) => g.fingerprint === fingerprint);
        const item = concept ? `the concept "${concept.name}"` : meaning ? `the implied meaning of "${meaning.words}"` : governed ? `the governed term "${governed.term}"` : undefined;
        if (item === undefined) return refuse(404, "The agent's reading has no such item on this provision. Nothing was changed.", from);
        change = await additions.dismiss(fromBody, { fingerprint, what: `${item}, shown on ${formatAddress(from.numbered.address)}`, on: today() });
      } else if (what === "also-read/add") {
        // A number is read as the page that sent it read it. A page shown before a renumbering could
        // otherwise give the link to the provision that has taken over the number since.
        if (form.get("numbering") !== numbering) {
          return refuse(409, "The Library's numbering has changed since this page showed it: a law renumbered provisions. Read the page again and add the link from there. Nothing was changed.", from);
        }
        const to = targetNamed(build, from, form.get("to") ?? "");
        if (typeof to === "string") return refuse(404, to, from);
        change = await additions.addAlsoRead(fromBody, {
          from: { identity: fromIdentity, addressAtTheTime: formatAddress(from.numbered.address) },
          to: { identity: formatIdentity(to.numbered.identity), addressAtTheTime: formatAddress(to.numbered.address) },
          reason: form.get("reason") ?? "",
        });
      } else if (what === "also-read/edit") {
        change = await additions.editAlsoRead(fromBody, fromIdentity, form.get("to") ?? "", form.get("reason") ?? "");
      } else if (what === "also-read/remove") {
        change = await removeAlsoRead(fromBody, fromIdentity, form.get("to") ?? "");
      } else if (what === "note/add") {
        change = await additions.addNote(fromBody, { identity: fromIdentity, addressAtTheTime: formatAddress(from.numbered.address), text: form.get("text") ?? "" });
      } else if (what === "note/edit") {
        change = await additions.editNote(fromBody, fromIdentity, form.get("seen") ?? "", form.get("text") ?? "");
      } else if (what === "note/remove") {
        change = await additions.removeNote(fromBody, fromIdentity, form.get("seen") ?? "");
      } else {
        // The record names the words compared, so it never passes for a comparison of words that replace them.
        const status = statusOf(build, watch, additions, from.body, from.numbered);
        if (!status) return refuse(409, "The provision's text is not served, so there is nothing to compare. Nothing was changed.", from);
        // The words the lawyer compared are the ones the page showed. A page shown before the tool was started
        // again with other words cannot record a comparison of the words served now.
        if (form.get("wordingFingerprint") !== status.wordingFingerprint) {
          return refuse(409, "The words have changed since this page showed them. Read them again before recording a comparison. Nothing was changed.", from);
        }
        change = await additions.recordComparison(fromBody, {
          identity: fromIdentity,
          addressAtTheTime: formatAddress(from.numbered.address),
          on: today(),
          wordingFingerprint: status.wordingFingerprint,
        });
      }
      if (change.kind === "refused") return refuse(change.status, change.reason, from);
      response.writeHead(303, { location: cardAt(from), "cache-control": "no-store" }).end();
    } catch (error) {
      // The message names what failed, never what was sent.
      console.error(`Changing an addition (${what}) failed: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The change could not be made.\n");
      else response.destroy();
    }
  };

  /**
   * Pins a case to a provision. The details are checked first, so a link to
   * any other site is refused before anything is fetched. Then the opinion's
   * PDF is fetched, at this click, from the Judiciary's link if there is one
   * and otherwise from the CourtListener link, and kept. If it cannot be
   * fetched, the case is kept with its links only, and the card says why.
   */
  const pinCase = async (response: ServerResponse, form: URLSearchParams, on: Held, refuse: (status: number, message: string, back?: Held) => void) => {
    const details = caseDetailsOf((name) => form.get(name));
    if (typeof details === "string") return refuse(400, `${details} Nothing was changed.`, on);
    const identity = formatIdentity(on.numbered.identity);
    const address = formatAddress(on.numbered.address);
    // Checked again when the case is written; checked here so nothing is fetched for a case that is already pinned.
    if (additions.pinnedTo(identity).some(samePinnedCase(identity, details.citation))) return refuse(409, `${details.citation} is already pinned to ${address}. Nothing was changed.`, on);
    const link = details.judiciary ?? details.courtListener ?? "";
    const fetched = await fetchOpinion(link, options.opinionStandIn);
    const pinned: PinnedCase = { identity, addressAtTheTime: address, ...details, pinnedOn: today(), keptCopy: null };
    // The kept copy names the address its bytes came from, which a site may have moved from the link given; the link stays the case's own.
    if (fetched.kind === "fetched") pinned.keptCopy = { from: fetched.from, fetchedOn: today(), sha256: await additions.keptCopies.keep(fetched.bytes) };
    else pinned.noCopyBecause = fetched.reason;
    const change = await additions.addPinnedCase(on.body.shortName, pinned);
    // A copy kept for a pin that is then refused stays where it is. Copies are named by their fingerprint, so another
    // pinned case, perhaps written by another copy of the tool, may keep the same file; it is served only while one does.
    if (change.kind === "refused") return refuse(change.status, change.reason, on);
    response.writeHead(303, { location: cardAt(on, pinned.keptCopy ? [["shown", pinned.keptCopy.sha256]] : []), "cache-control": "no-store" }).end();
  };

  /**
   * Opens a suggested case (issue #71), from the button in its tray: fetches
   * the opinion's PDF from the suggestion's link, at this click, keeps it, and
   * returns the lawyer to the card with the copy shown beside the provision. A
   * suggestion whose copy is already kept is shown again, and nothing is
   * fetched. The suggestions file is read again first, and its link's site
   * was checked when it was read; fetchOpinion checks the site once more
   * before anything is sent. If the PDF cannot be fetched, the answer and the
   * tray say why, and that the suggestion cannot be accepted unseen.
   */
  const openSuggestion = async (request: IncomingMessage, response: ServerResponse) => {
    const refuse = (status: number, message: string, back?: Held) => send(response, status, "text/html; charset=utf-8", renderSuggestionAnswer(message, cardAt(back), registers, masthead));
    try {
      const form = await readerFormOf(request, response, { what: "request", from: "a form on the Reader's page", nothing: "Nothing was fetched." }, refuse);
      if (form === undefined) return;
      const on = heldWithIdentity(build, form.get("identity") ?? "");
      if (!on) return refuse(404, "The provision the suggestion was on is not in the Library. Nothing was fetched.");
      const identity = formatIdentity(on.numbered.identity);
      const shownAt = (sha256: string) => response.writeHead(303, { location: cardAt(on, [["shown", sha256]]), "cache-control": "no-store" }).end();
      // Another copy of the tool, or a hand edit, may have changed the suggestion since the page was shown.
      await suggestions.refresh();
      const citation = (form.get("citation") ?? "").trim();
      const suggested = suggestions.pendingCase(identity, citation);
      if (!suggested) return refuse(404, `No suggestion of ${citation} waits on ${formatAddress(on.numbered.address)}. Nothing was fetched.`, on);
      if (suggested.keptCopy) return shownAt(suggested.keptCopy.sha256);
      const fetched = await fetchOpinion(suggested.link, options.opinionStandIn);
      // The kept copy names the address its bytes came from, which a site may have moved from the link; the link stays the agent's.
      // An address longer than any link the tool keeps cannot be recorded, so nothing is kept from it.
      // The PDF is staged, and kept only once the suggestion is recorded as naming it, so a fetch that is
      // not recorded leaves nothing behind in the kept copies.
      let opened: Opened;
      let staged: StagedCopy | undefined;
      if (fetched.kind !== "fetched") opened = { noCopyBecause: fetched.reason };
      else if (!isLine(fetched.from, CASE_LIMITS.link)) opened = { noCopyBecause: `the site sent the tool on to an address longer than ${CASE_LIMITS.link} characters, which it does not keep.` };
      else {
        staged = await additions.keptCopies.stage(fetched.bytes);
        opened = { keptCopy: { from: fetched.from, fetchedOn: today(), sha256: staged.sha256 } };
      }
      let change: Change;
      try {
        // Recorded only if the suggestion still has the link this fetch started from.
        change = await suggestions.recordOpened(on.body.shortName, identity, suggested.citation, suggested.link, opened);
      } catch (error) {
        await staged?.discard();
        throw error;
      }
      // Another copy of the tool may have recorded its own copy first; that one stands, and is the one shown.
      const recorded = change.kind === "made" ? suggestions.pendingCase(identity, suggested.citation)?.keptCopy : undefined;
      if (staged && recorded?.sha256 === staged.sha256) await staged.keep();
      else await staged?.discard();
      if (change.kind === "refused") return refuse(change.status, change.reason, on);
      if (recorded) return shownAt(recorded.sha256);
      const reason = "noCopyBecause" in opened ? opened.noCopyBecause : "the copy kept could not be recorded.";
      return refuse(
        502,
        `The opinion's PDF could not be fetched: ${reason} ${CANNOT_BE_ACCEPTED_UNSEEN} You can try again from its card, dismiss it, or read the opinion elsewhere and pin the case by hand.`,
        on,
      );
    } catch (error) {
      // The message names what failed, never what was sent.
      console.error(`Opening a suggested case failed: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The suggested case could not be opened.\n");
      else response.destroy();
    }
  };

  /**
   * Accepts a suggested case as a pinned case (issue #72), from the form in
   * its tray: the pin-a-case form, filled with the agent's details for the
   * lawyer to correct, and with the note on what the case holds left for the
   * lawyer to write. Nothing is fetched: the pinned case keeps the copy fetched
   * when the suggestion was opened, the one the page showed, checked here
   * again against its fingerprint, and records which agent left the
   * suggestion and when. The suggestions file's lock is taken first and held
   * while the case is pinned under the additions file's lock and the
   * suggestion is marked, so a dismissal cannot slip between them, and
   * whether the suggestion still waits is checked inside it. A run stopped
   * after the pin leaves a suggestion whose case is pinned from it: it counts
   * as accepted, and accepting it again from a page shown before marks it,
   * pinning nothing twice.
   */
  const acceptSuggestion = async (request: IncomingMessage, response: ServerResponse) => {
    const refuse = (status: number, message: string, back?: Held) => send(response, status, "text/html; charset=utf-8", renderSuggestionAnswer(message, cardAt(back), registers, masthead));
    try {
      const form = await readerFormOf(request, response, { what: "request to accept", from: "a form on the Reader's page", nothing: "Nothing was accepted." }, refuse);
      if (form === undefined) return;
      const on = heldWithIdentity(build, form.get("identity") ?? "");
      if (!on) return refuse(404, "The provision the suggestion was on is not in the Library. Nothing was accepted.");
      const shortName = on.body.shortName;
      const identity = formatIdentity(on.numbered.identity);
      const address = formatAddress(on.numbered.address);
      // Another copy of the tool, or a hand edit, may have changed the suggestion since the page was shown.
      await suggestions.refresh();
      const named = (form.get("suggestedCitation") ?? "").trim();
      const suggested = suggestions.undecidedCase(identity, named);
      if (!suggested) return refuse(404, `No suggestion of ${named} waits on ${address}. Nothing was accepted.`, on);
      const keptCopy = suggested.keptCopy;
      if (!keptCopy) return refuse(409, `${CANNOT_BE_ACCEPTED_UNSEEN} Open it from its card first. Nothing was accepted.`, on);
      // The copy the pinned case keeps is the one the page showed, never one put in its place since.
      if (form.get("keptCopy") !== keptCopy.sha256) {
        return refuse(409, `The kept copy of ${suggested.citation} has changed since this page showed it. Read it again before you accept the suggestion. Nothing was accepted.`, on);
      }
      // The details as the lawyer left them in the form, checked as a case pinned by hand is.
      const details = caseDetailsOf((name) => form.get(name));
      if (typeof details === "string") return refuse(400, `${details} Nothing was accepted.`, on);
      // Checked again when the case is written; checked here so the lawyer is told in the same words as for a case pinned by hand.
      // A case already pinned from this very suggestion is the one accepting again completes, and is not a second one.
      const pinnedFromIt = additions.holdsCaseFrom(identity, suggested.agent, suggested.leftAt, keptCopy.sha256);
      if (!pinnedFromIt && additions.pinnedTo(identity).some(samePinnedCase(identity, details.citation))) {
        return refuse(409, `${details.citation} is already pinned to ${address}. Nothing was accepted.`, on);
      }
      // The copy must still be the one the lawyer saw, byte for byte.
      const kept = await additions.keptCopies.read(keptCopy.sha256);
      await additions.keptCopies.check([keptCopy.sha256]);
      // Checked again once both files' locks are held (Additions.pinAcceptedCase); checked here so nothing waits for a lock in vain.
      if (kept.state !== "matches") return refuse(409, notTheCopySeen(kept.state), on);
      const acceptedOn = today();
      const change = await suggestions.acceptCase(shortName, identity, suggested.citation, keptCopy.sha256, acceptedOn, (inFile) =>
        // Built from the suggestion as its file holds it under the lock. Only the agent's name and the moment are
        // carried over: never the agent's line on why the case matters.
        additions.pinAcceptedCase(shortName, {
          identity,
          addressAtTheTime: address,
          ...details,
          pinnedOn: acceptedOn,
          keptCopy,
          suggestedBy: { agent: inFile.agent, leftAt: inFile.leftAt },
        }),
      );
      if (change.kind === "refused") return refuse(change.status, change.reason, on);
      response.writeHead(303, { location: cardAt(on, [["shown", keptCopy.sha256]]), "cache-control": "no-store" }).end();
    } catch (error) {
      // The message names what failed, never what was sent.
      console.error(`Accepting a suggested case failed: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The suggested case could not be accepted.\n");
      else response.destroy();
    }
  };

  /**
   * Dismisses a suggestion, from the button in its card's tray: it stays in
   * the suggestions file, marked as dismissed with today's date, and is not
   * shown again. Refused, changing nothing, unless it comes from the Reader's
   * own pages; agent access has no way to do it.
   */
  const dismissSuggestion = async (request: IncomingMessage, response: ServerResponse) => {
    const refuse = (status: number, message: string, back?: Held) => send(response, status, "text/html; charset=utf-8", renderSuggestionAnswer(message, cardAt(back), registers, masthead));
    try {
      const form = await readerFormOf(request, response, { what: "dismissal", from: "a button on the Reader's page", nothing: "Nothing was changed." }, refuse);
      if (form === undefined) return;
      const on = heldWithIdentity(build, form.get("identity") ?? "");
      if (!on) return refuse(404, "The provision the suggestion was on is not in the Library. Nothing was changed.");
      const change = await suggestions.dismissCase(on.body.shortName, formatIdentity(on.numbered.identity), form.get("citation") ?? "", today());
      if (change.kind === "refused") return refuse(change.status, change.reason, on);
      response.writeHead(303, { location: cardAt(on), "cache-control": "no-store" }).end();
    } catch (error) {
      // The message names what failed, never what was sent.
      console.error(`Dismissing a suggestion failed: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The suggestion could not be dismissed.\n");
      else response.destroy();
    }
  };

  /**
   * Removes one of the lawyer's also-read links. One accepted from an agent's
   * suggestion (issue #73) is removed under the suggestions file's lock, and
   * if an acceptance that stopped half done left its suggestion waiting, the
   * acceptance is written to the suggestions file before the link is
   * removed: once the link is gone, nothing else says it was accepted, and it
   * would come back to the tray. A removal that stops between the two writes
   * leaves the link, and removing it again finishes.
   */
  const removeAlsoRead = async (shortName: string, from: string, to: string): Promise<Change> => {
    if (additions.alsoReadFrom(from).find((link) => link.to.identity === to)?.suggestedBy === undefined) {
      // Refused if the file shows it was accepted from a suggestion after all, by another copy of the tool since this one read it.
      return additions.removeAlsoRead(shortName, from, to, false);
    }
    return suggestions.withAlsoRead(
      shortName,
      from,
      to,
      async (suggested) => {
        if (!suggested || suggested.decision) return { kind: "made" };
        const accepted = await additions.acceptedOn(shortName, from, to, suggested);
        if (typeof accepted === "object") return accepted;
        return accepted === undefined ? { kind: "made" } : { made: "accepted", on: accepted };
      },
      () => additions.removeAlsoRead(shortName, from, to, true),
    );
  };

  /**
   * Accepts or dismisses a suggested also-read link (issue #73), from its
   * tray. Accepting makes the lawyer's own also-read link, with the reason as
   * the lawyer submitted it, the same way as the also-read form does: the
   * Reader's own pages only, and refused when the numbering the page showed
   * has changed since. Dismissing marks it as dismissed. Either is refused,
   * changing nothing, unless it comes from the Reader's own pages; agent
   * access has no way to do either.
   *
   * Both hold the suggestions file's lock from checking that the suggestion
   * still waits to recording the decision, and take the additions file's lock
   * within it, so neither can be decided while the other is half made.
   * Accepting writes the link first, naming the suggestion it came from, then
   * the decision. A suggestion whose link names it counts as accepted: an
   * acceptance that stopped between the two writes leaves it hidden, refuses
   * a dismissal, and is completed by accepting again or by removing the link.
   */
  const decideSuggestedAlsoRead = async (request: IncomingMessage, response: ServerResponse, decision: LinkDecision) => {
    const refuse = (status: number, message: string, back?: Held) => send(response, status, "text/html; charset=utf-8", renderSuggestionAnswer(message, cardAt(back), registers, masthead));
    try {
      const form = await readerFormOf(request, response, { what: decision.called, from: "a button on the Reader's page", nothing: "Nothing was changed." }, refuse);
      if (form === undefined) return;
      const from = heldWithIdentity(build, form.get("from") ?? "");
      if (!from) return refuse(404, "The provision the suggestion was on is not in the Library. Nothing was changed.");
      const fromIdentity = formatIdentity(from.numbered.identity);
      const toIdentity = form.get("to") ?? "";
      let change: Change;
      if (decision.made === "accepted") {
        // As for the also-read form: a page shown before a renumbering makes no link from what it showed.
        if (form.get("numbering") !== numbering) {
          return refuse(409, "The Library's numbering has changed since this page showed it: a law renumbered provisions. Read the page again and accept the link from there. Nothing was changed.", from);
        }
        const to = heldWithIdentity(build, toIdentity);
        if (!to) return refuse(404, "The provision the suggested link leads to is not in the Library. Nothing was changed.", from);
        const toAddress = formatAddress(to.numbered.address);
        change = await suggestions.withAlsoRead(from.body.shortName, fromIdentity, toIdentity, async (suggested) => {
          if (!suggested || suggested.decision) return noLongerWaiting(suggested);
          const added = await additions.addAlsoRead(from.body.shortName, {
            from: { identity: fromIdentity, addressAtTheTime: formatAddress(from.numbered.address) },
            to: { identity: toIdentity, addressAtTheTime: toAddress },
            reason: form.get("reason") ?? "",
            suggestedBy: { agent: suggested.agent, leftAt: suggested.leftAt, acceptedOn: today() },
          });
          if (added.kind === "refused") return added;
          // A link an acceptance that stopped half done wrote keeps the day it was accepted.
          const kept = additions.alsoReadFrom(fromIdentity).find((link) => link.to.identity === toIdentity);
          return { made: "accepted", on: kept?.suggestedBy?.acceptedOn ?? today() };
        });
      } else {
        change = await suggestions.withAlsoRead(from.body.shortName, fromIdentity, toIdentity, async (suggested) => {
          if (!suggested || suggested.decision) return noLongerWaiting(suggested);
          const accepted = await additions.acceptedOn(from.body.shortName, fromIdentity, toIdentity, suggested);
          if (typeof accepted === "object") return accepted;
          if (accepted !== undefined) return noLongerWaiting({ decision: { made: "accepted", on: accepted } });
          return { made: "dismissed", on: today() };
        });
      }
      if (change.kind === "refused") return refuse(change.status, change.reason, from);
      response.writeHead(303, { location: cardAt(from), "cache-control": "no-store" }).end();
    } catch (error) {
      // The message names what failed, never what was sent.
      console.error(`Deciding on a suggested also-read link (${decision.called}) failed: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The suggestion could not be decided on.\n");
      else response.destroy();
    }
  };

  /**
   * Makes one change to a body of law's watch file from a button in the Review
   * inbox (issue #191, 1d), as the lawyer would by hand: follows or dismisses a
   * notice, clears the notices of laws already in the amendment register, or
   * says a bill with no readable stage is still in the legislature. It writes
   * the watch file and nothing else, and returns the lawyer to Review.
   */
  const editWatch = async (request: IncomingMessage, response: ServerResponse, what: string) => {
    const refuse = (status: number, message: string) => send(response, status, "text/html; charset=utf-8", renderInboxAnswer(message, registers, masthead));
    try {
      const form = await readerFormOf(request, response, { what: "change", from: "a button on the Review page", nothing: "Nothing was changed." }, refuse);
      if (form === undefined) return;
      const shortName = form.get("in") ?? "";
      const body = build.library.bodiesOfLaw.find((b) => b.shortName === shortName);
      if (!body) return refuse(404, "The Library holds no such body of law. Nothing was changed.");
      let edit: WatchEdit;
      if (what === "dismiss") edit = dismissNotice(form.get("page") ?? "");
      else if (what === "in-the-legislature") edit = stillInTheLegislature(form.get("bill") ?? "");
      else if (what === "clear-entered") {
        const verdict = await checkRegister(await readVerificationKey(libraryDir), libraryDir, shortName);
        edit = clearEnteredNotices(new Set(verdict.kind === "verified" ? verdict.register.laws.map((l) => l.law) : []));
      } else {
        // Each provision named as the lawyer types it in the Go to box, and only a provision of this body of law.
        const touches: { identity: string; addressAtTheTime: string }[] = [];
        for (const typed of (form.get("touches") ?? "").split(/[,;]/).map((t) => t.trim()).filter((t) => t !== "")) {
          const found = jumpTarget(build.library, typed, body);
          if (found.kind !== "found" || found.found.body !== body || !body.provisions.includes(found.found.numbered)) {
            return refuse(400, `${typed} is not a provision of ${body.title}. Nothing was changed.`);
          }
          touches.push({ identity: formatIdentity(found.found.numbered.identity), addressAtTheTime: formatAddress(found.found.numbered.address) });
        }
        edit = followNotice(form.get("page") ?? "", touches);
      }
      const refused = await amendmentWatch.edit(shortName, edit);
      if (refused !== undefined) return refuse(409, `${refused} Nothing was changed.`);
      response.writeHead(303, { location: "/review", "cache-control": "no-store" }).end();
    } catch (error) {
      console.error(`Changing the watch file (${what}) failed: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The watch file could not be changed. Nothing was changed.\n");
      else response.destroy();
    }
  };

  /**
   * Signs a new PDF in sources/ as received, from the Review inbox (issue #191, 1e), before any definition of its body of law exists: the
   * same passphrase, the same signed record beside the PDF, as the terminal's
   * sign command. Only the bytes with the fingerprint the page showed are
   * signed, and only a PDF with no signature yet. The passphrase is held in
   * memory for this one request and is never written down, logged or put into
   * an answer.
   */
  const signReceived = async (request: IncomingMessage, response: ServerResponse) => {
    const refuse = (status: number, message: string) => send(response, status, "text/html; charset=utf-8", renderInboxAnswer(message, registers, masthead));
    try {
      const form = await readerFormOf(request, response, { what: "signing", from: "the Review page's form", nothing: "Nothing was signed." }, refuse);
      if (form === undefined) return;
      const file = receivedPdfOf(libraryDir, form.get("file") ?? "");
      if (file === undefined) return refuse(404, "No such PDF waits to be signed. Nothing was signed.");
      // Intake only: a PDF the lawyer put in by hand. One an agent has prepared a body of law from is signed on its review page (issue #192).
      if (await isPrepared(libraryDir, file.split("/")[1])) {
        return refuse(409, "A definition of this body of law already exists, so this PDF is not signed as received here. The PDF its definition names is signed on that body of law's review page, with its amendment register, by one passphrase entry. Nothing was signed.");
      }
      const path = join(libraryDir, file);
      let bytes: Buffer;
      try {
        bytes = await readFile(path);
      } catch {
        return refuse(404, "The PDF could not be read. Nothing was signed.");
      }
      if (sha256Of(bytes) !== form.get("pdf")) return refuse(409, "The PDF has changed since the Review page showed it. Open the Review page again and compare its fingerprint. Nothing was signed.");
      if (await exists(signatureFileOf(path))) return refuse(409, "The PDF is already signed. Nothing was signed.");
      const passphrase = form.get("passphrase") ?? "";
      if (passphrase === "") return refuse(400, "No passphrase was typed. Nothing was signed.");
      const outcome = await signBaseText(libraryDir, path, sha256Of(bytes), passphrase);
      if (outcome.kind === "refused") return refuse(403, `${outcome.reason} Nothing was signed.`);
      // The check the build makes, made at once, so a signature that would not be accepted is never reported as made.
      const verdict = await checkSignedBaseText(await readVerificationKey(libraryDir), path, bytes);
      if (verdict.kind === "problem") return refuse(500, verdict.problem);
      // The Review page it returns to shows the Library built again with it.
      await rebuild();
      response.writeHead(303, { location: "/review", "cache-control": "no-store" }).end();
    } catch (error) {
      // The message names what failed, never what was sent.
      console.error(`Signing a PDF as received failed: ${error instanceof Error ? error.message : error}`);
      if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The PDF could not be signed. Nothing was signed.\n");
      else response.destroy();
    }
  };

  /**
   * Runs the amendment watch at the lawyer's "check now", and returns them to
   * the Reader once it has ended, where the outcome is shown. It writes the
   * watch's files, so it is refused unless it comes from the Reader's own pages.
   */
  const checkNow = async (request: IncomingMessage, response: ServerResponse) => {
    request.resume();
    if (!fromTheReader(request)) {
      return send(response, 403, "text/plain; charset=utf-8", "Writing is refused unless it comes from the Reader's own pages. The legislature's record was not checked.\n");
    }
    const alreadyRunning = amendmentWatch.isRunning;
    const checked = amendmentWatch.checkNow();
    // Said in the terminal, since the lawyer waits longer: the check running may have read the legislature before the press.
    if (alreadyRunning) console.log("Check now: the amendment watch is already checking, so another check starts as soon as that one ends.");
    await checked;
    response.writeHead(303, { location: "/", "cache-control": "no-store" }).end();
  };

  // A number held once goes straight to its card. Any other answer is a page
  // that says what was found, and never sends the lawyer to a near guess.
  const jump = (response: ServerResponse, typed: string, reading: string | undefined) => {
    // A number is looked for in the body of law being read: the one the jump box names, or the first held.
    if (reading !== undefined && !holdsBody(build, reading)) return send(response, 404, "text/html; charset=utf-8", renderNoSuchBody(build, reading));
    // A body of law whose text is set aside is never stood in for by another: the answer says why it serves none.
    const shortName = reading ?? first;
    const body = build.library.bodiesOfLaw.find((b) => b.shortName === shortName);
    if (!body) return send(response, 404, "text/html; charset=utf-8", renderNotServedAnswer(build, "Jump", shortName));
    const jumped: Jump = jumpTarget(build.library, typed, body);
    if (jumped.kind === "no such body" && notServedReason(build, jumped.shortName) !== undefined) {
      return send(response, 404, "text/html; charset=utf-8", renderNotServedAnswer(build, "Jump", jumped.shortName));
    }
    if (jumped.kind === "found") {
      const { numbered } = jumped.found;
      response.writeHead(303, { location: openingAt(build, { address: formatAddress(numbered.address) }, numbered.address) }).end();
    } else {
      send(response, 404, "text/html; charset=utf-8", renderJumpAnswer(build, jumped, reading ?? first));
    }
  };

  return answer;
}

/**
 * Opens the provision a link names: the Reader's page, at its card. A link
 * made by the tool names the identity, which a renumbering never changes, so
 * it still opens the same provision, with a notice of its former number. A
 * link that gives only an address opens today's provision with it, and says
 * so when the number once belonged to another provision (ADR 0003).
 */
function openProvision(build: LibraryBuild, query: URLSearchParams, response: ServerResponse) {
  const link = linkOf(query);
  if (link.identity === undefined && link.address === undefined) {
    send(response, 400, "text/plain; charset=utf-8", "A link to a provision must name its identity or its address.\n");
    return;
  }
  const held = link.identity !== undefined ? heldWithIdentity(build, link.identity) : link.address !== undefined ? heldAt(build, link.address) : undefined;
  // A number no provision holds today, which one held before a renumbering, opens that one, with the notice.
  const opened = held ?? (link.identity === undefined ? openedFormerHolder(build, link.address) : undefined);
  if (!opened) {
    const named = link.identity !== undefined ? `the identity ${link.identity}` : `the address ${link.address}`;
    send(response, 404, "text/plain; charset=utf-8", `No provision with ${named} is in the Library.\n`);
    return;
  }
  response.writeHead(303, { location: openingAt(build, link, opened.numbered.address), "cache-control": "no-store" }).end();
}

/**
 * The provision or rule group an also-read link is typed to lead to: a full
 * address, "riego 3", or a number, which is looked for first in the body of
 * law the link starts from. Never a near guess: anything else is the reason
 * nothing was changed.
 */
function targetNamed(build: LibraryBuild, from: Held, typedWithSpaces: string): Held | string {
  const typed = typedWithSpaces.trim();
  if (typed === "") return "No provision was typed for the link to lead to. Nothing was changed.";
  const byAddress = findByAddress(build.library, typed);
  if (byAddress) return byAddress;
  const byNumber = findByNumber(build.library, typed);
  const here = byNumber.filter((found) => found.body === from.body);
  if (here.length === 1) return here[0];
  if (byNumber.length === 1) return byNumber[0];
  if (byNumber.length > 1) return `More than one body of law has a provision numbered “${typed}”. Type it with its body of law, such as “${formatAddress(byNumber[0].numbered.address)}”. Nothing was changed.`;
  return `No provision has the address or number “${typed}”. Nothing was changed.`;
}

/** The lawyer's two decisions on a suggested also-read link: what each is marked as in the file, and what messages call it. */
interface LinkDecision {
  made: Decision["made"];
  called: string;
}
const ACCEPTING: LinkDecision = { made: "accepted", called: "acceptance" };
const DISMISSING: LinkDecision = { made: "dismissed", called: "dismissal" };

/** The language the tool reads a record's scan in: that of its first wording. */
function scanLanguageOf(review: RecordUnderReview) {
  return review.operations.find(({ operation }) => operation.operation !== "renumber")?.operation.language;
}

/** Today's date on this computer, written as 2026-11-28. */
function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

/** The provision that held a number no provision holds today, if a renumbering moved one off it. */
function openedFormerHolder(build: LibraryBuild, address: string | undefined) {
  const opened = openedBy(build, { address });
  return opened && "formerHolders" in opened ? opened.formerHolders[0]?.held : undefined;
}

/** Where a link or jump lands: the card, and the link itself when the Reader has a notice or quoted words to show for it. */
function openingAt(build: LibraryBuild, link: ProvisionLink, address: { bodyOfLaw: string; number: string }): string {
  if (link.quote === undefined && renderOpenedNotice(build, link) === "") return cardHref(address, firstBodyOf(build));
  // The link itself names the provision, and so its body of law, whose page the Reader then shows.
  const anchor = `#${encodeURIComponent(anchorOf(address))}`;
  const query = new URLSearchParams();
  if (link.identity !== undefined) query.set("identity", link.identity);
  if (link.address !== undefined) query.set("address", link.address);
  if (link.quote !== undefined) {
    if (link.language !== undefined) query.set("language", link.language);
    query.set("quote", link.quote);
  }
  return `/?${query.toString().replace(/\+/g, "%20")}${anchor}`;
}

/**
 * The body of law whose page a link opens: the one holding the provision its
 * identity names, or else the one its address names by short name.
 */
function bodyOpenedBy(build: LibraryBuild, link: ProvisionLink): string | undefined {
  const byIdentity = link.identity === undefined ? undefined : heldWithIdentity(build, link.identity)?.body.shortName;
  const named = link.address?.trim().split(/\s+/)[0];
  return byIdentity ?? (named !== undefined && holdsBody(build, named) ? named : undefined);
}

/** What a link names: an identity, an address, or both; for a quote link, the language and the words quoted as well. */
function linkOf(query: URLSearchParams): ProvisionLink {
  const identity = query.get("identity") || undefined;
  const address = query.get("address") || undefined;
  const language = query.get("language") || undefined;
  const quote = query.get("quote") ?? undefined;
  return {
    ...(identity !== undefined ? { identity } : {}),
    ...(address !== undefined ? { address } : {}),
    ...(language !== undefined ? { language } : {}),
    ...(quote !== undefined ? { quote } : {}),
  };
}

// The size a page is rendered at: readable beside a card, under half a second to render.
const PAGE_RESOLUTION = "110";

/**
 * Renders one page of a body of law's base PDF, /page/<short name>/<page>.png,
 * when the Reader asks for it. It renders only from a PDF whose text is
 * served, and only from bytes that still have the signed fingerprint the
 * build verified. Nothing rendered is stored (ADR 0004).
 */
async function renderOfficialPage(build: LibraryBuild, path: string, response: ServerResponse) {
  try {
    const match = /^\/page\/([^/]+)\/([1-9]\d{0,4})\.png$/.exec(path);
    const report = match ? build.checkReport.bodiesOfLaw.find((r) => r.shortName === match[1] && r.check?.passed) : undefined;
    const pdf = report?.pdf;
    const signed = report?.signed;
    const page = match ? Number(match[2]) : 0;
    if (!pdf || !signed || page > pdf.pages) {
      send(response, 404, "text/plain; charset=utf-8", "No such official page.\n");
      return;
    }
    const bytes = await readFile(pdf.path);
    // The fingerprint the lawyer signed, which the build checked before reading the PDF (ADR 0004).
    if (sha256Of(bytes) !== signed.sha256) {
      send(
        response,
        409,
        "text/plain; charset=utf-8",
        "The base PDF has changed since the Library was built and verified, so no page of it is shown. Build the Library again, on the Review page, to check it.\n",
      );
      return;
    }
    send(response, 200, "image/png", await renderPdfPage(bytes, page));
  } catch (error) {
    console.error(`Rendering ${path} failed: ${error instanceof Error ? error.message : error}`);
    if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The page could not be rendered.\n");
    else response.destroy();
  }
}

/** One page of a PDF as a PNG image, from exactly the bytes given. */
function renderPdfPage(pdf: Uint8Array, page: number): Promise<Buffer> {
  return runPoppler("pdftoppm", ["-png", "-r", PAGE_RESOLUTION, "-f", String(page), "-l", String(page), "-singlefile", "-"], pdf);
}

/** Answers a request that reads files, so that one that fails says so and stops nothing else. */
async function answerOrReportFailure(response: ServerResponse, what: string, answer: () => Promise<void>) {
  try {
    await answer();
  } catch (error) {
    console.error(`Answering ${what} failed: ${error instanceof Error ? error.message : error}`);
    if (!response.headersSent) send(response, 500, "text/plain; charset=utf-8", "The tool could not answer this request.\n");
    else response.destroy();
  }
}

/**
 * Whether a request that writes comes from the Reader's own pages. A browser
 * sends the page's origin with every form it submits, and says whether the
 * page that sent it is on the same site; a request from another website
 * carries that website's origin. A request with no origin at all did not come
 * from a page. fromThisMachine, run before this, allows only this machine's two
 * names for the tool, so the Host header can be trusted here.
 */
function fromTheReader(request: IncomingMessage): boolean {
  const site = request.headers["sec-fetch-site"];
  return request.headers.origin === `http://${request.headers.host}` && (site === undefined || site === "same-origin");
}

// The review page's form holds a passphrase and one fingerprint for each operation; a note's
// form holds up to LONGEST_NOTE characters, each at most nine bytes once the browser encodes it.
const LONGEST_FORM = 64 * 1024;

/** A form sent by POST, or undefined when it is longer than the review page's form can be. Held only in memory. */
async function formOf(request: IncomingMessage): Promise<URLSearchParams | undefined> {
  const chunks: Buffer[] = [];
  let length = 0;
  // Read to the end, so the answer can still be sent, keeping nothing past the limit.
  for await (const chunk of request) {
    const bytes = chunk as Buffer;
    length += bytes.length;
    if (length <= LONGEST_FORM) chunks.push(bytes);
  }
  return length > LONGEST_FORM ? undefined : new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}

/**
 * The form a writing request sent, or undefined once its refusal is sent. It is refused, and its body left unread,
 * unless it comes from the Reader's own pages (403, in plain text) as a form (415); a form longer than the Reader's
 * pages send is refused too (413). Each refusal says "The <what> did not come from <from>." or "The <what> sent more
 * than <from> holds.", then what was not done.
 */
async function readerFormOf(
  request: IncomingMessage,
  response: ServerResponse,
  { what, from, nothing }: { what: string; from: string; nothing: string },
  refuse: (status: number, message: string) => void,
): Promise<URLSearchParams | undefined> {
  if (!fromTheReader(request)) {
    request.resume();
    send(response, 403, "text/plain; charset=utf-8", `Writing is refused unless it comes from the Reader's own pages. ${nothing}\n`);
    return undefined;
  }
  if ((request.headers["content-type"] ?? "").split(";")[0].trim() !== "application/x-www-form-urlencoded") {
    request.resume();
    refuse(415, `The ${what} did not come from ${from}. ${nothing}`);
    return undefined;
  }
  const form = await formOf(request);
  if (form === undefined) refuse(413, `The ${what} sent more than ${from} holds. ${nothing}`);
  return form;
}

/** Runs a handler of a request that writes, which is refused unless it is a POST. */
function onlyByPost(request: IncomingMessage, response: ServerResponse, handle: () => Promise<unknown>): void {
  if (request.method !== "POST") {
    response.writeHead(405, { allow: "POST" }).end();
    return;
  }
  void handle();
}

/** What a request asks for, or undefined when its target is not a path at all. */
function targetOf(target: string | undefined): URL | undefined {
  if (!target?.startsWith("/")) return undefined;
  try {
    return new URL(target, "http://localhost");
  } catch {
    return undefined;
  }
}

/**
 * Listening on loopback keeps out every other computer. Two more checks keep
 * out the rest: the connection must come from loopback, and the request must
 * name this machine. A web page open in the lawyer's browser can point a name
 * it controls at 127.0.0.1; its requests then arrive here naming that other
 * host, and are refused.
 */
function fromThisMachine(request: IncomingMessage): boolean {
  const remote = request.socket.remoteAddress ?? "";
  if (!["127.0.0.1", "::ffff:127.0.0.1", "::1"].includes(remote)) return false;

  const host = request.headers.host ?? "";
  const port = request.socket.localPort;
  return host === `${LOOPBACK}:${port}` || host === `localhost:${port}`;
}

function send(
  response: ServerResponse,
  status: number,
  contentType: string,
  body: string | Uint8Array,
  file?: { frameAncestors: string; disposition: string },
) {
  response.writeHead(status, {
    "content-type": contentType,
    // No other website may show a page of the tool inside its own, where the page's forms would pass for the Reader's.
    // A kept opinion may be shown inside the Reader's own page, and no other.
    "content-security-policy": `default-src 'self'; frame-ancestors ${file?.frameAncestors ?? "'none'"}`,
    ...(file ? { "content-disposition": file.disposition } : {}),
    "x-content-type-options": "nosniff",
    "cache-control": "no-store",
  });
  response.end(body);
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}
