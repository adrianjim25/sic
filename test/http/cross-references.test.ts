// Test place two: the running tool, over HTTP, with a Library built from
// fixtures (issue #14). In the Reader each cross-reference is a link, can be
// peeked at without leaving the card, and every card shows "Referred to by" at
// its top, each entry with the words that make the reference.

import { test } from "node:test";
import assert from "node:assert/strict";

import { copyOfFixture } from "../fixtures/copy.ts";
import { everyBodyPage } from "./cards.ts";
import { startTool } from "./tool.ts";

const tool = await startTool(await copyOfFixture());
// Each body of law is on its own page (issue #58); every reference here stays within its body.
const page = await everyBodyPage(tool.url);
test.after(() => tool.stop());

test("a cross-reference is a link to the card it names", () => {
  // Artículo 4-A: "salvo lo dispuesto en el Artículo 6 de esta Ley."
  const links = linksIn(card("huertos 4-A"));
  assert.deepEqual(links, [{ href: `#${idOf("huertos 6")}`, words: "Artículo 6 de esta Ley" }]);
  assert.ok(page.includes(`id="${idOf("huertos 6")}"`), "the card it links to is on the page");

  // Each provision of a list or a range is its own link, on its own words.
  assert.deepEqual(
    linksIn(card("riego 4")).map((l) => [l.href, l.words]),
    [
      [`#${idOf("riego 3(b)")}`, "Norma 3(b)"],
      [`#${idOf("riego 3")}`, "Norma 3(z)"],
    ],
  );
  // A range names one place, so it is one link on all its words.
  const range = linksIn(card("riego 3")).filter((l) => l.words === "Normas 2.1 a 2.12");
  assert.deepEqual(range.map((l) => l.href), [`#${idOf("riego 2.1")}`], "the range is one link, to its first provision");
});

test("a peek shows the target's words without leaving the card", () => {
  const inside = card("huertos 4-A");
  const peek = /<button\b[^>]*\bpopovertarget="([^"]+)"[^>]*>/.exec(inside);
  assert.ok(peek, "the card has a peek button beside the link");
  const popover = new RegExp(`<div\\b[^>]*\\bid="${escapeRegExp(peek[1])}"[^>]*\\bpopover\\b[^>]*>([\\s\\S]*?)</div>`).exec(page);
  assert.ok(popover, "the button opens a popover on the same page");
  assert.match(visibleText(popover[1]), /La Junta podrá revocar un permiso por voto unánime de sus miembros/);

  // A range peeks at each provision it covers.
  const rangePeeks = [...card("riego 3").matchAll(/\bpopovertarget="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(rangePeeks.length >= 12, "one peek for each of the twelve provisions in the range");
});

test("every card shows \"Referred to by\" at its top, each entry with the naming words", () => {
  const six = card("huertos 6");
  const referredTo = /<div\b[^>]*class="referred-to-by"[^>]*>([\s\S]*?)<\/div>/.exec(six);
  assert.ok(referredTo, "the card has a Referred to by section");
  assert.ok(six.indexOf(referredTo[0]) < six.indexOf(`class="text"`), "it sits above the words");
  assert.match(visibleText(referredTo[1]), /Referred to by.*Artículo 4-A.*Artículo 6 de esta Ley/);
  assert.ok(linksIn(referredTo[1]).some((l) => l.href === `#${idOf("huertos 4-A")}`), "each entry links back");

  const one = /<div\b[^>]*class="referred-to-by"[^>]*>([\s\S]*?)<\/div>/.exec(card("huertos 1"));
  assert.match(visibleText(one?.[1] ?? ""), /Referred to by: none/);
});

test("a missing target, an outside reference and words that point back are shown, not linked", () => {
  const four = card("riego 4");
  assert.match(four, /<span\b[^>]*class="xref missing"[^>]*>Norma 9<\/span>/);
  assert.match(four, /<span\b[^>]*class="xref points-back"[^>]*>dicha norma<\/span>/);
  assert.match(card("riego 5"), /<span\b[^>]*class="xref outside"[^>]*>Reglas de Evidencia<\/span>/);
});

/** The HTML inside the card with this address. */
function card(address: string): string {
  const match = new RegExp(`<article\\b[^>]*\\bdata-address="${escapeRegExp(address)}"[^>]*>([\\s\\S]*?)</article>`).exec(page);
  assert.ok(match, `the page has a card for ${address}`);
  return match[1];
}

/** The id the Reader gives an address's card or inciso. */
function idOf(address: string): string {
  return address.replace(" ", "-");
}

/** The links in some HTML, leaving out a card's own copy link, which is a tool and not a cross-reference. */
function linksIn(html: string): { href: string; words: string }[] {
  const links = [...html.matchAll(/<a\b([^>]*)\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].filter(([, before]) => !/class="(?:copy-link|courtlistener|law)"/.test(before)); // the card's own tools, and links to amending laws
  return links.map(([, , href, words]) => ({
    href: href.replace(/&quot;/g, '"').replace(/&amp;/g, "&"),
    words: visibleText(words),
  }));
}

function visibleText(html: string): string {
  return html
    // Inline elements, such as a cross-reference's link and peek button, add no space; block elements do.
    .replace(/<\/?(?:a|span|button|q)\b[^>]*>/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
