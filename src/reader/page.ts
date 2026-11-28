// The Reader's page: one continuous page of provision cards, each headed by
// its number and title. It shows only what the Library holds, and knows
// nothing about any one body of law.

import { formatAddress, formatIdentity } from "../library/address.ts";
import type { BuiltBodyOfLaw, Library, Provision, StructureUnit } from "../library/build.ts";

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
    parts.push(renderCard(body, provision));
  }
  parts.push(`</section>`);
  return parts.join("\n");
}

function renderStructureHeading(unit: StructureUnit, depth: number): string {
  return `<h2 class="structure depth-${depth}"><span class="level">${escapeHtml(unit.level)} ${escapeHtml(unit.number)}</span> <span class="name">${escapeHtml(unit.name)}</span></h2>`;
}

function renderCard(body: BuiltBodyOfLaw, provision: Provision): string {
  const paragraphs = provision.text.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n");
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
