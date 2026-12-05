// Test place two: the running tool, over HTTP, with a Library built from
// fixtures (issue #1, Testing Decisions).

import { test } from "node:test";
import assert from "node:assert/strict";

import { copyOfFixture } from "../fixtures/copy.ts";
import { HUERTOS_PROVISIONS, HUERTOS_PROVISION_WORD } from "../fixtures/huertos-expected.ts";
import { startTool } from "./tool.ts";

test("the Reader page contains every fixture provision card with its number, title and words", async (t) => {
  const tool = await startTool(await copyOfFixture());
  t.after(() => tool.stop());

  const response = await fetch(tool.url);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html/);
  const page = await response.text();

  // The fixture Library also holds riego, the second fixture body of law.
  const cards = provisionCards(page).filter((card) => card.address.startsWith("huertos "));
  assert.deepEqual(
    cards.map((card) => card.address),
    HUERTOS_PROVISIONS.map((p) => `huertos ${p.number}`),
    "one card per provision, in order",
  );
  for (const [i, expected] of HUERTOS_PROVISIONS.entries()) {
    const card = cards[i];
    assert.equal(card.heading, `${HUERTOS_PROVISION_WORD} ${expected.number} ${expected.title}`);
    for (const paragraph of expected.text) {
      assert.ok(
        card.words.includes(paragraph),
        `card ${card.address} should hold the words: ${paragraph}\nit holds: ${card.words}`,
      );
    }
  }
});

test("every page sets its light or dark mode before it paints, and has the button that switches it", async (t) => {
  const tool = await startTool(await copyOfFixture());
  t.after(() => tool.stop());

  const page = await (await fetch(tool.url)).text();
  const head = page.slice(0, page.indexOf("</head>"));
  // A plain script in the head runs before the page paints; the security policy refuses inline ones.
  assert.match(head, /<script src="\/theme\.js"><\/script>/, "the head loads theme.js");
  assert.doesNotMatch(head, /<script>/, "no inline script, which the security policy would block");
  assert.match(await (await fetch(new URL("/theme.js", tool.url))).text(), /dataset\.theme = chosen \?\?/, "theme.js sets data-theme from the choice or the system");
  assert.match(page, /<header class="masthead">[\s\S]*<button type="button" class="theme-toggle" hidden>[\s\S]*<\/header>/);
  assert.match(await (await fetch(new URL("/reader.js", tool.url))).text(), /button\.theme-toggle/);

  // The dark colours are written twice: for a page whose script has run, and for one with scripts off.
  const css = await (await fetch(new URL("/reader.css", tool.url))).text();
  const colours = (selector: string) => {
    const at = css.indexOf(`${selector} {`);
    assert.ok(at >= 0, `reader.css has ${selector}`);
    return css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at)).split(";").map((d) => d.trim()).filter(Boolean);
  };
  assert.deepEqual(colours(':root:not([data-theme])'), colours(':root[data-theme="dark"]'), "the two dark blocks hold the same colours");
});

interface Card {
  address: string;
  heading: string;
  words: string;
}

/** Each provision card on a Reader page, read as the lawyer would see it. */
function provisionCards(page: string): Card[] {
  const cards: Card[] = [];
  const cardPattern = /<article\b[^>]*\bdata-address="([^"]*)"[^>]*>([\s\S]*?)<\/article>/g;
  for (const [, address, inner] of page.matchAll(cardPattern)) {
    const heading = /<h3\b[^>]*>([\s\S]*?)<\/h3>/.exec(inner);
    cards.push({
      address: visibleText(address),
      heading: visibleText(heading?.[1] ?? ""),
      words: visibleText(inner.replace(/<h3\b[\s\S]*?<\/h3>/, "")),
    });
  }
  return cards;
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
