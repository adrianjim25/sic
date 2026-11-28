// The Reader's page: one continuous page of provision cards, each headed by
// its number and title. It shows only what the Library holds, and knows
// nothing about any one body of law. Each body of law says when its mechanical
// check ran and that it passed; one left out of the Library says why.

import { cardId, formatAddress, formatIdentity, provisionLink } from "../library/address.ts";
import type {
  BaseTextReport,
  BuiltBodyOfLaw,
  LibraryBuild,
  MechanicalCheck,
  NumberedText,
  Paragraph,
  Provision,
  RuleGroup,
  StructureUnit,
} from "../library/build.ts";
import { unitsEntered } from "../library/build.ts";
import type { StatusMark, TextStatus } from "../library/status.ts";
import { describeBill, describeOfficial, describeStatus, formatPages, markOf, textStatusOf } from "../library/status.ts";
import type { BodyOfLawWatch, Watch } from "../library/watch.ts";

export function renderReaderPage({ library, checkReport }: LibraryBuild, watch: Watch): string {
  const bodies = checkReport.bodiesOfLaw
    .map((report) => {
      const body = library.bodiesOfLaw.find((b) => b.shortName === report.shortName);
      return body && report.check?.passed ? renderBodyOfLaw(body, report.check, report.pdf !== undefined, watch.get(body.shortName)) : renderNotServed(report);
    })
    .join("\n");
  const empty = `<p class="empty">The Library holds no body of law yet.</p>`;
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Reader · Lex Workbench</title>
<link rel="stylesheet" href="/reader.css">
<script src="/reader.js" defer></script>
</head>
<body>
<header class="masthead"><span class="tool">Lex Workbench</span> <span class="place">Reader</span></header>
<main>
${checkReport.bodiesOfLaw.length > 0 ? bodies : empty}
</main>
</body>
</html>
`;
}

/** A body of law whose base text could not be read, split or checked: its name, and why none of its text is served. */
function renderNotServed(report: BaseTextReport): string {
  return `<section class="body-of-law not-served" data-body-of-law="${escapeHtml(report.shortName)}">
<h1>${escapeHtml(report.title)}</h1>
<p class="problem">No text of this body of law is served. ${escapeHtml(report.problem ?? "Its base text was not checked.")}</p>
</section>`;
}

function renderBodyOfLaw(body: BuiltBodyOfLaw, check: MechanicalCheck, hasPages: boolean, watch: BodyOfLawWatch | undefined): string {
  const parts: string[] = [`<section class="body-of-law" data-body-of-law="${escapeHtml(body.shortName)}">`];
  parts.push(`<h1>${escapeHtml(body.title)}</h1>`);
  parts.push(
    `<p class="check passed">Mechanical check passed on <time datetime="${escapeHtml(check.on)}">${escapeHtml(check.on)}</time>: every word of the base text is in the Library once, in order, as a second reading of it finds them.</p>`,
  );
  parts.push(renderWatch(watch));
  // Front matter and compiler's notes are shown apart from the provisions and have no address.
  if (body.frontMatter.length > 0) parts.push(renderAside("front-matter", body.frontMatter));
  if (body.compilersNotes.length > 0) parts.push(renderAside("compilers-notes", body.compilersNotes, "Compiler's note"));
  // A rule group's heading is shown just before its first member.
  const groupStartingAt = new Map(body.ruleGroups.map((group) => [group.members[0], group]));

  // A structure heading is shown where a provision's place differs from the one before.
  let previous: StructureUnit[] = [];
  for (const provision of body.provisions) {
    for (const { unit, depth } of unitsEntered(previous, provision.structure)) {
      parts.push(renderStructureHeading(unit, depth));
    }
    previous = provision.structure;
    const group = groupStartingAt.get(provision.address.number);
    if (group) parts.push(renderRuleGroup(body, group));
    parts.push(renderCard(body, provision, hasPages, watch));
  }
  parts.push(`</section>`);
  return parts.join("\n");
}

function renderStructureHeading(unit: StructureUnit, depth: number): string {
  return `<h2 class="structure depth-${depth}"><span class="level">${escapeHtml(unit.level)} ${escapeHtml(unit.number)}</span> <span class="name">${escapeHtml(unit.name)}</span></h2>`;
}

function renderAside(className: string, paragraphs: string[], label?: string): string {
  const heading = label === undefined ? "" : `<p class="label">${escapeHtml(label)}</p>\n`;
  return `<aside class="${className}">\n${heading}${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n")}\n</aside>`;
}

/** A rule group's heading and its own words. Its card, listing its members, comes with issue #19. */
function renderRuleGroup(body: BuiltBodyOfLaw, group: RuleGroup): string {
  const text = group.text.length > 0 ? `\n<div class="text">\n${renderParagraphs(group.text)}\n</div>` : "";
  return `<div class="rule-group" data-rule-group="${escapeHtml(formatAddress(group.address))}">
${renderHeading(body, group)}${text}
</div>`;
}

function renderHeading(body: BuiltBodyOfLaw, numbered: NumberedText): string {
  return `<h3><span class="number">${escapeHtml(body.provisionWord)} ${escapeHtml(numbered.address.number)}</span> <span class="title">${escapeHtml(numbered.title)}</span></h3>`;
}

/** Each paragraph indented as the original indents it, so the lawyer sees which paragraph belongs to which inciso. */
function renderParagraphs(paragraphs: Paragraph[]): string {
  return paragraphs
    .map((p) => {
      const inciso = p.inciso === undefined ? "" : ` data-inciso="${escapeHtml(p.inciso)}"`;
      return `<p class="depth-${Math.min(p.depth, MAX_DEPTH)}"${inciso}>${escapeHtml(p.words)}</p>`;
    })
    .join("\n");
}

// The stylesheet indents up to this many steps; anything deeper shows at the deepest.
const MAX_DEPTH = 4;

function renderCard(body: BuiltBodyOfLaw, provision: Provision, hasPages: boolean, watch: BodyOfLawWatch | undefined): string {
  const paragraphs = renderParagraphs(provision.text);
  const status = textStatusOf(body, provision, watch);
  return `<article class="provision" id="${escapeHtml(cardId(provision.identity))}" data-address="${escapeHtml(formatAddress(provision.address))}" data-identity="${escapeHtml(formatIdentity(provision.identity))}">
<header class="card-head">
${renderHeading(body, provision)}
<div class="card-tools">
${renderStatus(status, formatAddress(provision.address))}
<a class="copy-link" href="${escapeHtml(provisionLink(provision.identity, provision.address))}" title="Copy a link that opens this provision, even after a renumbering">Copy link</a>
<button type="button" class="copy-text" title="Copy the words, with the address and the text status">Copy text</button>
</div>
</header>
<template class="copy-text-content">${escapeHtml(copyText(body, provision, status))}</template>
<div class="text">
${paragraphs}
</div>
${hasPages ? renderOfficialPage(body, provision) : ""}
</article>`;
}

/**
 * The official pages a provision came from, shown beside its card when the
 * lawyer opens them. The Reader's script loads each image only then; the tool
 * renders it from the verified PDF at that moment.
 */
function renderOfficialPage(body: BuiltBodyOfLaw, provision: Provision): string {
  const images = provision.pages
    .map((page) => `<img data-src="/page/${encodeURIComponent(body.shortName)}/${page}.png" alt="Page ${page} of the base PDF">`)
    .join("\n");
  return `<details class="official-page">
<summary>Official page (${escapeHtml(formatPages(provision.pages))})</summary>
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
    formatAddress(provision.address),
    describeStatus(status),
  ].join("\n");
}

/** The body of law's "amendments checked through" date, and anything in the watch's file that could not be used. */
function renderWatch(watch: BodyOfLawWatch | undefined): string {
  const checked = watch?.amendmentsCheckedThrough;
  const lines = [
    checked === undefined
      ? `<p class="watch">No check of the legislature's record for amendments is recorded.</p>`
      : `<p class="watch">Amendments checked through <time datetime="${escapeHtml(checked)}">${escapeHtml(checked)}</time>.</p>`,
  ];
  if (watch?.unreadable !== undefined) {
    lines.push(`<p class="problem">The amendment watch's file for this body of law could not be read: ${escapeHtml(watch.unreadable)} No bill awaiting signature is shown.</p>`);
  }
  for (const problem of watch?.problems ?? []) lines.push(`<p class="problem">${escapeHtml(problem)}</p>`);
  return lines.join("\n");
}

const MARK_LABEL: Record<StatusMark, string> = {
  attention: "Bill awaiting signature",
  unconfirmed: "Later laws not shown",
};

/** The status mark, which opens to show what is vouched for about the text. */
function renderStatus(status: TextStatus, address: string): string {
  const mark = markOf(status);
  const { source } = status;
  const rows: [string, string][] = [
    ["Source", source.compilation],
    ["Publisher", source.publisher],
    ["Publisher's statement of how current it is", `“${source.upToDate}”`],
    ["Official", describeOfficial(source.official)],
    ["Page", formatPages(source.pages)],
    ["Amendments checked through", status.amendmentsCheckedThrough ?? "No check is recorded."],
    ["Later laws", "Not recorded in the Library yet: this body of law has no amendment register, so a later law that changed these words is not shown."],
    ...status.pendingBills.map((flag): [string, string] => [
      "Bill awaiting signature",
      describeBill(flag) + (flag.addressAtTheTime === address ? "" : ` (it named this provision ${flag.addressAtTheTime})`),
    ]),
  ];
  const list = rows.map(([term, value]) => `<dt>${escapeHtml(term)}</dt><dd>${escapeHtml(value)}</dd>`).join("\n");
  return `<details class="status" data-status="${mark}">
<summary class="status-mark">${escapeHtml(MARK_LABEL[mark])}</summary>
<dl class="status-detail">
${list}
</dl>
</details>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
