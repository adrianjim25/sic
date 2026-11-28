// The Reader's page: one continuous page of provision cards, each headed by
// its number and title. It shows only what the Library holds, and knows
// nothing about any one body of law. Each body of law says when its mechanical
// check ran and that it passed; one left out of the Library says why.

import type { Address } from "../library/address.ts";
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
import type { Found, Hit, SearchAnswer } from "../library/query.ts";

export function renderReaderPage({ library, checkReport }: LibraryBuild): string {
  const served: BuiltBodyOfLaw[] = [];
  const bodies = checkReport.bodiesOfLaw
    .map((report) => {
      const body = library.bodiesOfLaw.find((b) => b.shortName === report.shortName);
      if (!body || !report.check?.passed) return renderNotServed(report);
      served.push(body);
      return renderBodyOfLaw(body, report.check);
    })
    .join("\n");
  const empty = `<p class="empty">The Library holds no body of law yet.</p>`;
  const rail = served.length > 0 ? `${renderRail(served)}\n` : "";
  const keys = `<p class="keys">Keys: <kbd>j</kbd> next provision, <kbd>k</kbd> previous, <kbd>g</kbd> go to a number, <kbd>/</kbd> search.</p>\n`;
  return renderPage("Reader", `${rail}${keys}${checkReport.bodiesOfLaw.length > 0 ? bodies : empty}`);
}

/** The rail: each served body of law's outermost units of structure, such as the Rules' chapters, each a link to its heading. */
function renderRail(bodies: BuiltBodyOfLaw[]): string {
  const lists = bodies.map((body) => {
    const outermost: StructureUnit[] = [];
    let previous: StructureUnit[] = [];
    for (const provision of body.provisions) {
      for (const { unit, depth } of unitsEntered(previous, provision.structure)) if (depth === 0) outermost.push(unit);
      previous = provision.structure;
    }
    const items = outermost.map(
      (unit) =>
        `<li><a href="#${escapeHtml(encodeURIComponent(structureAnchorOf(body, unit)))}"><span class="level">${escapeHtml(unit.level)} ${escapeHtml(unit.number)}</span> <span class="name">${escapeHtml(unit.name)}</span></a></li>`,
    );
    return `<p class="rail-body">${escapeHtml(body.title)}</p>\n<ol>\n${items.join("\n")}\n</ol>`;
  });
  return `<nav class="rail" aria-label="Chapters">\n${lists.join("\n")}\n</nav>`;
}

/** Where an outermost unit of structure's heading sits on the Reader page: "rpc-capitulo-IV". */
function structureAnchorOf(body: BuiltBodyOfLaw, unit: StructureUnit): string {
  const level = unit.level
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-");
  return `${body.shortName}-${level}-${unit.number}`;
}

/** Where a provision's or rule group's card sits on the Reader page: "rpc-52.2". */
export function anchorOf(address: Address): string {
  return `${address.bodyOfLaw}-${address.number}`;
}

/** The answer to a typed jump that does not land on one card: nothing has that number, or more than one body of law has it. */
export function renderJumpAnswer(typedWithSpaces: string, found: Found[]): string {
  const typed = typedWithSpaces.trim();
  if (found.length === 0) {
    const what = typed === "" ? "No number was typed." : `No provision is numbered “${escapeHtml(typed)}”.`;
    return renderPage("Jump", `<p class="nothing-found">${what} The Reader has not moved.</p>\n${backToReader}`);
  }
  const choices = found.map(({ body, numbered }) => `<li>${linkTo(body, numbered)} in ${escapeHtml(body.title)}</li>`);
  return renderPage(
    "Jump",
    `<p>More than one body of law has a provision numbered “${escapeHtml(typed)}”. Choose one:</p>\n<ul class="choices">\n${choices.join("\n")}\n</ul>\n${backToReader}`,
  );
}

/** The answer to a word search: each sentence the words appear in, with the words marked, or a plain statement that nothing was found. */
export function renderSearchAnswer({ words, hits }: SearchAnswer): string {
  if (words === "") return renderPage("Search", `<p class="nothing-found">Nothing was found: no words were searched for.</p>\n${backToReader}`, words);
  if (hits.length === 0) {
    return renderPage("Search", `<p class="nothing-found">Nothing was found for “${escapeHtml(words)}”.</p>\n${backToReader}`, words);
  }
  const count = `${hits.length} ${hits.length === 1 ? "sentence" : "sentences"}`;
  return renderPage(
    "Search",
    `<p class="found">“${escapeHtml(words)}” is in ${count}.</p>\n<ol class="results">\n${hits.map(renderHit).join("\n")}\n</ol>`,
    words,
  );
}

function renderHit({ body, numbered, sentence, matches }: Hit): string {
  let marked = "";
  let at = 0;
  for (const { start, end } of matches) {
    marked += `${escapeHtml(sentence.slice(at, start))}<mark>${escapeHtml(sentence.slice(start, end))}</mark>`;
    at = end;
  }
  marked += escapeHtml(sentence.slice(at));
  const heading = `${escapeHtml(body.provisionWord)} ${escapeHtml(numbered.address.number)} <span class="title">${escapeHtml(numbered.title)}</span>`;
  return `<li class="result"><a href="${hrefOf(numbered)}">${heading}</a><p class="sentence">${marked}</p></li>`;
}

const backToReader = `<p><a href="/">Back to the Reader</a></p>`;

function linkTo(body: BuiltBodyOfLaw, numbered: NumberedText): string {
  return `<a href="${hrefOf(numbered)}">${escapeHtml(body.provisionWord)} ${escapeHtml(numbered.address.number)}</a>`;
}

/** The link that opens a provision's or rule group's card on the Reader page. */
function hrefOf(numbered: NumberedText): string {
  return escapeHtml(`/#${encodeURIComponent(anchorOf(numbered.address))}`);
}

/** Every page of the Reader: the masthead with its jump and search boxes, then the given content. */
function renderPage(place: string, content: string, searched = ""): string {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(place)} · Lex Workbench</title>
<link rel="stylesheet" href="/reader.css">
<script type="module" src="/reader.js"></script>
</head>
<body>
<header class="masthead">
<a class="tool" href="/">Lex Workbench</a> <span class="place">${escapeHtml(place)}</span>
<form class="jump" action="/jump" method="get" role="search"><label>Go to <input name="to" size="8" placeholder="52.2" autocomplete="off"></label></form>
<form class="search" action="/search" method="get" role="search"><label>Search <input type="search" name="q" value="${escapeHtml(searched)}" placeholder="apelación" autocomplete="off"></label></form>
</header>
<main>
${content}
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
      parts.push(renderStructureHeading(body, unit, depth));
    }
    previous = provision.structure;
    const group = groupStartingAt.get(provision.address.number);
    if (group) parts.push(renderRuleGroup(body, group));
    parts.push(renderCard(body, provision));
  }
  parts.push(`</section>`);
  return parts.join("\n");
}

function renderStructureHeading(body: BuiltBodyOfLaw, unit: StructureUnit, depth: number): string {
  // Only the outermost units are on the rail, and only they are numbered uniquely within a body of law.
  const id = depth === 0 ? ` id="${escapeHtml(structureAnchorOf(body, unit))}"` : "";
  return `<h2 class="structure depth-${depth}"${id}><span class="level">${escapeHtml(unit.level)} ${escapeHtml(unit.number)}</span> <span class="name">${escapeHtml(unit.name)}</span></h2>`;
}

function renderAside(className: string, paragraphs: string[], label?: string): string {
  const heading = label === undefined ? "" : `<p class="label">${escapeHtml(label)}</p>\n`;
  return `<aside class="${className}">\n${heading}${paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("\n")}\n</aside>`;
}

/** A rule group's heading and its own words. Its card, listing its members, comes with issue #19. */
function renderRuleGroup(body: BuiltBodyOfLaw, group: RuleGroup): string {
  const text = group.text.length > 0 ? `\n<div class="text">\n${renderParagraphs(group.text)}\n</div>` : "";
  return `<div class="rule-group" id="${escapeHtml(anchorOf(group.address))}" data-rule-group="${escapeHtml(formatAddress(group.address))}">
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
  return `<article class="provision" id="${escapeHtml(anchorOf(provision.address))}" data-address="${escapeHtml(formatAddress(provision.address))}" data-identity="${escapeHtml(formatIdentity(provision.identity))}">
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
