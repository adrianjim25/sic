// The review page (issue #13): where the lawyer reads an amendment record's
// draft beside the law's scan, and approves it by typing the passphrase. The
// tool's own OCR of the scan (issue #191, 2c) is shown beside the draft with
// the words where they differ marked, to direct the lawyer's attention. Neither
// is Library text: approving signs the record's own wording, and the Library is
// built again with it at once.

import type { Paragraph } from "../library/build.ts";
import type { RegisterLine } from "../library/served.ts";
import type { OperationUnderReview, RecordName, RecordUnderReview } from "../library/review.ts";
import { type Inbox, type InboxItem, type ItemState, type NextAction, type Standing, waitingCount } from "../library/inbox.ts";
import { escapeHtml, renderPage, withWaitingCount, type Masthead } from "./page.ts";

export function reviewPathOf({ shortName, name }: RecordName): string {
  return `/review/${shortName}/${name}`;
}

/** A body of law by its title, as the pages name it (issue #176). */
function titleOf(masthead: Masthead, shortName: string): string {
  return masthead.bodies.find((b) => b.shortName === shortName)?.title ?? shortName;
}

/** The chip that names an item's state. */
export function stateChip(state: ItemState): string {
  const kind = state === "In force" ? "served" : state === "Problem" ? "flagged" : state === "Needs you" ? "waiting" : "";
  return `<span class="chip${kind === "" ? "" : ` ${kind}`}">${escapeHtml(state)}</span>`;
}

/** A fold that holds what is never the instruction: fingerprints, file paths and the tool's exact words (issue #191, 1h). */
export function detailsFold(lines: string[]): string {
  return lines.length === 0 ? "" : `<details class="more"><summary>Details</summary>\n${lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("\n")}\n</details>`;
}

function renderAction(action: NextAction): string {
  const hidden = (fields: [string, string][]) => fields.map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`).join("");
  switch (action.kind) {
    case "open":
      return `<a class="button" href="${escapeHtml(action.href)}">${escapeHtml(action.label)}</a>`;
    case "copy":
      // The request names a recipe by its file, so the words themselves sit under Details; the button copies them.
      return `<button type="button" class="copy-request" data-copy="${escapeHtml(action.text)}">${escapeHtml(action.label)}</button>
<details class="more"><summary>The request</summary><textarea readonly rows="4">${escapeHtml(action.text)}</textarea></details>`;
    case "press":
      return `<form class="watch-edit" method="post" action="${escapeHtml(action.path)}">${hidden(action.fields)}${
        action.ask ? `<label>${escapeHtml(action.ask.label)} <input name="${escapeHtml(action.ask.name)}" required autocomplete="off"></label>` : ""
      }<button type="submit">${escapeHtml(action.label)}</button></form>`;
    case "sign received":
      return `<form class="sign-received" method="post" action="/sign-received">${hidden([["file", action.file], ["pdf", action.sha256]])}<label>Passphrase <input type="password" name="passphrase" autocomplete="off" required></label><button type="submit">Sign as received</button></form>`;
  }
}

function renderItem(item: InboxItem, chip = true): string {
  return `<li class="item" data-state="${escapeHtml(item.state)}">
<div class="item-head">${chip ? `${stateChip(item.state)} ` : ""}<strong>${escapeHtml(item.title)}</strong>${item.body === undefined ? "" : ` <span class="body">${escapeHtml(item.body)}</span>`}</div>
<p>${escapeHtml(item.says)}</p>
${item.actions.length === 0 ? "" : `<div class="actions">${item.actions.map(renderAction).join("\n")}</div>`}
${detailsFold(item.details)}
</li>`;
}

/** One group of the inbox. `folded` are items shown under one line that opens, counted as one; `chip` false leaves out each item's state where the heading already says it. */
function group(heading: string, className: string, items: InboxItem[], none: string, folded: { summary: string; items: InboxItem[] } = { summary: "", items: [] }, chip = true): string {
  const fold = folded.items.length === 0 ? "" : `\n<details class="notices-fold"><summary>${escapeHtml(folded.summary)}</summary>\n<ul class="inbox">\n${folded.items.map((item) => renderItem(item)).join("\n")}\n</ul>\n</details>`;
  return `<section class="${className}">
<h2>${heading} <span class="count">${items.length + (fold === "" ? 0 : 1)}</span></h2>
${items.length === 0 ? (fold === "" ? `<p class="nothing-found">${none}</p>` : "") : `<ul class="inbox">\n${items.map((item) => renderItem(item, chip)).join("\n")}\n</ul>`}${fold}
</section>`;
}

/** The Review inbox (issue #191): what needs the lawyer, what is on its way, and what is in force, each item with its next action. */
export function renderInbox(inbox: Inbox, registers: RegisterLine[], masthead: Masthead): string {
  const waiting = waitingCount(inbox);
  const head = `<div class="page-head"><h1>Review</h1></div>
<p class="summary-line">${waiting === 0 ? "Nothing waits for you." : `${waiting === 1 ? "1 item waits" : `${waiting} items wait`} for you.`} Each item says what it needs, with its next step.</p>`;
  const sections = [
    head,
    ...(inbox.problems.length === 0 ? [] : [group("Problem", "problems", inbox.problems, "")]),
    group("Needs you", "needs-you", inbox.needsYou, "Nothing needs you.", {
      summary: `${inbox.notices.length === 1 ? "1 measure the watch found names" : `${inbox.notices.length} measures the watch found name`} a body of law you hold. Open to follow or dismiss each.`,
      items: inbox.notices,
    }),
    // The heading says where these stand, so no item repeats it.
    group("Coming, nothing to do yet", "coming", inbox.coming, "No followed bill is on its way.", undefined, false),
    `<details class="done-fold"><summary><h2>Done <span class="count">${inbox.done.length}</span></h2></summary>
${inbox.done.length === 0 ? `<p class="nothing-found">Nothing is in force yet.</p>` : `<ul class="inbox">\n${inbox.done.map((item) => renderItem(item)).join("\n")}\n</ul>`}
</details>`,
  ];
  return withWaitingCount(renderPage("Review", `<div class="inbox-page">\n${sections.join("\n")}\n</div>`, registers, "", "", { ...masthead, review: true }), waiting);
}

/** The answer to a button in the inbox that changed nothing: why. */
export function renderInboxAnswer(message: string, registers: RegisterLine[], masthead: Masthead): string {
  return renderPage("Not changed", `<p class="problem">${escapeHtml(message)}</p>\n<p><a class="button" href="/review">Back to Review</a></p>`, registers, "", "", { ...masthead, review: true });
}

/**
 * One record's review page: the draft, with the tool's reading of the scan, beside the scan's pages, and the form that approves it.
 * `names` heads each provision the Library holds as the Reader heads it (its provision word, number and title), by its identity.
 */
export function renderReviewPage(
  review: RecordUnderReview,
  scanPages: number,
  registers: RegisterLine[],
  masthead: Masthead,
  standing: Standing,
  names: ReadonlyMap<string, string> = new Map(),
  before: ReadonlyMap<string, Paragraph[]> = new Map(),
  scanReading?: { reading: true } | { problem: string },
): string {
  const { record } = review;
  const path = reviewPathOf(review);
  // Each note says what it means in plain words; file names, fingerprints and the tool's exact words go under Details.
  const notes: { says: string; details: string[] }[] = [];
  if (review.scan.kind === "missing") notes.push({ says: "The law's scan is not beside the record, so the wording cannot be read against it or approved.", details: [`The scan the record names: ${record.scan.file}`] });
  if (review.scan.kind === "differs") {
    notes.push({
      says: "The scan beside the record is not the one the record names, so the wording cannot be approved against it.",
      details: [`${record.scan.file}: its SHA-256 fingerprint is ${review.scan.sha256}, and the record names ${record.scan.sha256}.`],
    });
  }
  if (review.approvalProblems.length > 0) notes.push({ says: "Some approvals beside the record could not be used.", details: review.approvalProblems });
  if (review.skipped.length > 0) notes.push({ says: `${review.skipped.length === 1 ? "1 change" : `${review.skipped.length} changes`} in the record cannot be approved here.`, details: review.skipped.map((skip) => `Not approved here: ${skip}`) });
  if (standing.details.length > 0) notes.push({ says: "The tool did not apply this law when it last built the Library.", details: standing.details });
  if (scanReading !== undefined && "problem" in scanReading) notes.push({ says: "The tool could not read this scan; compare the wording with the scan yourself.", details: [scanReading.problem] });
  // Read in the background; the page's script says when it is read, and the approval form never waits for it.
  const reading =
    scanReading !== undefined && "reading" in scanReading
      ? `\n<p class="scan-reading" data-reading="${escapeHtml(path)}/scan-reading">The tool is reading the scan with OCR, to mark where it differs from the draft. Open this page again in a moment to see it; you can read and approve the draft meanwhile.</p>`
      : "";

  const canApprove = review.scan.kind === "matches" && review.operations.length > 0;
  const form = canApprove
    ? `<form class="approve" method="post" action="${escapeHtml(path)}/approve">
${review.operations.map((o) => `<input type="hidden" name="fingerprint" value="${escapeHtml(o.fingerprint)}">`).join("\n")}
<p>Approving signs the record's wording above, exactly as shown, for each provision, against this scan. Any later edit to the record withdraws the approval. Once you approve, the Library is built again at once, and the answer says where the law stands.</p>
<label>Passphrase <input type="password" name="passphrase" autocomplete="off" required></label>
<button type="submit">Approve the wording</button>
</form>`
    : "";

  // Where the law stands, first: until the register enters it, nothing on this page applies (issue #191, 1c).
  const register = review.inRegister
    ? ""
    : `\n<p class="not-in-register"><strong>Not in the amendment register.</strong> ${escapeHtml(record.law)} is not entered in the amendment register of ${escapeHtml(titleOf(masthead, record.bodyOfLaw))}, so nothing on this page applies until it is.</p>`;
  const draft = `<section class="draft">
<h2>${escapeHtml(record.law)} for ${escapeHtml(titleOf(masthead, record.bodyOfLaw))}</h2>${register}
<p class="summary-line">${stateChip(standing.state)} <span>${escapeHtml(standing.says)}</span></p>
<details class="more"><summary>Details: the record</summary>
<dl class="record">
<dt>Law approved on</dt><dd><time datetime="${escapeHtml(record.lawApprovedOn)}">${escapeHtml(record.lawApprovedOn)}</time></dd>
<dt>Effective date</dt><dd>${escapeHtml(record.effectiveDate)}</dd>
<dt>PDF on SUTRA</dt><dd><a href="${escapeHtml(record.pdf)}" rel="noreferrer">${escapeHtml(record.pdf)}</a></dd>
<dt>Scan</dt><dd>${escapeHtml(record.scan.file)}, SHA-256 fingerprint <code>${escapeHtml(record.scan.sha256)}</code></dd>
</dl>
<p class="not-library">Neither the draft nor the tool's reading of the scan is Library text. Approving signs the record's own wording; the reading, made by OCR, is shown only to mark where the two differ, and is never stored or served.</p>
</details>
${notes.map((n) => `<p class="problem">${escapeHtml(n.says)}</p>\n${detailsFold(n.details)}`).join("\n")}${reading}
${review.operations.map((o) => renderOperation(o, names, before)).join("\n")}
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
export function renderApprovalAnswer(review: RecordName & { law?: string }, outcome: { approved: boolean; message: string; details?: string[] }, registers: RegisterLine[], masthead: Masthead): string {
  return renderPage(
    outcome.approved ? "Approved" : "Not approved",
    `<p class="${outcome.approved ? "approved" : "problem"}">${escapeHtml(outcome.message)}</p>\n${detailsFold(outcome.details ?? [])}\n<p><a class="button" href="${escapeHtml(reviewPathOf(review))}">Back to the review page</a></p>`,
    registers,
    "",
    "",
    { ...masthead, review: true },
  );
}

function renderOperation({ operation, fingerprint, approvedOn, second }: OperationUnderReview, names: ReadonlyMap<string, string>, before: ReadonlyMap<string, Paragraph[]>): string {
  const state =
    approvedOn === undefined
      ? `<p class="state not-approved">${stateChip("Needs you")} <span>Not approved: this ${operation.operation === "renumber" ? "renumbering" : "wording"} is a draft.</span></p>`
      : `<p class="state approved"><span>Approved against the scan on <time datetime="${escapeHtml(approvedOn)}">${escapeHtml(approvedOn)}</time>.</span></p>`;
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
<p class="label">The scan, ${escapeHtml(second.transcribedBy)}: shown only for comparison</p>
${renderWording(second.wording, marks?.second)}
</div>`;
  const compared = differing === 0 ? `\n<details class="second-draft"><summary>Show the tool's reading of the scan</summary>\n${secondDraft}\n</details>` : second === undefined ? "" : `\n${secondDraft}`;
  const drafts =
    second === undefined || differing === undefined
      ? ""
      : differing === 0
        ? `\n<p class="drafts agree">The scan, ${escapeHtml(second.transcribedBy)}, reads the same, word for word.</p>`
        : `\n<p class="drafts differ"><span class="chip flagged">${differing === 1 ? "1 word differs" : `${differing} words differ`}</span> The draft and the tool's reading of the scan differ at the marked words. Read those against the scan first.</p>`;
  const tooLong = second !== undefined && marks === undefined ? `\n<p class="problem">The draft and the tool's reading of the scan are too long to mark where they differ; read both in full.</p>` : "";
  // The wording before, beside the wording after, so the lawyer sees what the change does (issue #191, 1c).
  const was = operation.operation === "add" ? undefined : before.get(operation.identity);
  const beforeColumn = `<div class="wording before">
<p class="label">Before: ${operation.operation === "add" ? "not in the text; this change adds it" : was === undefined ? "the Library does not hold this provision" : "the wording served now"}</p>
${was === undefined ? "" : renderWording(was, undefined)}
</div>
`;
  return `<article class="operation" data-identity="${escapeHtml(operation.identity)}" data-fingerprint="${escapeHtml(fingerprint)}">
${heading}
${state}${tooLong}${drafts}
<div class="wordings" data-two>
${beforeColumn}<div class="wording first">
<p class="label">After: the record's draft, ${escapeHtml(operation.transcribedBy)}, which approving signs</p>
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
      const tokens = tokensOf(p).map((token) => {
        const html = escapeHtml(token);
        return marked?.has(at++) === true ? `<mark class="differs">${html}</mark>` : html;
      });
      return `<p class="depth-${Math.min(p.depth, 4)}">${tokens.join(" ")}</p>`;
    })
    .join("\n");
}

/**
 * A paragraph's words, with its inciso's full label first unless the words open with that whole label, so
 * nothing is hidden that the words do not show: "(a) En general" once, but "(a)(1)" before "(1) …".
 */
function tokensOf(p: Paragraph): string[] {
  const words = p.words.split(/\s+/).filter((w) => w !== "");
  return p.inciso === undefined || words[0] === p.inciso ? words : [p.inciso, ...words];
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
