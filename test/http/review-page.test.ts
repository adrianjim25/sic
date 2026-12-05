// Test place two: the review page, where the lawyer reads an amendment
// record's draft beside the law's scan and approves it with the passphrase
// (ADR 0002, issue #13). Writing is refused unless it comes from the Reader's
// own pages, so another website open in the browser cannot approve anything,
// and the passphrase is never written to disk or to the tool's output.
// Expected values are written by hand from the fixture amendment.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { access, chmod, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { delimiter, join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { LAW_3_WORDING, addLaw3Record, approvalOf, enterLaw3Of2026 } from "../fixtures/amendments.ts";
import { TEST_PASSPHRASE } from "../fixtures/passphrase.ts";
import { cardOf, reviewPageOnceScanRead, statusOf, visibleText } from "./cards.ts";
import { temporaryFolder } from "../fixtures/temporary-folder.ts";
import { textPdf } from "../fixtures/text-pdf.ts";
import { startTool } from "./tool.ts";

const REVIEW = "/review/huertos/ley-3-2026";

/** The review page's approval form as the lawyer's browser submits it from the page: the fingerprints it showed, and what was typed. */
async function submitApproval(url: string, passphrase: string | undefined, headers: Record<string, string> = { origin: new URL(url).origin, "sec-fetch-site": "same-origin" }) {
  const html = await (await fetch(new URL(REVIEW, url))).text();
  const form = /<form\b[^>]*class="approve"[^>]*action="([^"]*)"[^>]*>([\s\S]*?)<\/form>/.exec(html);
  assert.ok(form, "the review page has a form that approves");
  const body = new URLSearchParams();
  for (const [, fingerprint] of form[2].matchAll(/<input type="hidden" name="fingerprint" value="([0-9a-f]{64})">/g)) body.append("fingerprint", fingerprint);
  if (passphrase !== undefined) body.append("passphrase", passphrase);
  return fetch(new URL(form[1], url), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded", ...headers }, body, redirect: "manual" });
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

test("the review page shows the record's draft beside the law's scan", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  await addLaw3Record(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const list = await (await fetch(new URL("/review", tool.url))).text();
  const item = [...list.matchAll(/<li class="item"[^>]*>([\s\S]*?)<\/li>/g)].map(([, html]) => html).find((html) => html.includes("<strong>Ley 3-2026</strong>"));
  assert.match(item ?? "", new RegExp(`<a\\b[^>]*href="${REVIEW}"[^>]*>Open the record</a>`), "the Review inbox links to the record's review page");

  const response = await fetch(new URL(REVIEW, tool.url));
  assert.equal(response.status, 200);
  const html = await response.text();
  const draft = /<section\b[^>]*class="draft"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
  assert.ok(visibleText(draft).includes(LAW_3_WORDING), visibleText(draft));
  assert.ok(visibleText(draft).includes("huertos 6 from compilacion-2025"), "the draft names the provision it replaces");
  const scan = /<section\b[^>]*class="scan"[^>]*>([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
  assert.match(scan, new RegExp(`<img\\b[^>]*src="${REVIEW}/scan/1\\.png"`), "the scan's one page is shown");

  const image = await fetch(new URL(`${REVIEW}/scan/1.png`, tool.url));
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.deepEqual([...new Uint8Array(await image.arrayBuffer()).slice(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  assert.equal((await fetch(new URL(`${REVIEW}/scan/2.png`, tool.url))).status, 404, "the scan has one page");
});

/** The words marked in one column of the review page: "first" (the record's draft) or "second" (the tool's reading of the scan). */
function marksIn(html: string, column: string): string[] {
  return [...(new RegExp(`<div\\b[^>]*class="wording ${column}"[^>]*>([\\s\\S]*?)</div>`).exec(html)?.[1] ?? "").matchAll(/<mark\b[^>]*>([^<]*)<\/mark>/g)].map((m) => m[1]);
}

test("the review page shows the tool's own OCR of the scan beside the draft, with the words where they differ marked; a second-draft file changes nothing shown (issue #191, 2c)", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  // The fixture's scan prints the law without accents, so OCR reads "podra", "mayoria" and "mas".
  const html = await reviewPageOnceScanRead(tool.url, REVIEW);
  assert.deepEqual(marksIn(html, "first"), ["podrá", "mayoría", "más"], "the record's draft is marked where the scan reads otherwise");
  assert.deepEqual(marksIn(html, "second"), ["podra", "mayoria", "mas"], "and so is the tool's reading");
  const second = /<div\b[^>]*class="wording second"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? "";
  assert.match(visibleText(second), /The scan, read by the tool's OCR: shown only for comparison La Junta podra revocar un permiso .* por mas de tres meses\./, "only the passage the draft transcribes, not the whole law");
  assert.doesNotMatch(visibleText(second), /Articulo 2/);
  assert.match(visibleText(html), /3 words differ The draft and the tool's reading of the scan differ at the marked words\./);
  assert.match(visibleText(html), /Neither the draft nor the tool's reading of the scan is Library text/);

  // A second-draft file beside the record is no longer read: the page is the same, word for word.
  await writeFile(`${record}.second-draft.json`, JSON.stringify({ operations: [{ identity: "huertos 6 from compilacion-2025", language: "es", transcribedBy: "OCR draft", wording: [{ depth: 0, words: "Otras palabras del todo." }] }] }));
  assert.equal(await (await fetch(new URL(REVIEW, tool.url))).text(), html);

  // Nothing OCR read is served, and nothing is written beside the record.
  assert.ok(!(await (await fetch(tool.url)).text()).includes("podra revocar"));
  assert.deepEqual((await readdir(join(library, "amendments", "huertos"))).sort(), ["ley-3-2026.json", "ley-3-2026.json.second-draft.json", "ley-3-2026.pdf"]);
});

test("the review page says first whether the draft and the tool's reading of the scan agree, and folds away a reading that adds nothing", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  // A scan that prints the draft's very words, accents included.
  const scan = textPdf([["Ley 3-2026 de Villa Inventada", "La Junta podrá revocar un permiso por voto de la mayoría de sus miembros", "cuando el huerto quede abandonado por más de tres meses.", "Artículo 2.- Esta Ley comenzará a regir inmediatamente."]]);
  await writeFile(join(library, "amendments", "huertos", "ley-3-2026.pdf"), scan);
  const stored = JSON.parse(await readFile(record, "utf8"));
  stored.scan.sha256 = createHash("sha256").update(scan).digest("hex");
  await writeFile(record, JSON.stringify(stored, null, 2));
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const same = await reviewPageOnceScanRead(tool.url, REVIEW);
  assert.match(visibleText(same), /The scan, read by the tool's OCR, reads the same, word for word\./);
  assert.match(same, /<details class="second-draft"><summary>Show the tool's reading of the scan<\/summary>\s*<div class="wording second">/);
  assert.doesNotMatch(same, /<mark class="differs">/);
});

/** The first file of that name on the PATH, as the tool would find it. */
async function onPath(program: string): Promise<string> {
  for (const folder of (process.env.PATH ?? "").split(delimiter)) {
    if (await exists(join(folder, program))) return join(folder, program);
  }
  throw new Error(`${program} is not installed`);
}

test("the review page is sent at once while the tool reads the scan, a reading that hangs is stopped and said plainly, and the next opening reads it again", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  await addLaw3Record(library);
  // A PATH with poppler's programs and a stand-in for Tesseract: it hangs while a "hang" file is in its folder, and otherwise answers after two seconds.
  const stub = await temporaryFolder();
  for (const program of ["pdftotext", "pdftoppm", "pdfinfo"]) await symlink(await onPath(program), join(stub, program));
  await writeFile(join(stub, "reads.txt"), `Artículo 1.- Se enmienda el Artículo 6 para que lea:\n${LAW_3_WORDING}\n`);
  await writeFile(join(stub, "hang"), "");
  await writeFile(
    join(stub, "tesseract"),
    `#!/bin/sh\nif [ "$1" = "--list-langs" ]; then echo 'List of available languages in "/nowhere/" (1):'; echo spa; exit 0; fi\n${await onPath("cat")} > /dev/null\nif [ -f "${stub}/hang" ]; then exec ${await onPath("sleep")} 600; fi\n${await onPath("sleep")} 2\nexec ${await onPath("cat")} "${stub}/reads.txt"\n`,
  );
  await chmod(join(stub, "tesseract"), 0o755);
  const tool = await startTool(library, { env: { PATH: stub, LEX_WORKBENCH_OCR_PAGE_LIMIT_MS: "3000" } });
  t.after(() => tool.stop());
  const timed = async () => {
    const started = Date.now();
    const html = await (await fetch(new URL(REVIEW, tool.url))).text();
    return { html, ms: Date.now() - started };
  };

  const hanging = await timed();
  assert.ok(hanging.ms < 1500, `the page is sent at once, not after the reading (${hanging.ms} ms)`);
  assert.match(visibleText(hanging.html), /The tool is reading the scan with OCR, to mark where it differs from the draft\./);
  assert.match(hanging.html, /<form class="approve"/, "the approval form never waits for the reading");
  const stopped = await reviewPageOnceScanRead(tool.url, REVIEW);
  assert.match(visibleText(stopped), /The tool could not read this scan; compare the wording with the scan yourself\. Details .*tesseract did not finish within 3 seconds/);

  // Not kept as for good: the next opening reads the scan again, slowly this time, and the page still comes at once.
  await rm(join(stub, "hang"));
  const slow = await timed();
  assert.ok(slow.ms < 1500, `the page is sent at once (${slow.ms} ms)`);
  assert.match(visibleText(slow.html), /The tool is reading the scan with OCR/);
  const read = await reviewPageOnceScanRead(tool.url, REVIEW);
  assert.match(visibleText(read), /The scan, read by the tool's OCR, reads the same, word for word\./);
  assert.doesNotMatch(visibleText(read), /could not read this scan|is reading the scan/);
});

test("a paragraph's inciso is printed once when its words open with it, and in full before words that show only its last label", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  const words = "(1) cuando el huerto quede abandonado por más de tres meses.";
  const stored = JSON.parse(await readFile(record, "utf8")) as { operations: { wording: unknown }[] };
  stored.operations[0].wording = [{ inciso: "(a)", depth: 0, words: "(a) La Junta podrá revocar un permiso:" }, { inciso: "(a)(1)", depth: 1, words }];
  await writeFile(record, JSON.stringify(stored));
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW, tool.url))).text();
  const draft = visibleText(/<div\b[^>]*class="wording first"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? "");
  assert.ok(!draft.includes("(a) (a)"), "an inciso the words open with is not printed before them again");
  assert.ok(draft.includes(`(a)(1) ${words}`), "a nested inciso is printed in full before its words");
});

test("approving on the review page with the passphrase makes the amendment apply at once, with no restart", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const answer = await submitApproval(tool.url, TEST_PASSPHRASE);
  assert.equal(answer.status, 200, await answer.clone().text());
  assert.match(visibleText(await answer.text()), /Approved Ley 3-2026\. .* The Library was built again: In force\./);
  assert.ok(await exists(approvalOf(record)), "the approval is written beside the record");
  assert.match(visibleText(await (await fetch(new URL(REVIEW, tool.url))).text()), /Approved against the scan on \d{4}-\d{2}-\d{2}/);
  const card = cardOf(await (await fetch(tool.url)).text(), "huertos 6");
  assert.ok(visibleText(card).includes(LAW_3_WORDING), visibleText(card));
  assert.equal(statusOf(card)?.mark, "hand-applied");
});

test("a wrong or missing passphrase is refused, and nothing is approved", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const wrong = await submitApproval(tool.url, "not the passphrase at all");
  assert.equal(wrong.status, 403);
  assert.match(visibleText(await wrong.text()), /That is not the passphrase the keys were set up with\. Nothing was approved\./);
  for (const missing of [undefined, ""]) {
    const answer = await submitApproval(tool.url, missing);
    assert.equal(answer.status, 400);
    assert.match(visibleText(await answer.text()), /No passphrase was typed\. Nothing was approved\./);
  }
  assert.ok(!(await exists(approvalOf(record))), "no approval is written");
});

test("an approval that does not come from the Reader's own pages is refused, even with the right passphrase", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const elsewhere: [string, Record<string, string>][] = [
    ["a direct request, from no page", {}],
    ["a form on another website", { origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" }],
    ["another origin on this machine", { origin: "http://127.0.0.1:1", "sec-fetch-site": "same-site" }],
    ["a page that says it is the Reader but is not on the same site", { origin: new URL(tool.url).origin, "sec-fetch-site": "cross-site" }],
  ];
  for (const [what, headers] of elsewhere) {
    const answer = await submitApproval(tool.url, TEST_PASSPHRASE, headers);
    assert.equal(answer.status, 403, what);
    assert.match(await answer.text(), /Writing is refused unless it comes from the Reader's own pages\. Nothing was approved\./, what);
  }
  assert.ok(!(await exists(approvalOf(record))), "no approval is written");
});

test("an approval of a record changed since the review page showed it is refused", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW, tool.url))).text();
  const shown = [...html.matchAll(/name="fingerprint" value="([0-9a-f]{64})"/g)].map((m) => m[1]);
  await writeFile(record, (await readFile(record, "utf8")).replace("tres meses", "dos meses"));
  const body = new URLSearchParams([...shown.map((f) => ["fingerprint", f]), ["passphrase", TEST_PASSPHRASE]]);
  const answer = await fetch(new URL(`${REVIEW}/approve`, tool.url), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", origin: new URL(tool.url).origin, "sec-fetch-site": "same-origin" },
    body,
  });
  assert.equal(answer.status, 409);
  assert.match(visibleText(await answer.text()), /The record has changed since the review page showed it\./);
  assert.ok(!(await exists(approvalOf(record))));
});

test("the passphrase is never written to disk or to the tool's output", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  await addLaw3Record(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const wrong = "una frase equivocada de prueba";
  assert.equal((await submitApproval(tool.url, wrong)).status, 403);
  assert.equal((await submitApproval(tool.url, TEST_PASSPHRASE)).status, 200);
  assert.equal((await submitApproval(tool.url, TEST_PASSPHRASE, {})).status, 403);

  for (const typed of [wrong, TEST_PASSPHRASE, encodeURIComponent(TEST_PASSPHRASE), new URLSearchParams({ p: TEST_PASSPHRASE }).toString().slice(2)]) {
    assert.ok(!tool.output().includes(typed), `the tool printed ${typed}`);
    for (const entry of await readdir(library, { withFileTypes: true, recursive: true })) {
      if (!entry.isFile()) continue;
      const file = join(entry.parentPath, entry.name);
      assert.ok(!(await readFile(file)).includes(typed), `${file} holds ${typed}`);
    }
  }
});

test("no other website can show the review page inside its own, where its form would pass for the Reader's", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  await addLaw3Record(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  for (const path of [REVIEW, "/review", "/"]) {
    const policy = (await fetch(new URL(path, tool.url))).headers.get("content-security-policy") ?? "";
    assert.match(policy, /frame-ancestors 'none'/, path);
  }
});

test("an approval file that cannot be used is reported on the review page, not passed over", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  await writeFile(approvalOf(record), "not an approval");
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = visibleText(await (await fetch(new URL(REVIEW, tool.url))).text());
  assert.match(html, /The approvals beside the record could not be used: it is not JSON\./);
  assert.match(html, /Not approved: this wording is a draft\./);
});

test("each provision is headed as the Reader heads it, with the exact change it makes beneath", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  await addLaw3Record(library);
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW, tool.url))).text();
  const operation = /<article\b[^>]*class="operation"[^>]*>([\s\S]*?)<\/article>/.exec(html)?.[1] ?? "";
  assert.equal(visibleText(/<h3>([\s\S]*?)<\/h3>/.exec(operation)?.[1] ?? ""), "Artículo 6 Revocación.");
  assert.equal(visibleText(/<p class="identity">([\s\S]*?)<\/p>/.exec(operation)?.[1] ?? ""), "Replaces the wording of huertos 6 from compilacion-2025 (es)");
});
