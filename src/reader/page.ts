// The Reader's page: one continuous page of provision cards, each headed by
// its number and title. It shows only what the Library holds, and knows
// nothing about any one body of law. Each body of law says when its mechanical
// check ran and that it passed; one left out of the Library says why.

import { formatAddress, formatIdentity } from "../library/address.ts";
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

export function renderReaderPage({ library, checkReport }: LibraryBuild): string {
  const bodies = checkReport.bodiesOfLaw
    .map((report) => {
      const body = library.bodiesOfLaw.find((b) => b.shortName === report.shortName);
      return body && report.check?.passed ? renderBodyOfLaw(body, report.check) : renderNotServed(report);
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

function renderBodyOfLaw(body: BuiltBodyOfLaw, check: MechanicalCheck): string {
  const parts: string[] = [`<section class="body-of-law" data-body-of-law="${escapeHtml(body.shortName)}">`];
  parts.push(`<h1>${escapeHtml(body.title)}</h1>`);
  parts.push(
    `<p class="check passed">Mechanical check passed on <time datetime="${escapeHtml(check.on)}">${escapeHtml(check.on)}</time>: every word of the base text is in the Library once, in order, as a second reading of it finds them.</p>`,
  );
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
    parts.push(renderCard(body, provision));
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

function renderCard(body: BuiltBodyOfLaw, provision: Provision): string {
  const paragraphs = renderParagraphs(provision.text);
  return `<article class="provision" data-address="${escapeHtml(formatAddress(provision.address))}" data-identity="${escapeHtml(formatIdentity(provision.identity))}">
${renderHeading(body, provision)}
<div class="text">
${paragraphs}
</div>
</article>`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
