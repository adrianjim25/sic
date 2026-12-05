// Test place two: the review page, where the lawyer reads an amendment
// record's draft beside the law's scan and approves it with the passphrase
// (ADR 0002, issue #13). Writing is refused unless it comes from the Reader's
// own pages, so another website open in the browser cannot approve anything,
// and the passphrase is never written to disk or to the tool's output.
// Expected values are written by hand from the fixture amendment.

import { test } from "node:test";
import assert from "node:assert/strict";
import { access, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { LAW_3_WORDING, addLaw3Record, approvalOf, enterLaw3Of2026 } from "../fixtures/amendments.ts";
import { TEST_PASSPHRASE } from "../fixtures/passphrase.ts";
import { cardOf, statusOf, visibleText } from "./cards.ts";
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

test("a second, independent draft is shown beside the record's, with the words where they differ marked", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  await writeFile(
    `${record}.second-draft.json`,
    JSON.stringify({
      operations: [
        {
          identity: "huertos 6 from compilacion-2025",
          language: "es",
          transcribedBy: "OCR draft",
          wording: [{ depth: 0, words: "La Junta podrá revocar un permiso por voto de la mayoría de sus miembros cuando el huerto quede abandonado por más de cuatro meses." }],
        },
      ],
    }),
  );
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW, tool.url))).text();
  const first = /<div\b[^>]*class="wording first"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? "";
  const second = /<div\b[^>]*class="wording second"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? "";
  assert.deepEqual([...first.matchAll(/<mark\b[^>]*>([^<]*)<\/mark>/g)].map((m) => m[1]), ["tres"], "only the word that differs is marked in the record's draft");
  assert.deepEqual([...second.matchAll(/<mark\b[^>]*>([^<]*)<\/mark>/g)].map((m) => m[1]), ["cuatro"], "and in the second draft");
  assert.match(visibleText(second), /OCR draft/);
  assert.match(visibleText(html), /Neither draft on this page is Library text/);

  // The build never reads the second draft: the tool started without a problem about it, and its wording is on no card.
  assert.doesNotMatch(tool.output(), /second-draft/);
  assert.ok(!(await (await fetch(tool.url)).text()).includes("cuatro meses"));
});

test("the review page says first whether the two drafts agree, and folds away a second draft that adds nothing", async (t) => {
  const pageWithSecondDraft = async (words: string) => {
    const library = await copyOfFixture();
    await enterLaw3Of2026(library);
    const record = await addLaw3Record(library);
    await writeFile(`${record}.second-draft.json`, JSON.stringify({ operations: [{ identity: "huertos 6 from compilacion-2025", language: "es", transcribedBy: "OCR draft", wording: [{ depth: 0, words }] }] }));
    const tool = await startTool(library);
    t.after(() => tool.stop());
    return (await fetch(new URL(REVIEW, tool.url))).text();
  };

  const same = await pageWithSecondDraft(LAW_3_WORDING);
  assert.match(visibleText(same), /The second draft, OCR draft, reads the same, word for word\./);
  assert.match(same, /<details class="second-draft"><summary>Show the second draft<\/summary>\s*<div class="wording second">/);
  assert.doesNotMatch(same, /<mark class="differs">/);

  const differs = await pageWithSecondDraft(LAW_3_WORDING.replace("tres", "cuatro"));
  assert.match(visibleText(differs), /1 word differs The two drafts differ at the marked words\./);
  assert.doesNotMatch(differs, /<details class="second-draft">/);
});

test("the same words under a different inciso are a difference between the drafts, shown and marked", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  const words = "(1) cuando el huerto quede abandonado por más de tres meses.";
  const stored = JSON.parse(await readFile(record, "utf8")) as { operations: { wording: unknown }[] };
  const opening = { inciso: "(a)", depth: 0, words: "(a) La Junta podrá revocar un permiso:" };
  stored.operations[0].wording = [opening, { inciso: "(a)(1)", depth: 1, words }];
  await writeFile(record, JSON.stringify(stored));
  const secondDraft = (inciso: string) =>
    writeFile(`${record}.second-draft.json`, JSON.stringify({ operations: [{ identity: "huertos 6 from compilacion-2025", language: "es", transcribedBy: "OCR draft", wording: [opening, { inciso, depth: 1, words }] }] }));
  const marksIn = (html: string, draft: string) =>
    [...(new RegExp(`<div\\b[^>]*class="wording ${draft}"[^>]*>([\\s\\S]*?)</div>`).exec(html)?.[1] ?? "").matchAll(/<mark\b[^>]*>([^<]*)<\/mark>/g)].map((m) => m[1]);

  await secondDraft("(b)(1)");
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const differs = await (await fetch(new URL(REVIEW, tool.url))).text();
  assert.deepEqual(marksIn(differs, "first"), ["(a)(1)"], "the record's inciso is shown and marked");
  assert.deepEqual(marksIn(differs, "second"), ["(b)(1)"], "and the second draft's");
  assert.match(visibleText(differs), /1 word differs/);
  assert.doesNotMatch(differs, /<details class="second-draft">/, "a draft that differs is never folded away");

  // The same inciso in both: the drafts agree. An inciso the words open with in full is not printed twice;
  // one the words show only the last label of stays, so the page never hides which inciso a paragraph is under.
  await secondDraft("(a)(1)");
  const same = await (await fetch(new URL(REVIEW, tool.url))).text();
  assert.match(visibleText(same), /reads the same, word for word/);
  assert.ok(!visibleText(same).includes("(a) (a)"), "an inciso the words open with is not printed before them again");
  assert.ok(visibleText(same).includes(`(a)(1) ${words}`), "a nested inciso is printed in full before its words");
});

test("drafts too long to compare still show each paragraph's full inciso", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  // 2,001 words in each draft: more than the comparison takes, so nothing is marked.
  const words = `(1) ${Array.from({ length: 2000 }, () => "huerto").join(" ")}`;
  const stored = JSON.parse(await readFile(record, "utf8")) as { operations: { wording: unknown }[] };
  stored.operations[0].wording = [{ inciso: "(a)(1)", depth: 1, words }];
  await writeFile(record, JSON.stringify(stored));
  await writeFile(`${record}.second-draft.json`, JSON.stringify({ operations: [{ identity: "huertos 6 from compilacion-2025", language: "es", transcribedBy: "OCR draft", wording: [{ inciso: "(b)(1)", depth: 1, words }] }] }));
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const html = await (await fetch(new URL(REVIEW, tool.url))).text();
  const draft = (which: string) => visibleText(new RegExp(`<div\\b[^>]*class="wording ${which}"[^>]*>([\\s\\S]*?)</div>`).exec(html)?.[1] ?? "");
  assert.match(visibleText(html), /The drafts are too long to mark where they differ; read both in full\./);
  assert.ok(draft("first").includes("(a)(1) (1) huerto"), "the record's draft shows its inciso");
  assert.ok(draft("second").includes("(b)(1) (1) huerto"), "and the second draft shows its own");
  assert.doesNotMatch(html, /<details class="second-draft">/, "drafts that were not compared are never folded away");
});

test("approving on the review page with the passphrase makes the amendment apply when the tool next starts", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const record = await addLaw3Record(library);
  const first = await startTool(library);

  const answer = await submitApproval(first.url, TEST_PASSPHRASE);
  assert.equal(answer.status, 200, await answer.clone().text());
  assert.match(visibleText(await answer.text()), /Approved Ley 3-2026\. .* It applies when the tool is next started\./);
  assert.ok(await exists(approvalOf(record)), "the approval is written beside the record");
  assert.ok(!visibleText(cardOf(await (await fetch(first.url)).text(), "huertos 6")).includes(LAW_3_WORDING), "what is served changes only at the next start");
  assert.match(visibleText(await (await fetch(new URL(REVIEW, first.url))).text()), /Approved against the scan on \d{4}-\d{2}-\d{2}/);
  await first.stop();

  const tool = await startTool(library);
  t.after(() => tool.stop());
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
