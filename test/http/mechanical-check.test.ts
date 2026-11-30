// Test place two: the running tool shows the mechanical check (issue #8). The
// Reader says when the check last ran and that it passed, and serves no text
// of a body of law whose check failed, saying why.

import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { signDefinitionWithTestPassphrase } from "../fixtures/passphrase.ts";
import { startTool } from "./tool.ts";

/** Today on this computer's calendar, as "2026-11-28". */
function today(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

test("the Reader shows the date of the last mechanical check and that it passed", async (t) => {
  const before = today();
  const tool = await startTool(await copyOfFixture());
  t.after(() => tool.stop());

  const page = await (await fetch(tool.url)).text();
  const section = /<section\b[^>]*data-body-of-law="huertos"[^>]*>([\s\S]*?)<\/section>/.exec(page)?.[1] ?? "";
  const check = /<p\b[^>]*class="check passed"[^>]*>([\s\S]*?)<\/p>/.exec(section)?.[1] ?? "";
  const date = /<time datetime="(\d{4}-\d{2}-\d{2})">/.exec(check)?.[1];
  assert.ok(date === before || date === today(), `the check is dated today: ${check}`);
  assert.match(visibleText(check), /^Mechanical check passed on \d{4}-\d{2}-\d{2}/);
});

test("starting the tool writes the mechanical check's result, date and reading into the check report", async (t) => {
  const before = today();
  const library = await copyOfFixture();
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const report = await readFile(join(library, "check-report.md"), "utf8");
  const line = /^Mechanical check: .*$/m.exec(report)?.[0] ?? "";
  assert.ok(
    [before, today()].some((date) => line === `Mechanical check: passed on ${date}, against the text file, read a second time.`),
    `the report records the check: ${line}`,
  );
});

test("a failed mechanical check serves no text of that body of law, and the Reader and the tool say why", async (t) => {
  // A declared fix that joins two words, which the second reading has apart.
  const library = await copyOfFixture();
  const path = join(library, "bodies", "huertos", "definition.json");
  const definition = await readFile(path, "utf8");
  const broken = definition.replace('"spacingFixes": []', '"spacingFixes": [{ "page": 1, "printed": "Tres miembros", "reads": "Tresmiembros" }]');
  assert.notEqual(broken, definition);
  await writeFile(path, broken);
  // The lawyer signs the register again over the changed definition, so the build reads it (ADR 0007).
  await signDefinitionWithTestPassphrase(library, "huertos");

  const tool = await startTool(library);
  t.after(() => tool.stop());

  const page = await (await fetch(tool.url)).text();
  assert.doesNotMatch(page, /<article\b[^>]*data-address="huertos /, "no provision card of huertos is served");
  // The reason quotes the few words where the two readings part, so the lawyer
  // can find them in the PDF. No other word of the body of law is on the page.
  // The reason is on the page twice: in the body of law's section and beside its name on the rail (issue #58).
  const outsideTheReason = page.replace(/<p class="(?:problem|rail-note)">[\s\S]*?<\/p>/g, "");
  assert.ok(!outsideTheReason.includes("constituirán"), "no words of the body of law are served");
  const section = /<section\b[^>]*data-body-of-law="huertos"[^>]*>([\s\S]*?)<\/section>/.exec(page)?.[1] ?? "";
  assert.match(visibleText(section), /Ley de Huertos Comunitarios de Villa Inventada/);
  assert.match(visibleText(section), /No text of this body of law is served\. The mechanical check failed\./);
  assert.match(tool.output(), /No text of huertos is served: The mechanical check failed\./);

  const report = await readFile(join(library, "check-report.md"), "utf8");
  assert.match(report, /^Mechanical check: failed on \d{4}-\d{2}-\d{2}/m);
});

function visibleText(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}
