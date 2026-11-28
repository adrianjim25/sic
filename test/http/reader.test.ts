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
