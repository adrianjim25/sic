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
