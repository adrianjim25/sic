// The review page for a definition (issue #88, ADR 0007): where the lawyer
// checks a new or changed definition's split against the base PDF before
// signing its amendment register. Open, in order: what is left to do; the page
// check (issue #89), its progress and then every flagged page, shown whole
// beside its reading, with OCR's unfound words marked, and a mark the lawyer
// sets once it is compared; and the form where the lawyer signs (issue #90).
// Between the page check and the form, each folded to one line with its count
// and opened by a click, or open already when it holds a problem: the trial
// build's result; every heading the split found, each with its PDF page,
// rendered on request; every line set aside, in full, under the rule that took
// it; the compiler's notes and the front matter; what the check report lists
// for the lawyer to check; the outside references, counted by body of law; the
// fingerprints of the definition and the base PDF; and the register as it will
// be signed. Nothing on it is served. A page's mark is held in the running
// tool's memory only; signing writes the register, and nothing else.

import type { BaseTextReport, HeadingFound } from "../library/build.ts";
import type { JoinedPair } from "../library/line-end-hyphens.ts";
import type { DefinitionUnderReview } from "../library/definition-review.ts";
import { MISMATCH_NOTE_LIMIT, mismatchedSaying, type FlaggedPage, type PageCheckState, type PagesSetAsideWhole } from "../library/page-check.ts";
import { describeLaw } from "../library/register.ts";
import type { RegisterLine } from "../library/served.ts";
import { describeFailure } from "../library/trial.ts";
import { escapeHtml, renderPage, type Masthead } from "./page.ts";
import { detailsFold, stateChip } from "./review.ts";
import type { Standing } from "../library/inbox.ts";

export function definitionReviewPathOf(shortName: string): string {
  return `/definition-review/${shortName}`;
}

/** Where one page of the base PDF the review page showed is rendered: only from bytes with that fingerprint. */
function pageImagePathOf(shortName: string, sha256: string, page: number): string {
  return `${definitionReviewPathOf(shortName)}/page/${page}.png?pdf=${sha256}`;
}


/** One line, with the detail behind "More". */
function more(line: string, detail: string): string {
  return `<p class="summary-line">${line}</p>\n<details class="more"><summary>More</summary>\n${detail}\n</details>`;
}

/**
 * A section folded to one line: its heading and how much it holds, the rest a click away. One that holds a
 * problem for the lawyer is open from the start.
 */
function fold(heading: string, count: string, content: string, open = false): string {
  return `<details class="fold"${open ? " open" : ""}>\n<summary><h2>${heading}</h2> <span class="count">${count}</span></summary>\n${content}\n</details>`;
}

/** "1 line", "3 lines". */
function counted(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** Where a running page check's progress is read, as its section alone. */
function pageCheckProgressPathOf(shortName: string, sha256: string): string {
  return `${definitionReviewPathOf(shortName)}/page-check?pdf=${sha256}`;
}

/** Where the lawyer marks a flagged page as compared. */
export function pageComparedPathOf(shortName: string): string {
  return `${definitionReviewPathOf(shortName)}/page-check/compared`;
}

/** Where the lawyer marks a flagged page as not matching, or withdraws that mark (issue #195). */
function pageMismatchPathOf(shortName: string, withdraw: boolean): string {
  return `${definitionReviewPathOf(shortName)}/page-check/${withdraw ? "withdraw-mismatch" : "mismatched"}`;
}

/** Where the lawyer signs the register on the review page. */
export function signPathOf(shortName: string): string {
  return `${definitionReviewPathOf(shortName)}/sign`;
}

/** Where the lawyer keeps the marks made before the tool last started. */
export function keepEarlierPathOf(shortName: string): string {
  return `${definitionReviewPathOf(shortName)}/page-check/keep-earlier`;
}

/** Where a flagged page is on its review page. */
export function flaggedPageAnchorOf(page: number): string {
  return `page-check-${page}`;
}

/**
 * The page check's state for the review page: what the check of the base PDF
 * the page shows holds, or why there is none.
 */
export type PageCheckOnPage = { kind: "state"; state: PageCheckState } | { kind: "none"; why: string };

export function renderDefinitionReviewPage(review: DefinitionUnderReview, pageCheck: PageCheckOnPage, registers: RegisterLine[], masthead: Masthead, standing: Standing): string {
  const { shortName, trial } = review;
  const report = trial.report;
  const body = masthead.bodies.find((b) => b.shortName === shortName);
  // A body of law already served is being signed again, not turned on.
  const checklist = body?.served === false ? renderChecklist(review, pageCheck) : undefined;
  const head = `<div class="page-head"><h1>${escapeHtml(body?.title ?? shortName)}</h1> ${stateChip(standing.state)}</div>
<p class="summary-line">${checklist?.summary ?? "Check its split against the PDF here before you sign its amendment register again."}</p>${
    standing.state === "In force" || (checklist && !checklist.allDone) ? "" : `\n<p class="standing">${escapeHtml(standing.says)}</p>\n${detailsFold(standing.details)}`
  }`;
  // What the lawyer acts on is open; what they may check before signing is folded, each to one line.
  const sections = [
    head,
    ...(checklist ? [checklist.section] : []),
    renderPageCheck(shortName, review.baseText, pageCheck),
    `<p class="fold-intro">For reference before you sign: open any line to read it in full.</p>`,
    renderTrial(review),
    renderHeadings(review),
    renderSetAside(report),
    renderNotes(review),
    renderToCheck(report),
    renderOutside(review),
    renderFingerprints(review),
    renderRegister(review),
    renderSigning(review, pageCheck),
  ];
  return renderPage(`Review the definition of ${body?.title ?? shortName}`, `<div class="definition-review">\n${sections.join("\n")}\n</div>`, registers, "", "", { ...masthead, review: true });
}

/**
 * What is left to turn on a body of law the Library holds but does not serve
 * (issue #173): each step done or not, the page check's counts as its section
 * shows them, and a link to where each step is done; and, for the page's one
 * line, how many steps are done and which is next.
 */
function renderChecklist({ trial, baseText, registerSigned }: DefinitionUnderReview, pageCheck: PageCheckOnPage): { summary: string; section: string; allDone: boolean } {
  const state = pageCheck.kind === "state" ? pageCheck.state : undefined;
  let pagesDone = !baseText?.isPdf && baseText !== undefined;
  let comparing = "wait for the page check";
  let pages = baseText?.isPdf === false ? "Pages to compare: none, as the base text is not a PDF." : `Pages to compare: <a href="#page-check">the page check</a> has not finished.`;
  if (state?.kind === "finished") {
    const done = state.flagged.filter(({ page }) => state.compared.has(page)).length;
    pagesDone = done === state.flagged.length;
    const mismatched = [...state.mismatched.keys()].sort((a, b) => a - b);
    comparing =
      mismatched.length > 0
        ? `settle ${mismatched.length === 1 ? `page ${mismatched[0]}` : `pages ${mismatched.join(", ")}`}, marked as not matching`
        : `compare ${state.flagged.length - done === 1 ? "1 flagged page" : `${state.flagged.length - done} flagged pages`}`;
    const links = state.flagged.map(
      ({ page }) =>
        `<li><a href="#${flaggedPageAnchorOf(page)}">Page ${page}</a>${state.compared.has(page) ? ", compared" : state.mismatched.has(page) ? ", marked as not matching" : state.earlier.has(page) ? ", marked earlier, not yet counted" : ""}</li>`,
    );
    pages = state.flagged.length === 0 ? "Pages to compare: none flagged." : `Pages to compare: ${done} of ${state.flagged.length} done.\n<ul class="pages">\n${links.join("\n")}\n</ul>`;
  } else if (state?.kind === "running") pages = `Pages to compare: <a href="#page-check">the page check</a> is still reading the PDF.`;
  const ready = baseText !== undefined && trial.passed && pagesDone;
  // A base PDF not signed yet is signed in the last step, with the register, by one passphrase entry (issue #192).
  const unsigned = baseText !== undefined && baseText.signedOn === undefined;
  const what = unsigned ? "the base PDF and the amendment register" : "the amendment register";
  const sign = registerSigned
    ? "Amendment register signed."
    : ready
      ? `<a href="#signing">Sign ${what}</a> with your passphrase${unsigned ? ", typed once" : ""}.`
      : `Sign ${what}, once the steps above are done.`;
  // Each step: whether it is done, what the list says of it, and what the page's one line calls it when it is next.
  const steps: [done: boolean, html: string, next: string][] = [
    ...(unsigned
      ? []
      : ([
          [
            baseText !== undefined,
            baseText !== undefined ? "Base PDF signed." : `The base PDF could not be read, or its signature does not verify: see <a href="#trial">the trial build</a>. Until it is mended, nothing below can be done.`,
            "mend the base PDF",
          ],
        ] as [boolean, string, string][])),
    [trial.passed, `Trial build ${trial.passed ? "passed." : `failed: see <a href="#trial">the trial build</a>.`}`, "fix the trial build"],
    [pagesDone, pages, comparing],
    [registerSigned, sign, `sign ${what}`],
  ];
  const done = steps.filter(([isDone]) => isDone).length;
  const next = steps.find(([isDone]) => !isDone)?.[2];
  return {
    // Once every step is done, where the body of law stands in the Library built since is what the page says.
    summary: next === undefined ? `All ${steps.length} steps done.` : `${done} of ${steps.length} steps done. Next: ${next}.`,
    allDone: next === undefined,
    section: `<section class="checklist">
<h2>To turn it on</h2>
<progress value="${done}" max="${steps.length}">${done} of ${steps.length}</progress>
<ol>
${steps.map(([isDone, html]) => `<li class="${isDone ? "done" : "to-do"}"><span class="tick" aria-hidden="true">${isDone ? "✓" : "○"}</span> <div>${html}</div></li>`).join("\n")}
</ol>
</section>`,
  };
}

/** A list under its heading, each item in full, or "None." */
function list(heading: string, items: string[]): string {
  const shown = items.length === 0 ? `<p class="nothing-found">None.</p>` : `<ul>\n${items.map((item) => `<li>${escapeHtml(item)}</li>`).join("\n")}\n</ul>`;
  return `<h3>${heading}</h3>\n${shown}`;
}

function renderTrial({ trial, offeredBecause }: DefinitionUnderReview): string {
  const failures =
    trial.failures.length === 0 ? "" : `<ul class="failures">\n${trial.failures.map((failure) => `<li>${escapeHtml(describeFailure(failure))}</li>`).join("\n")}\n</ul>\n`;
  return `<section class="trial" id="trial">
${fold(
  `Trial build ${trial.passed ? `<span class="chip served">Passed</span>` : `<span class="chip flagged">Failed</span>`}`,
  "a test run of how the PDF splits into provisions, made when this page opened",
  `${failures}<p class="not-library">Run again now, when this page was opened. It vouches for nothing and serves nothing; nothing on this page is in the Library.</p>
<p>This page is offered because:</p>
<ul class="offered">
${offeredBecause.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("\n")}
</ul>`,
  !trial.passed,
)}
</section>`;
}

function renderHeadings({ shortName, trial, baseText }: DefinitionUnderReview): string {
  const headings = trial.report?.headings;
  if (headings === undefined) return `<section class="headings" id="headings">\n${fold("Headings found", "none: the split did not run", `<p class="problem">The split did not run, so no heading was found.</p>`)}\n</section>`;
  const pdf = baseText?.isPdf ? baseText : undefined;
  const note = pdf
    ? "Every structure heading, rule group and provision heading the split found, in order. Open a page to see it beside the heading, rendered from the signed PDF."
    : "Every structure heading, rule group and provision heading the split found, in order, with its page. The base text is not a PDF, so no page can be shown.";
  const item = (heading: HeadingFound) => {
    const page = pdf
      ? `<details><summary>PDF page ${heading.page}</summary><img loading="lazy" src="${escapeHtml(pageImagePathOf(shortName, pdf.sha256, heading.page))}" alt="Page ${heading.page} of ${escapeHtml(pdf.file)}"></details>`
      : `<span class="page">page ${heading.page}</span>`;
    return `<li class="heading depth-${Math.min(heading.depth, 4)}" data-kind="${escapeHtml(heading.kind)}" data-page="${heading.page}"><span class="name">${escapeHtml(describeHeading(heading))}</span> ${page}</li>`;
  };
  return `<section class="headings" id="headings">
${fold(
  "Headings found",
  `${counted(headings.length, "heading", "headings")}, in order, each with its page`,
  `<p>${note}</p>
<ol class="headings">
${headings.map(item).join("\n")}
</ol>`,
)}
</section>`;
}

function describeHeading({ kind, level, number, title }: HeadingFound): string {
  // A unit with no number is shown as its line was printed.
  if (number === "") return title;
  return `${level} ${number}. ${title}${kind === "rule group" ? ", a rule group" : ""}`;
}

function renderSetAside(report: BaseTextReport | undefined): string {
  const rules = report?.setAside ?? [];
  const groups = rules.map(
    ({ kind, rule, taken }) => `<article class="rule" data-rule="${escapeHtml(rule.name)}">
<h3>${escapeHtml(rule.name)}</h3>
<p class="label">${escapeHtml(kind)}, ${rule.pages ? `pages ${rule.pages.first}–${rule.pages.last}` : "every page"}${rule.until ? `, ${rule.from ? `from the line matching <code>${escapeHtml(rule.from.source)}</code>` : "from the first line of its pages"} through the line matching <code>${escapeHtml(rule.until.source)}</code>` : ""}; ${taken.length === 1 ? "1 line" : `${taken.length} lines`} with words taken</p>
${taken.length === 0 ? "" : `<ul class="lines">\n${taken.map(({ page, line, words }) => `<li>Page ${page}, line ${line}: <q>${escapeHtml(words)}</q></li>`).join("\n")}\n</ul>`}
</article>`,
  );
  const lines = rules.reduce((sum, { taken }) => sum + taken.length, 0);
  return `<section class="set-aside" id="set-aside">
${fold(
  "Lines left out of the text",
  rules.length === 0 ? "none" : `${counted(lines, "line", "lines")}, such as running headers and page numbers, under ${counted(rules.length, "rule", "rules")}: read each one`,
  `<p>Every line a declared rule set aside, in full, under the rule that took it. These lines are in neither reading, so the mechanical check cannot see a word of the law among them: read each one.</p>
${rules.length === 0 ? `<p class="nothing-found">No declared rule sets lines aside.</p>` : groups.join("\n")}`,
)}
</section>`;
}

function renderNotes({ trial }: DefinitionUnderReview): string {
  const body = trial.body;
  const inText = trial.report?.compilersNotesInText ?? [];
  const whole = body
    ? `${list("Front matter", body.frontMatter)}\n${list("Compiler's notes set aside by whole lines", body.compilersNotes)}`
    : `<p class="problem">The front matter and the compiler's notes set aside by whole lines are shown once the trial build passes. Their lines are under "Lines left out of the text".</p>`;
  const count = body ? counted(body.frontMatter.length + body.compilersNotes.length + inText.length, "item", "items") : "shown once the trial build passes";
  return `<section class="notes" id="notes">
${fold(
  "The compiler's notes and the front matter",
  `${count}, none of them part of a provision's words`,
  `<p>In full: none of them is part of a provision's words.</p>
${whole}
${list("Compiler's notes found inside provisions", inText.map(({ address, page, markName, words }) => `${address}, page ${page} (${markName}): ${words}`))}`,
)}
</section>`;
}

/**
 * The page check's section: its progress while it runs, which the page's
 * script reads again until it ends; then every flagged page. Its words are
 * machine-read and shown for comparison only.
 */
export function renderPageCheck(shortName: string, pdf: { sha256: string; isPdf: boolean } | undefined, pageCheck: PageCheckOnPage): string {
  const intro = (chip = "") => `<h2>Page check${chip}</h2>
${more(
  "OCR reads every page of the base PDF and flags those to compare with their reading by eye.",
  `<p>OCR reads every page of the base PDF, and each page where it sees wording that the page's reading does not have at that place is flagged. Compare each flagged page with its reading by eye, then mark it as compared.</p>
<p class="not-library">OCR's words are machine-read, for comparison only: they are never the Library's text, never served or given to an agent, and never kept. Only your marks are kept, on this computer; marks from before the tool last started count only once you keep them here.</p>`,
)}`;
  const saying = (className: string, words: string) => `<section class="page-check" id="page-check">\n${intro()}\n<p class="${className}">${escapeHtml(words)}</p>\n</section>`;
  if (!pdf?.isPdf) return saying("nothing-found", pdf ? "The base text is not a PDF, so it has no pages to check." : "The page check runs once the base PDF's signature verifies.");
  if (pageCheck.kind === "none") return saying("problem", pageCheck.why);
  const { state } = pageCheck;
  if (state.kind === "cannot run") return saying("problem", state.problem);
  if (state.kind === "running") {
    return `<section class="page-check" id="page-check" data-running data-progress="${escapeHtml(pageCheckProgressPathOf(shortName, pdf.sha256))}">
${intro()}
<p class="progress">Page check: ${state.read} of ${state.pages} ${state.pages === 1 ? "page" : "pages"} read.</p>
<p class="label">This part of the page follows the check as it runs. Without the page's script, open the page again to see it.</p>
</section>`;
  }
  const { flagged, compared, pages, mismatched } = state;
  const toCompare = flagged.filter(({ page }) => !compared.has(page)).length;
  const mismatchedPages = [...mismatched.keys()].sort((a, b) => a - b);
  const earlier = flagged.filter(({ page }) => state.earlier.has(page)).map(({ page }) => page);
  // Marks read back from the file are shown as such, and count only once the lawyer keeps them here.
  const keep =
    earlier.length === 0
      ? ""
      : `\n<div class="keep-earlier"><p class="problem">${earlier.length === 1 ? `Page ${earlier[0]} was` : `Pages ${earlier.join(", ")} were`} marked as compared before the tool last started. ${earlier.length === 1 ? "That mark is" : "Those marks are"} not counted until you keep ${earlier.length === 1 ? "it" : "them"}.</p>
<form method="post" action="${escapeHtml(keepEarlierPathOf(shortName))}"><input type="hidden" name="pdf" value="${escapeHtml(pdf.sha256)}"><button type="submit">Keep the ${earlier.length === 1 ? "page" : `${earlier.length} pages`} I compared earlier</button></form></div>`;
  const notMatching =
    mismatchedPages.length === 0 ? "" : `\n<p class="problem">${escapeHtml(mismatchedSaying(mismatchedPages))} The register cannot be signed while a page is marked so.</p>`;
  const standing =
    flagged.length === 0
      ? ""
      : toCompare === 0
        ? `\n<p class="approved">Every flagged page has been compared.</p>`
        : `${notMatching}${toCompare === mismatchedPages.length ? "" : `\n<p class="problem">${toCompare - mismatchedPages.length === 1 ? "1 flagged page is" : `${toCompare - mismatchedPages.length} flagged pages are`} still to be compared.</p>`}${keep}`;
  const chip = flagged.length === 0 ? "" : toCompare === 0 ? ` <span class="chip served">Compared</span>` : ` <span class="chip flagged">${toCompare} flagged</span>`;
  const shownPdf = { file: state.file, sha256: pdf.sha256 };
  const flaggedCount = flagged.length + state.setAsideWhole.length;
  return `<section class="page-check" id="page-check">
${intro(chip)}
<p class="progress">Page check: finished. ${pages} ${pages === 1 ? "page" : "pages"} read; ${flaggedCount === 0 ? "none" : flaggedCount} flagged${state.setAsideWhole.length === 0 ? "" : `, ${flagged.length === 0 ? "none" : flagged.length} to compare`}.</p>${standing}
${flagged.map((page) => renderFlaggedPage(shortName, shownPdf, page, { compared: compared.has(page.page), earlier: state.earlier.has(page.page), mismatched: mismatched.get(page.page) })).join("\n")}${renderSetAsideWhole(shortName, shownPdf, state.setAsideWhole)}
</section>`;
}

/**
 * The flagged pages a definition sets aside whole (issue #195), apart and folded under a line naming each rule, with
 * their images, so the lawyer sees at a glance that they are what the rule's name says. Nothing on them is served, so
 * they ask nothing.
 */
function renderSetAsideWhole(shortName: string, pdf: { file: string; sha256: string }, pages: (FlaggedPage & { rule: PagesSetAsideWhole })[]): string {
  if (pages.length === 0) return "";
  // Each page names the very rule the state found for it, so the rules are told apart by identity.
  const rules = [...new Set(pages.map(({ rule }) => rule))];
  const groups = rules.map((rule) => {
    const one = rule.first === rule.last;
    const range = one ? `Page ${rule.first} is` : `Pages ${rule.first}–${rule.last} are`;
    const images = pages
      .filter((page) => page.rule === rule)
      .map(({ page }) => `<details class="set-aside-page" data-page="${page}"><summary>Page ${page}, flagged</summary><img loading="lazy" src="${escapeHtml(pageImagePathOf(shortName, pdf.sha256, page))}" alt="Page ${page} of ${escapeHtml(pdf.file)}"></details>`);
    return `<p class="label">${range} set aside whole by “${escapeHtml(rule.rule)}”. Nothing on ${one ? "it is served, so it is" : "them is served, so they are"} not compared.</p>\n${images.join("\n")}`;
  });
  return `
<details class="set-aside-whole">
<summary>${pages.length === 1 ? "1 flagged page is" : `${pages.length} flagged pages are`} set aside whole by the definition, and not compared</summary>
${groups.join("\n")}
</details>`;
}

/** The request the lawyer may copy for the agent about a page marked as not matching: it names the body of law, the page and the note. */
function mismatchRequest(shortName: string, file: string, page: number, note: string): string {
  return `In the Library, the body of law "${shortName}": I marked page ${page} of its base PDF ${file} as not matching what the tool read from it.${note === "" ? "" : ` My note: ${note}`} Find out why, and tell me what you found and what you would change. Do not sign anything.`;
}

function renderFlaggedPage(
  shortName: string,
  pdf: { file: string; sha256: string },
  { page, reading, machineRead, whole }: FlaggedPage,
  { compared, earlier, mismatched }: { compared: boolean; earlier: boolean; mismatched: string | undefined },
): string {
  const words = machineRead.map(({ text, unfound }) => (unfound ? `<mark class="unfound">${escapeHtml(text)}</mark>` : escapeHtml(text))).join("");
  const why = whole
    ? `<p class="label">${escapeHtml(whole)}</p>`
    : `<p class="label">Marked: the words OCR sees that the reading does not have at that place.</p>`;
  const hidden = `<input type="hidden" name="pdf" value="${escapeHtml(pdf.sha256)}"><input type="hidden" name="page" value="${page}">`;
  const request = mismatched === undefined ? "" : mismatchRequest(shortName, pdf.file, page, mismatched);
  // A page marked as not matching says so, with the lawyer's note, and what can be done next; it is not compared.
  const mark = compared
    ? ""
    : mismatched !== undefined
      ? `<p class="problem">You marked page ${page} as not matching. The register cannot be signed while a page is marked so.</p>${mismatched === "" ? "" : `\n<p class="mismatch-note">Your note: <q>${escapeHtml(mismatched)}</q></p>`}
<p>What you can do:</p>
<ul class="mismatch-choices">
<li>Give your agent a different PDF of this law, one whose pages match, and open this page again once it is in the Library.</li>
<li>Do not sign, and give your agent this request: <button type="button" class="copy-request" data-copy="${escapeHtml(request)}">Copy the request</button>
<details class="more"><summary>The request</summary><textarea readonly rows="4">${escapeHtml(request)}</textarea></details></li>
<li>If the page does match after all, withdraw the mark: <form method="post" action="${escapeHtml(pageMismatchPathOf(shortName, true))}">${hidden}<button type="submit">Withdraw the mark on page ${page}</button></form></li>
</ul>`
      : `<form method="post" action="${escapeHtml(pageComparedPathOf(shortName))}">${hidden}<button type="submit">I have compared page ${page}</button></form>
<form class="mismatch" method="post" action="${escapeHtml(pageMismatchPathOf(shortName, false))}">${hidden}<label>Note, if you want one <input name="note" maxlength="${MISMATCH_NOTE_LIMIT}" autocomplete="off"></label><button type="submit">This page does not match</button></form>`;
  // The marked words, run together where they follow one another, so the lawyer knows what to look for on the page.
  const phrases: string[] = [];
  let running = false;
  for (const { text, unfound } of machineRead) {
    if (unfound && running) phrases[phrases.length - 1] += ` ${text}`;
    else if (unfound) phrases.push(text);
    if (unfound || text.trim() !== "") running = unfound;
  }
  const lookFor =
    whole || phrases.length === 0
      ? ""
      : `\n<p class="look-for">Look for: ${phrases.map((phrase) => `<span class="ocr-words">${escapeHtml(phrase)}</span>`).join(" ")}</p>`;
  const head = `<h3>Page ${page} ${
    compared
      ? `<span class="chip served">Compared</span>`
      : mismatched !== undefined
        ? `<span class="chip flagged">Does not match</span>`
        : earlier
          ? `<span class="chip flagged">Marked earlier, not yet counted</span>`
          : `<span class="chip flagged">Flagged</span>`
  }</h3>`;
  // A page already compared asks nothing more of the lawyer, so it folds to its heading.
  return `<article class="flagged-page" id="${flaggedPageAnchorOf(page)}" data-page="${page}"${compared ? " data-compared" : ""}${mismatched !== undefined ? " data-mismatched" : ""}>
${compared ? `<details class="compared-page">\n<summary class="flagged-head">${head}</summary>` : `<div class="flagged-head">\n${head}\n${mark}\n</div>`}${lookFor}
<div class="beside">
<img loading="lazy" src="${escapeHtml(pageImagePathOf(shortName, pdf.sha256, page))}" alt="Page ${page} of ${escapeHtml(pdf.file)}">
<div>
<h4>The words read from the page</h4>
<pre class="reading">${escapeHtml(reading)}</pre>
<h4>Machine-read by OCR, for comparison only</h4>
${why}
<div class="machine-read">${words}</div>
</div>
</div>${compared ? "\n</details>" : ""}
</article>`;
}

function renderToCheck(report: BaseTextReport | undefined): string {
  const lists: [string, string[]][] = [
    ["Spacing fixes", (report?.spacingFixes ?? []).map(({ page, printed, reads }) => `Page ${page}: "${printed}" read as "${reads}"`)],
    ["Footnote markers dropped", (report?.footnoteMarkers ?? []).map(({ page, printed, marker }) => `Page ${page}: "${marker}" dropped from "${printed}"`)],
    [
      "Lines that open like a heading of a provision found elsewhere, read as text",
      [...(report?.readAsText ?? []), ...(report?.wrappedReferences ?? [])]
        .sort((a, b) => a.page - b.page || a.line - b.line)
        .map(({ page, line, words }) => `Page ${page}, line ${line}: ${words}`),
    ],
    ["Lines declared not to be headings", (report?.notHeadings ?? []).map(({ page, line, words }) => `Page ${page}, line ${line}: ${words}`)],
    ["Units declared to have no provision", (report?.emptyUnits ?? []).map(({ level, number }) => `${level} ${number}`)],
    ["Provision numbers that skip or go down", (report?.numberSkips ?? []).map(({ after, number, goesDown }) => `${number} follows ${after}${goesDown ? ", going down" : ""}`)],
    ["Inciso labels that skip ahead", (report?.skippedLabels ?? []).map(({ number, label, follows }) => `${number} ${label} follows ${follows}`)],
    ["Inciso labels printed inside a line, read as text", (report?.labelsInsideLines ?? []).map(({ number, label }) => `${number}: ${label}`)],
    // Only where the definition reads where lines are printed: otherwise no line was measured.
    ...(report?.extraction?.includes("-bbox-layout")
      ? [["Lines printed away from the usual positions, such as a centred line or a heading with no heading word", (report.offPositions ?? []).map(({ page, line, words, fromLeftEdge }) => `Page ${page}, line ${line}, ${fromLeftEdge} points from the left edge: ${words}`)] as [string, string[]]]
      : []),
  ];
  // Only where the definition joins words broken across lines: each pair it declares, and the pairs the text settled, folded.
  const hyphens = report?.lineEndHyphens;
  const pair = ({ before, after, served }: JoinedPair) => `"${before}-" / "${after}" served as "${served}"`;
  if (hyphens) lists.push(["Words broken across two lines, joined as the definition declares", hyphens.declared.map(pair)]);
  const total = lists.reduce((sum, [, items]) => sum + items.length, 0);
  const settled = hyphens
    ? `\n<details class="settled-hyphens">\n<summary>${counted(hyphens.settled.length, "word", "words")} broken across two lines, joined as the text prints them whole elsewhere</summary>\n${list("Joined as printed whole elsewhere", hyphens.settled.map(pair))}\n</details>`
    : "";
  return `<section class="to-check" id="to-check">
${fold(
  "To check against the PDF",
  total > 0
    ? `${counted(total, "place", "places")} where the tool changed or doubted what it read`
    : hyphens && hyphens.settled.length > 0
      ? `${counted(hyphens.settled.length, "word", "words")} joined across a line's end, as the text prints them whole elsewhere`
      : "none",
  lists.map(([heading, items]) => list(heading, items)).join("\n") + settled,
)}
</section>`;
}

function renderOutside({ trial, outside }: DefinitionUnderReview): string {
  const found = trial.report?.crossReferences?.outside !== undefined;
  const content = !found
    ? `<p class="problem">References are found once the trial build passes.</p>`
    : outside.length === 0
      ? `<p class="nothing-found">None.</p>`
      : `<ul class="outside">\n${outside.map(({ body, count }) => `<li data-body="${escapeHtml(body)}">${escapeHtml(body)}: ${count === 1 ? "1 reference" : `${count} references`}</li>`).join("\n")}\n</ul>`;
  const references = outside.reduce((sum, { count }) => sum + count, 0);
  return `<section class="outside" id="outside">
${fold(
  "Laws it refers to that the Library does not hold",
  !found ? "found once the trial build passes" : outside.length === 0 ? "none" : `${counted(references, "reference", "references")} to ${counted(outside.length, "body of law", "bodies of law")}`,
  `<p>References to them, counted by body of law: what this body of law leans on.</p>
${content}`,
)}
</section>`;
}

function renderFingerprints({ definitionSha256, baseText }: DefinitionUnderReview): string {
  const unread = definitionSha256 === undefined || baseText === undefined;
  return `<section class="fingerprints" id="fingerprints">
${fold(
  "What was reviewed",
  unread ? "a file could not be read" : `definition.json and ${escapeHtml(baseText.file)}, by their fingerprints`,
  `<dl>
<dt>Definition</dt><dd>${definitionSha256 === undefined ? "could not be read" : `definition.json, SHA-256 fingerprint <code>${escapeHtml(definitionSha256)}</code>`}</dd>
<dt>Base text</dt><dd>${baseText === undefined ? "could not be read" : `${escapeHtml(baseText.file)}, SHA-256 fingerprint <code>${escapeHtml(baseText.sha256)}</code>, ${baseText.signedOn === undefined ? "not signed yet" : `signed on ${escapeHtml(baseText.signedOn)}`}`}</dd>
</dl>`,
  unread,
)}
</section>`;
}

/**
 * The form where the lawyer types the passphrase to sign the register. It
 * sends back the fingerprints the page showed, so a definition, base text or
 * register changed since is not signed.
 */
function renderSigning({ shortName, trial, definitionSha256, baseText, register, registerHeld }: DefinitionUnderReview, pageCheck: PageCheckOnPage): string {
  // A base PDF not signed yet is signed here with the register, by one passphrase entry (issue #192).
  const unsigned = baseText !== undefined && baseText.signedOn === undefined;
  const heading = `<h2>${unsigned ? "Sign the base PDF and the amendment register" : "Sign the amendment register"}</h2>`;
  // shortcut: a body of law in force whose base PDF was replaced waits for newer compilations (issue #192, slice 5).
  if (unsigned && registerHeld) {
    return `<section class="signing" id="signing">
${heading}
<p class="problem">This body of law is already turned on, and its base PDF is not signed yet: replacing its base PDF is not supported yet. Put back the PDF it was signed with.</p>
</section>`;
  }
  if (!trial.passed || definitionSha256 === undefined || baseText === undefined || register.kind === "problem" || register.problem !== undefined) {
    return `<section class="signing" id="signing">
${heading}
<p class="problem">The register can be signed here once the trial build passes and the register above can be signed.</p>
</section>`;
  }
  const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
  const state = pageCheck.kind === "state" ? pageCheck.state : undefined;
  const earlier = state?.kind === "finished" ? state.flagged.filter(({ page }) => state.earlier.has(page)).length : 0;
  const mismatched = state?.kind === "finished" ? [...state.mismatched.keys()].sort((a, b) => a - b) : [];
  const notMatching = mismatched.length === 0 ? "" : `<p class="problem">${escapeHtml(mismatchedSaying(mismatched))} The register cannot be signed while a page is marked so: see <a href="#page-check">the page check</a>.</p>\n`;
  const notCounted =
    earlier === 0 ? "" : `<p class="problem">${earlier === 1 ? "1 page marked" : `${earlier} pages marked`} as compared before the tool last started ${earlier === 1 ? "is" : "are"} not counted yet: keep ${earlier === 1 ? "it" : "them"} on <a href="#page-check">the page check</a> before you sign.</p>\n`;
  return `<section class="signing" id="signing">
${heading}
${notMatching}${notCounted}${more(
  "Signing vouches for the register and the base PDF shown above.",
  `<p>Signing vouches for the register above, over the base PDF by its fingerprint under "What was reviewed".${unsigned ? " The base PDF is not signed yet: your one passphrase entry signs its fingerprint first, then the register." : ""} It does not vouch for the definition (ADR 0009): the register records the definition's fingerprint as of today, and nothing checks it. It is accepted only once the page check has finished, every flagged page not set aside whole is marked as compared, and none is marked as not matching. Once you sign, the Library is built again at once, and the answer says whether the body of law is served.</p>`,
)}
${unsigned ? `<p>Before you sign, compare the base PDF's fingerprint, under Details, with the one your agent reported for the file you gave it.</p>\n${detailsFold([`${baseText.file}, SHA-256 fingerprint ${baseText.sha256}`])}\n` : ""}<form class="sign" method="post" action="${escapeHtml(signPathOf(shortName))}">
${hidden("pdf", baseText.sha256)}
${hidden("register", register.fingerprint)}
<label>Passphrase <input type="password" name="passphrase" autocomplete="off" required></label>
<button type="submit">${unsigned ? "Sign the base PDF and register" : "Sign register"} no. ${register.register.number}</button>
</form>
</section>`;
}

/** What the lawyer is told after signing on the review page, or after a signing is refused. */
export function renderSigningAnswer(shortName: string, outcome: { signed: boolean; message: string; details?: string[] }, registers: RegisterLine[], masthead: Masthead): string {
  return renderPage(
    outcome.signed ? "Signed" : "Not signed",
    `<p class="${outcome.signed ? "approved" : "problem"}">${escapeHtml(outcome.message)}</p>
${detailsFold(outcome.details ?? [])}
<p><a class="button" href="${escapeHtml(definitionReviewPathOf(shortName))}">Back to the review page</a></p>`,
    registers,
    "",
    "",
    { ...masthead, review: true },
  );
}

function renderRegister({ register: toSign }: DefinitionUnderReview): string {
  const heading = "The amendment register as it will be signed";
  if (toSign.kind === "problem") return `<section class="register" id="register">\n${fold(heading, "it cannot be signed", `<p class="problem">${escapeHtml(toSign.problem)}</p>`, true)}\n</section>`;
  const { register, language, problem } = toSign;
  const base = register.baseTexts[language];
  const laws = register.laws.map((law) => {
    const { touches, link } = describeLaw(law, language);
    return `<li>${escapeHtml(touches)}<br><a href="${escapeHtml(link)}" rel="noreferrer">${escapeHtml(link)}</a></li>`;
  });
  return `<section class="register" id="register">
${fold(
  heading,
  `no. ${register.number}, ${laws.length === 0 ? "with no law" : counted(laws.length, "law", "laws")}${problem === undefined ? "" : ": it cannot be signed"}`,
  `${problem === undefined ? "" : `<p class="problem">${escapeHtml(problem)}</p>`}
<dl>
<dt>Register number</dt><dd>${register.number}</dd>
<dt>Base text (${escapeHtml(language)})</dt><dd>${base ? `${escapeHtml(base.file)}, SHA-256 fingerprint <code>${escapeHtml(base.sha256)}</code>` : "none"}</dd>
<dt>Provision identities</dt><dd>${register.identities.length}</dd>
</dl>
${laws.length === 0 ? `<p>Laws: none.</p>` : `<p>Laws (${laws.length}), latest last:</p>\n<ul class="laws">\n${laws.join("\n")}\n</ul>`}`,
  problem !== undefined,
)}
</section>`;
}
