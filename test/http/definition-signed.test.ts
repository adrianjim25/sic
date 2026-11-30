// Test place two: the amendment register's signature covers the definition
// (ADR 0007, issue #92). The build serves a body of law only while its
// definition.json has the fingerprint the signed register names; otherwise the
// tool says why, and that the lawyer signs again on the review page, at start,
// in the check report and in the Reader. Expected values are written by hand
// from the fixtures' text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { readVerificationKey } from "../../src/library/keys.ts";
import { checkRegister, signRegister } from "../../src/library/register.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { TEST_PASSPHRASE } from "../fixtures/passphrase.ts";
import { visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

// sha256sum of the fixture's huertos definition.json, which its register names.
const SIGNED_DEFINITION = "61a626c740371ce9b27c8b6656be72926b62b10f65141b6cbafde82ce9b5cb03";
// The fixture's huertos 1, as its texto.txt has it.
const HUERTOS_1 = "Esta Ley se conocerá como la Ley de Huertos Comunitarios de Villa Inventada.";
const FROM_THE_READER = (url: string) => ({ origin: new URL(url).origin, "sec-fetch-site": "same-origin", "content-type": "application/x-www-form-urlencoded" });

async function sha256Of(path: string): Promise<string> {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

/** Huertos's section of the Reader, as its own page shows it. */
async function huertosSection(tool: RunningTool): Promise<string> {
  const page = await (await fetch(new URL("/?body=huertos", tool.url))).text();
  return /<section\b[^>]*data-body-of-law="huertos"[^>]*>([\s\S]*?)<\/section>/.exec(page)?.[1] ?? "";
}

/** Signs huertos's register on its review page, as the lawyer does: the form the page shows, with the passphrase typed in. */
async function signOnReviewPage(tool: RunningTool): Promise<string> {
  const page = await (await fetch(new URL("/definition-review/huertos", tool.url))).text();
  const form = /<form\b[^>]*class="sign"[^>]*>[\s\S]*?<\/form>/.exec(page)?.[0];
  assert.ok(form, `the review page has a form to sign the register:\n${visibleText(page)}`);
  const action = /\baction="([^"]*)"/.exec(form)?.[1] ?? "";
  const body = new URLSearchParams([...form.matchAll(/<input\b[^>]*type="hidden"[^>]*name="([^"]*)"[^>]*value="([^"]*)"/g)].map(([, name, value]): [string, string] => [name, value]));
  body.append("passphrase", TEST_PASSPHRASE);
  const answer = await fetch(new URL(action, tool.url), { method: "POST", headers: FROM_THE_READER(tool.url), body: body.toString(), redirect: "manual" });
  const text = visibleText(await answer.text());
  assert.equal(answer.status, 200, text);
  return text;
}

test("a definition edited after the register was signed serves no text, and the tool says why and where to sign again; signing again on the review page serves it", async (t) => {
  const library = await copyOfFixture();
  const path = join(library, "bodies", "huertos", "definition.json");
  // An edit that changes nothing the build does: only signing again tells the two apart.
  await writeFile(path, (await readFile(path, "utf8")).replace(/\n$/, "\n\n"));
  const edited = await sha256Of(path);
  assert.notEqual(edited, SIGNED_DEFINITION);
  const why = `definition.json has changed since the lawyer signed the amendment register (no. 3, signed on 2026-11-28): the register names the definition with SHA-256 fingerprint ${SIGNED_DEFINITION}; this file's is ${edited}. The lawyer reviews the definition and signs the register again on its review page, /definition-review/huertos in the Reader.`;

  const tool = await startTool(library);
  t.after(() => tool.stop());

  assert.ok(tool.output().includes(`No text of huertos is served: ${why}`), tool.output());
  assert.ok((await readFile(join(library, "check-report.md"), "utf8")).includes(why), "the check report says why");
  const section = await huertosSection(tool);
  assert.doesNotMatch(section, /<article\b/, "no provision of huertos is served");
  assert.ok(visibleText(section).includes(`No text of this body of law is served. ${why}`), visibleText(section));
  // riego's register still covers its definition.
  assert.match(await (await fetch(new URL("/?body=riego", tool.url))).text(), /<article\b[^>]*data-address="riego 1"/);

  assert.match(await signOnReviewPage(tool), /Signed amendment register no\. 4 of huertos\./);
  await tool.stop();

  const next = await startTool(library);
  t.after(() => next.stop());
  assert.ok(visibleText(await huertosSection(next)).includes(HUERTOS_1), "huertos is served once signed again");
  assert.doesNotMatch(next.output(), /No text of huertos is served/);
});

test("a register that names no definition serves no text, and the tool says why and where to sign again", async (t) => {
  // As a register signed before registers named a definition: the same register, signed without one.
  const library = await copyOfFixture();
  const verdict = await checkRegister(await readVerificationKey(library), library, "huertos");
  assert.equal(verdict.kind, "verified");
  if (verdict.kind !== "verified") return;
  const { definition: _named, ...without } = verdict.register;
  assert.equal((await signRegister(library, without, TEST_PASSPHRASE)).kind, "signed");
  const why =
    "The amendment register (no. 3, signed on 2026-11-28) names no definition, so it does not cover definition.json, which says how the base text is split. The lawyer reviews the definition and signs the register again on its review page, /definition-review/huertos in the Reader.";

  const tool = await startTool(library);
  t.after(() => tool.stop());

  assert.ok(tool.output().includes(`No text of huertos is served: ${why}`), tool.output());
  assert.ok((await readFile(join(library, "check-report.md"), "utf8")).includes(why), "the check report says why");
  const section = await huertosSection(tool);
  assert.doesNotMatch(section, /<article\b/, "no provision of huertos is served");
  assert.ok(!section.includes("Villa Inventada."), "no words of huertos are served");
  assert.ok(visibleText(section).includes(`No text of this body of law is served. ${why}`), visibleText(section));
});
