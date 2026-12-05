// Reading a Reader page as the lawyer sees it: a card by its address, its
// status mark and what opening the mark shows, and visible text.

import assert from "node:assert/strict";

/** The inner HTML of the card with this address. */
export function cardOf(html: string, address: string): string {
  const pattern = new RegExp(`<article\\b[^>]*\\bdata-address="${address.replace(/\./g, "\\.")}"[^>]*>([\\s\\S]*?)<\\/article>`);
  const card = pattern.exec(html)?.[1];
  assert.ok(card !== undefined, `there is a card for ${address}`);
  return card;
}

/** A card's status mark, and what opening it shows, as visible text. */
export function statusOf(card: string): { mark: string; summary: string; detail: string } | undefined {
  const match = /<details\b[^>]*class="status"[^>]*data-status="([^"]*)"[^>]*>\s*<summary\b[^>]*>([\s\S]*?)<\/summary>([\s\S]*?)<\/details>/.exec(card);
  if (!match) return undefined;
  return { mark: match[1], summary: visibleText(match[2]), detail: visibleText(match[3]) };
}

export function unescapeHtml(html: string): string {
  return html.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}

export function visibleText(html: string): string {
  return unescapeHtml(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

/** The two fixture bodies of law, each read on its own page of the Reader (issue #58). */
export const FIXTURE_BODIES = ["huertos", "riego"] as const;

/**
 * Every fixture body of law's Reader page, one after another, for a test that
 * reads cards from both bodies: since issue #58 the Reader shows one body of
 * law per page, "/" for the first and "/?body=<short name>" for another.
 */
export async function everyBodyPage(url: string): Promise<string> {
  const pages = await Promise.all(FIXTURE_BODIES.map(async (shortName) => {
    const response = await fetch(new URL(shortName === FIXTURE_BODIES[0] ? "/" : `/?body=${shortName}`, url));
    assert.equal(response.status, 200, shortName);
    return response.text();
  }));
  return pages.join("\n");
}

/**
 * An amendment's review page once the tool has read its scan (issue #191, 2c): opening it starts the reading, which
 * runs in the background, so the page is asked for again once its reading has ended.
 */
export async function reviewPageOnceScanRead(url: string, path: string, limitMs = 60_000): Promise<string> {
  await (await fetch(new URL(path, url))).text();
  const until = Date.now() + limitMs;
  while ((await fetch(new URL(`${path}/scan-reading`, url))).status === 202) {
    if (Date.now() > until) throw new Error(`the scan of ${path} was not read within ${limitMs} ms`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return (await fetch(new URL(path, url))).text();
}
