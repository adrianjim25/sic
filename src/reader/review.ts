// The review page (issue #13): where the lawyer reads an amendment record's
// draft beside the law's scan, and approves it by typing the passphrase. A
// second, independent draft of the same wording, where there is one, is shown
// beside the first with the words where they differ marked, to direct the
// lawyer's attention. Neither draft is Library text: approving signs the
// record's own wording, and the build applies it at the next start.

import type { Paragraph } from "../library/build.ts";
import type { RegisterLine } from "../library/served.ts";
import type { OperationUnderReview, RecordName, RecordUnderReview } from "../library/review.ts";
import { renderDefinitionList } from "./definition-review.ts";
import { escapeHtml, renderPage, type Masthead } from "./page.ts";

export function reviewPathOf({ shortName, name }: RecordName): string {
  return `/review/${shortName}/${name}`;
}

/** A body of law by its title, as the pages name it (issue #176). */
function titleOf(masthead: Masthead, shortName: string): string {
  return masthead.bodies.find((b) => b.shortName === shortName)?.title ?? shortName;
}

/** The list of amendment records, each linking to its review page, followed by the definitions to review (issue #88). */
export function renderRecordList(records: (RecordName & { law?: string })[], definitions: string[], registers: RegisterLine[], masthead: Masthead): string {
  const content =
    records.length === 0
      ? `<p class="nothing-found">No amendment record is in the library's amendments folder.</p>`
      : `<ul class="records">
${records
  .map((r) => `<li><a href="${escapeHtml(reviewPathOf(r))}">${escapeHtml(r.law ?? `${r.shortName}/${r.name}.json`)}</a> for ${escapeHtml(titleOf(masthead, r.shortName))}${r.law === undefined ? " (could not be read)" : ""}</li>`)
  .join("\n")}
</ul>`;
  const head = `<div class="page-head"><h1>Review</h1></div>
<p class="summary-line">What waits for you before it is served: open a record to read it against the law's scan and approve it, or a body of law to check and sign it.</p>
<h2>Amendment records</h2>`;
  return renderPage("Review", `${head}\n${content}\n${renderDefinitionList(definitions, masthead.bodies)}`, registers, "", "", { ...masthead, review: true });
}

/**
 * One record's review page: the draft, with any second draft, beside the scan's pages, and the form that approves it.
 * `names` heads each provision the Library holds as the Reader heads it (its provision word, number and title), by its identity.
 */
export function renderReviewPage(review: RecordUnderReview, scanPages: number, registers: RegisterLine[], masthead: Masthead, names: ReadonlyMap<string, string> = new Map()): string {
  const { record } = review;
  const path = reviewPathOf(review);
  const notes: string[] = [];
  if (review.scan.kind === "missing") notes.push(`The scan the record names, ${record.scan.file}, is not beside the record, so the wording cannot be read against it or approved.`);
  if (review.scan.kind === "differs") {
    notes.push(
      `The scan beside the record, ${record.scan.file}, is not the one the record names: its SHA-256 fingerprint is ${review.scan.sha256}, and the record names ${record.scan.sha256}. The wording cannot be approved against it.`,
    );
  }
  notes.push(...review.approvalProblems);
  for (const skip of review.skipped) notes.push(`Not approved here: ${skip}`);
  if (review.secondDraftProblem !== undefined) notes.push(`The second draft beside the record could not be shown: ${review.secondDraftProblem}`);

  const canApprove = review.scan.kind === "matches" && review.operations.length > 0;
  const form = canApprove
    ? `<form class="approve" method="post" action="${escapeHtml(path)}/approve">
${review.operations.map((o) => `<input type="hidden" name="fingerprint" value="${escapeHtml(o.fingerprint)}">`).join("\n")}
<p>Approving signs the record's wording above, exactly as shown, for each provision, against this scan. Any later edit to the record withdraws the approval. It applies when the tool is next started.</p>
<label>Passphrase <input type="password" name="passphrase" autocomplete="off" required></label>
<button type="submit">Approve the wording</button>
</form>`
    : "";

  const waiting = review.operations.filter((o) => o.approvedOn === undefined).length;
  const standing =
    review.operations.length === 0
      ? ""
      : waiting === 0
        ? `<span class="chip served">All approved</span>`
        : `<span class="chip waiting">${waiting === review.operations.length ? "" : `${waiting} of ${review.operations.length} `}waiting for approval</span>`;
  const draft = `<section class="draft">
<h2>${escapeHtml(record.law)} for ${escapeHtml(titleOf(masthead, record.bodyOfLaw))}</h2>
<p class="summary-line">${standing} <span>${waiting === 0 ? "Nothing here waits for you." : "Read each wording against the scan beside it, then approve at the foot of this column."}</span></p>
<details class="more"><summary>The record</summary>
<dl class="record">
<dt>Law approved on</dt><dd><time datetime="${escapeHtml(record.lawApprovedOn)}">${escapeHtml(record.lawApprovedOn)}</time></dd>
<dt>Effective date</dt><dd>${escapeHtml(record.effectiveDate)}</dd>
<dt>PDF on SUTRA</dt><dd><a href="${escapeHtml(record.pdf)}" rel="noreferrer">${escapeHtml(record.pdf)}</a></dd>
<dt>Scan</dt><dd>${escapeHtml(record.scan.file)}, SHA-256 fingerprint <code>${escapeHtml(record.scan.sha256)}</code></dd>
</dl>
<p class="not-library">Neither draft on this page is Library text. Approving signs the record's own wording; the second draft is shown only to mark where the two differ.</p>
</details>
${notes.map((n) => `<p class="problem">${escapeHtml(n)}</p>`).join("\n")}
${review.operations.map((o) => renderOperation(o, names)).join("\n")}
${form}
</section>`;

  const pages = Array.from({ length: scanPages }, (_, i) => i + 1);
  const scan = `<section class="scan">
<h2>The law's scan <span class="pages">${scanPages === 1 ? "1 page" : `${scanPages} pages`}</span></h2>
${
  review.scan.kind !== "matches"
    ? `<p class="problem">No page of the scan is shown.</p>`
    : pages.map((page) => `<img src="${escapeHtml(path)}/scan/${page}.png" alt="Page ${page} of ${escapeHtml(record.scan.file)}">`).join("\n")
}
</section>`;

  return renderPage(`Review ${record.law}`, `<div class="review">\n${draft}\n${scan}\n</div>`, registers, "", "", { ...masthead, review: true });
}

/** The answer to an approval: what was done, or why nothing was. */
export function renderApprovalAnswer(review: RecordName & { law?: string }, outcome: { approved: boolean; message: string }, registers: RegisterLine[], masthead: Masthead): string {
  return renderPage(
    outcome.approved ? "Approved" : "Not approved",
    `<p class="${outcome.approved ? "approved" : "problem"}">${escapeHtml(outcome.message)}</p>\n<p><a class="button" href="${escapeHtml(reviewPathOf(review))}">Back to the review page</a></p>`,
    registers,
    "",
    "",
    { ...masthead, review: true },
  );
}

function renderOperation({ operation, fingerprint, approvedOn, second }: OperationUnderReview, names: ReadonlyMap<string, string>): string {
  const state =
    approvedOn === undefined
      ? `<p class="state not-approved"><span class="chip waiting">Waiting for approval</span> <span>Not approved: this ${operation.operation === "renumber" ? "renumbering" : "wording"} is a draft.</span></p>`
      : `<p class="state approved"><span class="chip served">Approved</span> <span>against the scan on <time datetime="${escapeHtml(approvedOn)}">${escapeHtml(approvedOn)}</time>.</span></p>`;
  if (operation.operation === "renumber") {
    // The whole map, since approving it signs the whole map (issue #15).
    const moves = operation.map.map(
      (e) =>
        `<li>${escapeHtml(e.addressAtTheTime)} [${escapeHtml(e.identity)}] becomes ${escapeHtml(e.becomes)}${e.after === undefined ? "" : `, placed after [${escapeHtml(e.after)}]`}</li>`,
    );
    return `<article class="operation" data-operation="renumber" data-fingerprint="${escapeHtml(fingerprint)}">
<h3>Renumbers, all at once (${escapeHtml(operation.language)})</h3>
${state}
<p class="label">The record's renumbering map, ${escapeHtml(operation.transcribedBy)}: what approving signs, as a whole</p>
<ul class="renumbering">
${moves.join("\n")}
</ul>
</article>`;
  }
  const marks = second === undefined ? undefined : differences(operation.wording, second.wording);
  // The provision by the name the lawyer knows it by; the exact operation, with its identity, in small beneath.
  const what =
    operation.operation === "add"
      ? `Adds ${escapeHtml(operation.identity)} after ${escapeHtml(operation.after)} (${escapeHtml(operation.language)}), headed “${escapeHtml(operation.title)}”`
      : `Replaces the wording of ${escapeHtml(operation.identity)} (${escapeHtml(operation.language)})`;
  const name = names.get(operation.identity) ?? (operation.operation === "add" ? `A new provision: ${operation.title}` : undefined);
  const heading = name === undefined ? `<h3>${what}</h3>` : `<h3>${escapeHtml(name)}</h3>\n<p class="identity">${what}</p>`;
  const differing = marks === undefined ? undefined : Math.max(marks.first.size, marks.second.size);
  const secondDraft =
    second === undefined
      ? ""
      : `<div class="wording second">
<p class="label">Second draft, ${escapeHtml(second.transcribedBy)}: shown only for comparison</p>
${renderWording(second.wording, marks?.second)}
</div>`;
  const compared = differing === 0 ? `\n<details class="second-draft"><summary>Show the second draft</summary>\n${secondDraft}\n</details>` : second === undefined ? "" : `\n${secondDraft}`;
  const drafts =
    second === undefined || differing === undefined
      ? ""
      : differing === 0
        ? `\n<p class="drafts agree">The second draft, ${escapeHtml(second.transcribedBy)}, reads the same, word for word.</p>`
        : `\n<p class="drafts differ"><span class="chip flagged">${differing === 1 ? "1 word differs" : `${differing} words differ`}</span> The two drafts differ at the marked words. Read those against the scan first.</p>`;
  const tooLong = second !== undefined && marks === undefined ? `\n<p class="problem">The drafts are too long to mark where they differ; read both in full.</p>` : "";
  return `<article class="operation" data-identity="${escapeHtml(operation.identity)}" data-fingerprint="${escapeHtml(fingerprint)}">
${heading}
${state}${tooLong}${drafts}
<div class="wordings"${differing === 0 || second === undefined ? "" : " data-two"}>
<div class="wording first">
<p class="label">The record's draft, ${escapeHtml(operation.transcribedBy)}: what approving signs</p>
${renderWording(operation.wording, marks?.first)}
</div>${compared}
</div>
</article>`;
}

/** Paragraphs as the Reader indents them, with the words at the given places in the draft marked. */
function renderWording(wording: Paragraph[], marked: Set<number> | undefined): string {
  let at = 0;
  return wording
    .map((p) => {
      // An inciso is left unprinted only when the words' own first word is that whole inciso, so nothing is
      // hidden that the words do not show: "(a)" before "(a) En general", never "(a)(1)" before "(1) …". This
      // holds whether or not the drafts were compared. One that differs between the drafts is printed, marked.
      const all = tokensOf(p);
      const tokens = all.flatMap((token, index) => {
        const differs = marked?.has(at++) === true;
        if (index === 0 && p.inciso !== undefined && !differs && all[1] === p.inciso) return [];
        const html = escapeHtml(token);
        return [differs ? `<mark class="differs">${html}</mark>` : html];
      });
      return `<p class="depth-${Math.min(p.depth, 4)}">${tokens.join(" ")}</p>`;
    })
    .join("\n");
}

function tokensOf(p: Paragraph): string[] {
  const words = p.words.split(/\s+/).filter((w) => w !== "");
  return p.inciso === undefined ? words : [p.inciso, ...words];
}

// Comparing two drafts takes time and memory in proportion to the product of their lengths.
const LONGEST_COMPARISON = 4_000_000;

/**
 * The places, counted word by word through each draft, of the words that are
 * not part of the longest run of words the two drafts share in order. An
 * inciso's label counts as a word. Undefined when the drafts are too long to
 * compare.
 */
function differences(first: Paragraph[], second: Paragraph[]): { first: Set<number>; second: Set<number> } | undefined {
  const a = first.flatMap(tokensOf);
  const b = second.flatMap(tokensOf);
  if (a.length * b.length > LONGEST_COMPARISON) return undefined;
  const width = b.length + 1;
  // shared[i * width + j]: how many words a[i..] and b[j..] share in order.
  const shared = new Uint32Array((a.length + 1) * width);
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      shared[i * width + j] = a[i] === b[j] ? shared[(i + 1) * width + j + 1] + 1 : Math.max(shared[(i + 1) * width + j], shared[i * width + j + 1]);
    }
  }
  const marks = { first: new Set<number>(), second: new Set<number>() };
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
    } else if (shared[(i + 1) * width + j] >= shared[i * width + j + 1]) {
      marks.first.add(i++);
    } else {
      marks.second.add(j++);
    }
  }
  while (i < a.length) marks.first.add(i++);
  while (j < b.length) marks.second.add(j++);
  return marks;
}
