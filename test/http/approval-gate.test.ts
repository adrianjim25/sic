// Test place two: the running tool serves replaced wording only when the
// lawyer approved it with the passphrase (ADR 0002, issue #12). Hand-applied
// text says so in its text status: the law, a link to its PDF on SUTRA, how
// the wording was transcribed and the day it was approved. A draft's wording
// never appears on a card or in a search result, and deleting an approved
// amendment never brings back the old wording as current. Expected values are
// written by hand from the fixture amendment.

import { test } from "node:test";
import assert from "node:assert/strict";
import { rm } from "node:fs/promises";

import { copyOfFixture } from "../fixtures/copy.ts";
import { COMPILATION_WORDING, LAW_3_LINK, LAW_3_PDF, LAW_3_WORDING, addLaw3Record, approvalOf, approveLaw3, enterLaw3Of2026 } from "../fixtures/amendments.ts";
import { cardOf, statusOf, unescapeHtml, visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

const page = async (url: string, path = "/") => (await fetch(new URL(path, url))).text();

test("an approved amendment's wording is served, and the text status says it was applied by hand", async (t) => {
  const library = await copyOfFixture();
  await approveLaw3(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const card = cardOf(await page(tool.url), "huertos 6");
  assert.ok(visibleText(card).includes(LAW_3_WORDING), visibleText(card));
  assert.ok(!visibleText(card).includes(COMPILATION_WORDING));
  assert.doesNotMatch(card, /class="superseded"/);

  const status = statusOf(card);
  assert.equal(status?.mark, "hand-applied");
  assert.equal(status?.summary, "Applied by hand");
  assert.match(
    status?.detail ?? "",
    /Source Ley 3-2026, applied by hand Law's PDF on SUTRA Ley 3-2026 \(PDF\) Transcription typed Approved against the scan on \d{4}-\d{2}-\d{2} Replaces the words of Compilación de la Ley de Huertos Comunitarios, 2025, p\. 1 /,
  );
  assert.ok(status?.detail.includes("Later laws Ley 3-2026 : applied by hand."), status?.detail);
  assert.match(card, new RegExp(`<a\\b[^>]*href="${LAW_3_PDF}"[^>]*>Ley 3-2026 \\(PDF\\)</a>`), "the text status links to the law's PDF");
  assert.match(card, new RegExp(`<a\\b[^>]*href="${LAW_3_LINK}"[^>]*>Ley 3-2026</a>`));

  const copied = unescapeHtml(/<template\b[^>]*class="copy-text-content"[^>]*>([\s\S]*?)<\/template>/.exec(card)?.[1] ?? "");
  assert.ok(copied.includes(LAW_3_WORDING));
  assert.match(copied, new RegExp(`Text status: hand-applied wording of Ley 3-2026 \\(${LAW_3_PDF}\\), typed from the law's scan and approved by the lawyer against it on \\d{4}-\\d{2}-\\d{2}\\. It replaces the words of the Compilación`));

  const found = await page(tool.url, "/search?q=tres%20meses");
  assert.ok(visibleText(found).includes("tres meses"), "the applied wording is searched");
});

test("a draft's wording never appears on a card or in a search, and the provision shows as amended and not approved", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  await addLaw3Record(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await page(tool.url);
  assert.ok(!html.includes("tres meses"), "no word of the draft is on the page");
  const card = cardOf(html, "huertos 6");
  assert.match(card, /class="superseded"/);
  assert.equal(statusOf(card)?.mark, "superseded");
  const found = await page(tool.url, "/search?q=tres%20meses");
  assert.doesNotMatch(found, /<li class="result">/, "the search finds no draft wording");
});

test("after an approved amendment and its approval are deleted and the tool restarts, the provision shows the superseded notice, not the old wording as current", async (t) => {
  const library = await copyOfFixture();
  const record = await approveLaw3(library);
  const first = await startTool(library);
  assert.ok(visibleText(cardOf(await page(first.url), "huertos 6")).includes(LAW_3_WORDING));
  await first.stop();

  await rm(record);
  await rm(approvalOf(record));
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const card = cardOf(await page(tool.url), "huertos 6");
  assert.ok(!card.includes("tres meses"));
  assert.match(card, /class="superseded"/);
  assert.equal(statusOf(card)?.mark, "superseded");
});

test("the tool says at start which amendments it did not apply, and why", async (t) => {
  const library = await copyOfFixture();
  await addLaw3Record(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  assert.match(tool.output(), /huertos: Ley 3-2026 \(amendments\/huertos\/ley-3-2026\.json\) is not in the amendment register/);
});
