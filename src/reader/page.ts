// The Reader's page: one continuous page of provision cards, each headed by
// its number and title. It shows only what the Library holds, and knows
// nothing about any one body of law.

import { formatAddress, formatIdentity } from "../library/address.ts";
import type { BuiltBodyOfLaw, Library, Paragraph, Provision, RuleGroup, StructureUnit } from "../library/build.ts";

export function renderReaderPage(library: Library): string {
  const bodies = library.bodiesOfLaw.map(renderBodyOfLaw).join("\n");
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
${library.bodiesOfLaw.length > 0 ? bodies : empty}
</main>
</body>
</html>
`;
}

function renderBodyOfLaw(body: BuiltBodyOfLaw): string {
  const parts: string[] = [`<section class="body-of-law" data-body-of-law="${escapeHtml(body.shortName)}">`];
  parts.push(`<h1>${escapeHtml(body.title)}</h1>`);
  if (body.frontMatter.length > 0) {
    // Front matter is shown apart from the provisions and has no address.
    const paragraphs = body.frontMatter.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n");
    parts.push(`<aside class="front-matter">\n${paragraphs}\n</aside>`);
  }
  // A rule group's heading is shown just before its first member.
  const groupStartingAt = new Map(body.ruleGroups.map((group) => [group.members[0], group]));

  // A structure heading is shown where a provision's place differs from the one before.
  let previous: StructureUnit[] = [];
  for (const provision of body.provisions) {
    const firstChange = provision.structure.findIndex((unit, i) => !sameUnit(unit, previous[i]));
    if (firstChange !== -1) {
      for (const [depth, unit] of provision.structure.slice(firstChange).entries()) {
        parts.push(renderStructureHeading(unit, firstChange + depth));
      }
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

/** A rule group's heading and its own words. Its card, listing its members, comes with issue #19. */
function renderRuleGroup(body: BuiltBodyOfLaw, group: RuleGroup): string {
  const text = group.text.length > 0 ? `\n<div class="text">\n${renderParagraphs(group.text)}\n</div>` : "";
  return `<div class="rule-group" data-rule-group="${escapeHtml(formatAddress(group.address))}">
<h3><span class="number">${escapeHtml(body.provisionWord)} ${escapeHtml(group.address.number)}</span> <span class="title">${escapeHtml(group.title)}</span></h3>${text}
</div>`;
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
<h3><span class="number">${escapeHtml(body.provisionWord)} ${escapeHtml(provision.address.number)}</span> <span class="title">${escapeHtml(provision.title)}</span></h3>
<div class="text">
${paragraphs}
</div>
</article>`;
}

function sameUnit(a: StructureUnit, b: StructureUnit | undefined): boolean {
  return b !== undefined && a.level === b.level && a.number === b.number && a.name === b.name;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
