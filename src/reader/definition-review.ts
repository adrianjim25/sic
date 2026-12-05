// The review page for a definition (issue #88, ADR 0007): where the lawyer
// checks a new or changed definition's split against the base PDF before
// signing its amendment register. It shows, in order, the trial build's
// result; every heading the split found, each with its PDF page, rendered on
// request; every line set aside, in full, under the rule that took it; the
// compiler's notes and the front matter; the page check (issue #89), its
// progress and then every flagged page, shown whole beside its reading, with
// OCR's unfound words marked, and a mark the lawyer sets once it is compared;
// what the check report lists for the lawyer to check; the outside references, counted by body of law; the
// fingerprints of the definition and the base PDF; and the register as it
// will be signed, with the form where the lawyer signs it (issue #90). Nothing
// on it is served. A page's mark is held in the running tool's memory only;
// signing writes the register, and nothing else.

import type { BaseTextReport, HeadingFound } from "../library/build.ts";
import type { DefinitionUnderReview } from "../library/definition-review.ts";
import type { FlaggedPage, PageCheckState } from "../library/page-check.ts";
import { describeLaw } from "../library/register.ts";
import type { RegisterLine } from "../library/served.ts";
import { describeFailure } from "../library/trial.ts";
import { escapeHtml, renderPage, type Masthead } from "./page.ts";

export function definitionReviewPathOf(shortName: string): string {
  return `/definition-review/${shortName}`;
}

/** Where one page of the base PDF the review page showed is rendered: only from bytes with that fingerprint. */
function pageImagePathOf(shortName: string, sha256: string, page: number): string {
  return `${definitionReviewPathOf(shortName)}/page/${page}.png?pdf=${sha256}`;
}

/** The chip that says whether a body of law's text is served. */
function servedChip(served: boolean): string {
  return served ? `<span class="chip served">Served</span>` : `<span class="chip">Not turned on</span>`;
}

/** One line, with the detail behind "More". */
function more(line: string, detail: string): string {
  return `<p class="summary-line">${line}</p>\n<details class="more"><summary>More</summary>\n${detail}\n</details>`;
}

/**
 * The list of bodies of law whose definition the review page is offered for,
 * by title, each with its chip: those not yet served first, then those whose register can be signed again.
 */
export function renderDefinitionList(shortNames: string[], bodies: Masthead["bodies"]): string {
  if (shortNames.length === 0) return "";
  const served = (shortName: string) => bodies.some((b) => b.shortName === shortName && b.served);
  const item = (shortName: string) =>
    `<li><a href="${escapeHtml(definitionReviewPathOf(shortName))}">${escapeHtml(bodies.find((b) => b.shortName === shortName)?.title ?? shortName)}</a> ${servedChip(served(shortName))}</li>`;
  return `<h2>Bodies of law</h2>\n<ul class="definitions">\n${[...shortNames.filter((n) => !served(n)), ...shortNames.filter(served)].map(item).join("\n")}\n</ul>`;
}

/** Where a running page check's progress is read, as its section alone. */
function pageCheckProgressPathOf(shortName: string, sha256: string): string {
  return `${definitionReviewPathOf(shortName)}/page-check?pdf=${sha256}`;
}

/** Where the lawyer marks a flagged page as compared. */
export function pageComparedPathOf(shortName: string): string {
  return `${definitionReviewPathOf(shortName)}/page-check/compared`;
}

/** Where the lawyer signs the register on the review page. */
export function signPathOf(shortName: string): string {
  return `${definitionReviewPathOf(shortName)}/sign`;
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

export function renderDefinitionReviewPage(review: DefinitionUnderReview, pageCheck: PageCheckOnPage, registers: RegisterLine[], masthead: Masthead): string {
  const { shortName, trial } = review;
  const report = trial.report;
  const body = masthead.bodies.find((b) => b.shortName === shortName);
  // A body of law already served is being signed again, not turned on.
  const checklist = body?.served === false ? renderChecklist(review, pageCheck) : undefined;
  const head = `<div class="page-head"><h1>${escapeHtml(body?.title ?? shortName)}</h1> ${servedChip(body?.served === true)}</div>
<p class="summary-line">${checklist?.summary ?? "Check its split against the PDF here before you sign its amendment register again."}</p>`;
  const sections = [
    renderSteps(review, pageCheck),
    head,
    ...(checklist ? [checklist.section] : []),
    renderTrial(review),
    renderHeadings(review),
    renderSetAside(report),
    renderNotes(review),
    renderPageCheck(shortName, review.baseText, pageCheck),
    renderToCheck(report),
    renderOutside(review),
    renderFingerprints(review),
    renderRegister(review),
    renderSigning(review),
  ];
  return renderPage(`Review the definition of ${body?.title ?? shortName}`, `<div class="definition-review">\n${sections.join("\n")}\n</div>`, registers, "", "", { ...masthead, review: true });
}

/**
 * The page's own contents, beside its sections: each section by name, with how much it holds, and what in it
 * still asks for the lawyer in the attention colour. The page is long; this is how the lawyer moves through it.
 */
function renderSteps({ trial }: DefinitionUnderReview, pageCheck: PageCheckOnPage): string {
  const report = trial.report;
  const state = pageCheck.kind === "state" ? pageCheck.state : undefined;
  const toCompare = state?.kind === "finished" ? state.flagged.filter(({ page }) => !state.compared.has(page)).length : 0;
  const toCheck = (report?.spacingFixes ?? []).length + (report?.footnoteMarkers ?? []).length + (report?.readAsText ?? []).length + (report?.skippedLabels ?? []).length;
  const count = (n: number | undefined) => (n === undefined || n === 0 ? "" : ` <span class="count">${n}</span>`);
  const items = [
    `<a href="#trial">Trial build</a>${trial.passed ? "" : ` <span class="count attention">failed</span>`}`,
    `<a href="#headings">Headings found</a>${count(report?.headings?.length)}`,
    `<a href="#set-aside">Lines set aside</a>${count((report?.setAside ?? []).reduce((sum, { taken }) => sum + taken.length, 0))}`,
    `<a href="#notes">Notes and front matter</a>`,
    `<a href="#page-check">Page check</a>${toCompare > 0 ? ` <span class="count attention">${toCompare} to compare</span>` : state?.kind === "running" ? ` <span class="count">reading</span>` : ""}`,
    `<a href="#to-check">To check against the PDF</a>${count(toCheck)}`,
    `<a href="#outside">Outside references</a>`,
    `<a href="#fingerprints">What was reviewed</a>`,
    `<a href="#register">The register</a>`,
    `<a href="#signing">Sign</a>`,
  ];
  return `<nav class="review-steps" aria-label="Sections of this review">\n<ol>\n${items.map((item) => `<li>${item}</li>`).join("\n")}\n</ol>\n</nav>`;
}

/**
 * What is left to turn on a body of law the Library holds but does not serve
 * (issue #173): each step done or not, the page check's counts as its section
 * shows them, and a link to where each step is done; and, for the page's one
 * line, how many steps are done and which is next.
 */
function renderChecklist({ trial, baseText, registerSigned }: DefinitionUnderReview, pageCheck: PageCheckOnPage): { summary: string; section: string } {
  const state = pageCheck.kind === "state" ? pageCheck.state : undefined;
  let pagesDone = !baseText?.isPdf && baseText !== undefined;
  let comparing = "wait for the page check";
  let pages = baseText?.isPdf === false ? "Pages to compare: none, as the base text is not a PDF." : `Pages to compare: <a href="#page-check">the page check</a> has not finished.`;
  if (state?.kind === "finished") {
    const done = state.flagged.filter(({ page }) => state.compared.has(page)).length;
    pagesDone = done === state.flagged.length;
    comparing = `compare ${state.flagged.length - done === 1 ? "1 flagged page" : `${state.flagged.length - done} flagged pages`}`;
    const links = state.flagged.map(({ page }) => `<li><a href="#${flaggedPageAnchorOf(page)}">Page ${page}</a>${state.compared.has(page) ? ", compared" : ""}</li>`);
    pages = state.flagged.length === 0 ? "Pages to compare: none flagged." : `Pages to compare: ${done} of ${state.flagged.length} done.\n<ul class="pages">\n${links.join("\n")}\n</ul>`;
  } else if (state?.kind === "running") pages = `Pages to compare: <a href="#page-check">the page check</a> is still reading the PDF.`;
  const ready = baseText !== undefined && trial.passed && pagesDone;
  const sign = registerSigned
    ? "Amendment register signed."
    : ready
      ? `<a href="#signing">Sign the amendment register</a> with your passphrase.`
      : "Sign the amendment register, once the steps above are done.";
  // Each step: whether it is done, what the list says of it, and what the page's one line calls it when it is next.
  const steps: [done: boolean, html: string, next: string][] = [
    [
      baseText !== undefined,
      baseText !== undefined ? "Base PDF signed." : "Sign the base PDF at a terminal: <code>npm run passphrase -- sign &lt;the PDF&gt;</code>. Until its signature verifies, nothing below can be done.",
      "sign the base PDF",
    ],
    [trial.passed, `Trial build ${trial.passed ? "passed." : `failed: see <a href="#trial">the trial build</a>.`}`, "fix the trial build"],
    [pagesDone, pages, comparing],
    [registerSigned, sign, "sign the amendment register"],
    [false, "Restart the tool: Ctrl+C, then <code>npm start</code>.", "restart the tool"],
  ];
  const done = steps.filter(([isDone]) => isDone).length;
  const next = steps.find(([isDone]) => !isDone)?.[2];
  return {
    summary: `${done} of ${steps.length} steps done. Next: ${next}.`,
    section: `<section class="checklist">
<h2>To turn it on</h2>
<progress value="${done}" max="${steps.length}">${done} of ${steps.length}</progress>
<ol>
${steps.map(([isDone, html]) => `<li class="${isDone ? "done" : "to-do"}"><span class="tick" aria-hidden="true">${isDone ? "✓" : "○"}</span> ${html}</li>`).join("\n")}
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
    trial.failures.length === 0 ? "" : `\n<ul class="failures">\n${trial.failures.map((failure) => `<li>${escapeHtml(describeFailure(failure))}</li>`).join("\n")}\n</ul>`;
  return `<section class="trial" id="trial">
<h2>Trial build ${trial.passed ? `<span class="chip served">Passed</span>` : `<span class="chip flagged">Failed</span>`}</h2>${failures}
${more(
  "A fresh run of the split, made when this page opened. It serves nothing.",
  `<p class="not-library">Run again now, when this page was opened. It vouches for nothing and serves nothing; nothing on this page is in the Library.</p>
<p>This page is offered because:</p>
<ul class="offered">
${offeredBecause.map((reason) => `<li>${escapeHtml(reason)}</li>`).join("\n")}
</ul>`,
)}
</section>`;
}

function renderHeadings({ shortName, trial, baseText }: DefinitionUnderReview): string {
  const headings = trial.report?.headings;
  if (headings === undefined) return `<section class="headings" id="headings">\n<h2>Headings found</h2>\n<p class="problem">The split did not run, so no heading was found.</p>\n</section>`;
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
<h2>Headings found</h2>
${more(`${headings.length === 1 ? "1 heading" : `${headings.length} headings`}, in order, each with its page.`, `<p>${note}</p>`)}
<ol class="headings">
${headings.map(item).join("\n")}
</ol>
</section>`;
}

function describeHeading({ kind, level, number, title }: HeadingFound): string {
  return `${level} ${number}. ${title}${kind === "rule group" ? ", a rule group" : ""}`;
}

function renderSetAside(report: BaseTextReport | undefined): string {
  const rules = report?.setAside ?? [];
  const groups = rules.map(
    ({ kind, rule, taken }) => `<article class="rule" data-rule="${escapeHtml(rule.name)}">
<h3>${escapeHtml(rule.name)}</h3>
<p class="label">${escapeHtml(kind)}, ${rule.pages ? `pages ${rule.pages.first}–${rule.pages.last}` : "every page"}; ${taken.length === 1 ? "1 line" : `${taken.length} lines`} with words taken</p>
${taken.length === 0 ? "" : `<ul class="lines">\n${taken.map(({ page, line, words }) => `<li>Page ${page}, line ${line}: <q>${escapeHtml(words)}</q></li>`).join("\n")}\n</ul>`}
</article>`,
  );
  return `<section class="set-aside" id="set-aside">
<h2>Lines set aside</h2>
${more("Lines a declared rule left out of the text. Read each one.", `<p>Every line a declared rule set aside, in full, under the rule that took it. These lines are in neither reading, so the mechanical check cannot see a word of the law among them: read each one.</p>`)}
${rules.length === 0 ? `<p class="nothing-found">No declared rule sets lines aside.</p>` : groups.join("\n")}
</section>`;
}

function renderNotes({ trial }: DefinitionUnderReview): string {
  const body = trial.body;
  const inText = trial.report?.compilersNotesInText ?? [];
  const whole = body
    ? `${list("Front matter", body.frontMatter)}\n${list("Compiler's notes set aside by whole lines", body.compilersNotes)}`
    : `<p class="problem">The front matter and the compiler's notes set aside by whole lines are shown once the trial build passes. Their lines are under "Lines set aside".</p>`;
  return `<section class="notes" id="notes">
<h2>The compiler's notes and the front matter</h2>
<p>In full: none of them is part of a provision's words.</p>
${whole}
${list("Compiler's notes found inside provisions", inText.map(({ address, page, markName, words }) => `${address}, page ${page} (${markName}): ${words}`))}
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
<p class="not-library">OCR's words are machine-read, for comparison only: they are never the Library's text, never served or given to an agent, and nothing here is kept once the tool stops.</p>`,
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
  const { flagged, compared, pages } = state;
  const toCompare = flagged.filter(({ page }) => !compared.has(page)).length;
  const standing =
    flagged.length === 0
      ? ""
      : toCompare === 0
        ? `\n<p class="approved">Every flagged page has been compared.</p>`
        : `\n<p class="problem">${toCompare === 1 ? "1 flagged page is" : `${toCompare} flagged pages are`} still to be compared.</p>`;
  const chip = flagged.length === 0 ? "" : toCompare === 0 ? ` <span class="chip served">Compared</span>` : ` <span class="chip flagged">${toCompare} flagged</span>`;
  return `<section class="page-check" id="page-check">
${intro(chip)}
<p class="progress">Page check: finished. ${pages} ${pages === 1 ? "page" : "pages"} read; ${flagged.length === 0 ? "none" : flagged.length} flagged.</p>${standing}
${flagged.map((page) => renderFlaggedPage(shortName, { file: state.file, sha256: pdf.sha256 }, page, compared.has(page.page))).join("\n")}
</section>`;
}

function renderFlaggedPage(shortName: string, pdf: { file: string; sha256: string }, { page, reading, machineRead, whole }: FlaggedPage, compared: boolean): string {
  const words = machineRead.map(({ text, unfound }) => (unfound ? `<mark class="unfound">${escapeHtml(text)}</mark>` : escapeHtml(text))).join("");
  const why = whole
    ? `<p class="label">${escapeHtml(whole)}</p>`
    : `<p class="label">Marked: the words OCR sees that the reading does not have at that place.</p>`;
  const mark = compared
    ? ""
    : `<form method="post" action="${escapeHtml(pageComparedPathOf(shortName))}"><input type="hidden" name="pdf" value="${escapeHtml(pdf.sha256)}"><input type="hidden" name="page" value="${page}"><button type="submit">I have compared page ${page}</button></form>`;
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
  return `<article class="flagged-page" id="${flaggedPageAnchorOf(page)}" data-page="${page}"${compared ? " data-compared" : ""}>
<div class="flagged-head">
<h3>Page ${page} ${compared ? `<span class="chip served">Compared</span>` : `<span class="chip flagged">Flagged</span>`}</h3>
${mark}
</div>${lookFor}
<div class="beside">
<img loading="lazy" src="${escapeHtml(pageImagePathOf(shortName, pdf.sha256, page))}" alt="Page ${page} of ${escapeHtml(pdf.file)}">
<div>
<h4>The words read from the page</h4>
<pre class="reading">${escapeHtml(reading)}</pre>
<h4>Machine-read by OCR, for comparison only</h4>
${why}
<div class="machine-read">${words}</div>
</div>
</div>
</article>`;
}

function renderToCheck(report: BaseTextReport | undefined): string {
  return `<section class="to-check" id="to-check">
<h2>To check against the PDF</h2>
${list("Spacing fixes", (report?.spacingFixes ?? []).map(({ page, printed, reads }) => `Page ${page}: "${printed}" read as "${reads}"`))}
${list("Footnote markers dropped", (report?.footnoteMarkers ?? []).map(({ page, printed, marker }) => `Page ${page}: "${marker}" dropped from "${printed}"`))}
${list("Headings read as a sentence's next line", (report?.readAsText ?? []).map(({ page, line, words }) => `Page ${page}, line ${line}: ${words}`))}
${list("Inciso labels that skip ahead", (report?.skippedLabels ?? []).map(({ number, label, follows }) => `${number} ${label} follows ${follows}`))}
</section>`;
}

function renderOutside({ trial, outside }: DefinitionUnderReview): string {
  const found = trial.report?.crossReferences?.outside !== undefined;
  const content = !found
    ? `<p class="problem">References are found once the trial build passes.</p>`
    : outside.length === 0
      ? `<p class="nothing-found">None.</p>`
      : `<ul class="outside">\n${outside.map(({ body, count }) => `<li data-body="${escapeHtml(body)}">${escapeHtml(body)}: ${count === 1 ? "1 reference" : `${count} references`}</li>`).join("\n")}\n</ul>`;
  return `<section class="outside" id="outside">
<h2>Bodies of law the Library does not hold</h2>
<p>References to them, counted by body of law: what this body of law leans on.</p>
${content}
</section>`;
}

function renderFingerprints({ definitionSha256, baseText }: DefinitionUnderReview): string {
  return `<section class="fingerprints" id="fingerprints">
<h2>What was reviewed</h2>
<dl>
<dt>Definition</dt><dd>${definitionSha256 === undefined ? "could not be read" : `definition.json, SHA-256 fingerprint <code>${escapeHtml(definitionSha256)}</code>`}</dd>
<dt>Base text</dt><dd>${baseText === undefined ? "could not be read" : `${escapeHtml(baseText.file)}, SHA-256 fingerprint <code>${escapeHtml(baseText.sha256)}</code>, signed on ${escapeHtml(baseText.signedOn)}`}</dd>
</dl>
</section>`;
}

/**
 * The form where the lawyer types the passphrase to sign the register. It
 * sends back the fingerprints the page showed, so a definition, base text or
 * register changed since is not signed.
 */
function renderSigning({ shortName, trial, definitionSha256, baseText, register }: DefinitionUnderReview): string {
  const heading = `<h2>Sign the amendment register</h2>`;
  if (!trial.passed || definitionSha256 === undefined || baseText === undefined || register.kind === "problem" || register.problem !== undefined) {
    return `<section class="signing" id="signing">
${heading}
<p class="problem">The register can be signed here once the trial build passes and the register above can be signed.</p>
</section>`;
  }
  const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${escapeHtml(value)}">`;
  return `<section class="signing" id="signing">
${heading}
${more(
  "Signing vouches for the register, the definition and the base text shown above.",
  `<p>Signing vouches for the register above, with the definition and the base text by the fingerprints under "What was reviewed". It is accepted only once the page check has finished and every flagged page is marked as compared. The body of law is served when the tool is next started.</p>`,
)}
<form class="sign" method="post" action="${escapeHtml(signPathOf(shortName))}">
${hidden("definition", definitionSha256)}
${hidden("pdf", baseText.sha256)}
${hidden("register", register.fingerprint)}
<label>Passphrase <input type="password" name="passphrase" autocomplete="off" required></label>
<button type="submit">Sign register no. ${register.register.number}</button>
</form>
</section>`;
}

/** What the lawyer is told after signing on the review page, or after a signing is refused. */
export function renderSigningAnswer(shortName: string, outcome: { signed: boolean; message: string }, registers: RegisterLine[], masthead: Masthead): string {
  return renderPage(
    outcome.signed ? "Signed" : "Not signed",
    `<p class="${outcome.signed ? "approved" : "problem"}">${escapeHtml(outcome.message)}</p>
<p><a class="button" href="${escapeHtml(definitionReviewPathOf(shortName))}">Back to the review page</a></p>`,
    registers,
    "",
    "",
    { ...masthead, review: true },
  );
}

function renderRegister({ register: toSign }: DefinitionUnderReview): string {
  if (toSign.kind === "problem") return `<section class="register" id="register">\n<h2>The amendment register as it will be signed</h2>\n<p class="problem">${escapeHtml(toSign.problem)}</p>\n</section>`;
  const { register, language, problem } = toSign;
  const base = register.baseTexts[language];
  const laws = register.laws.map((law) => {
    const { touches, link } = describeLaw(law, language);
    return `<li>${escapeHtml(touches)}<br><a href="${escapeHtml(link)}" rel="noreferrer">${escapeHtml(link)}</a></li>`;
  });
  return `<section class="register" id="register">
<h2>The amendment register as it will be signed</h2>
${problem === undefined ? "" : `<p class="problem">${escapeHtml(problem)}</p>`}
<dl>
<dt>Register number</dt><dd>${register.number}</dd>
<dt>Base text (${escapeHtml(language)})</dt><dd>${base ? `${escapeHtml(base.file)}, SHA-256 fingerprint <code>${escapeHtml(base.sha256)}</code>` : "none"}</dd>
<dt>Provision identities</dt><dd>${register.identities.length}</dd>
</dl>
${laws.length === 0 ? `<p>Laws: none.</p>` : `<p>Laws (${laws.length}), latest last:</p>\n<ul class="laws">\n${laws.join("\n")}\n</ul>`}
</section>`;
}
