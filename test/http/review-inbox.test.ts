// Test place two: the Review inbox and what it lets the lawyer do (issue
// #191, part 1). Each test asks the running tool for a page, or presses a
// button on it as the lawyer's browser does, and reads the page or the file
// that comes back. Expected values are written by hand from the fixture
// library and the spec.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";

import { calendarDate } from "../../src/library/calendar.ts";
import { readVerificationKey } from "../../src/library/keys.ts";
import { checkRegister } from "../../src/library/register.ts";
import { checkSignedBaseText } from "../../src/library/signed-base-text.ts";
import { addLaw3Record, approveLaw3, approvalOf, COMPILATION_WORDING, LAW_3_WORDING } from "../fixtures/amendments.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { legislatureStandIn } from "../fixtures/legislature.ts";
import { TEST_PASSPHRASE } from "../fixtures/passphrase.ts";
import { copyWithUnregisteredPlazas } from "../fixtures/trial.ts";
import { visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const FROM_THE_READER = (url: string) => ({ "content-type": "application/x-www-form-urlencoded", origin: new URL(url).origin, "sec-fetch-site": "same-origin" });
const REPOSITORY = new URL("../../", import.meta.url);

async function tool(t: TestContext, library: string, env?: Record<string, string>): Promise<RunningTool> {
  const running = await startTool(library, env ? { env } : {});
  t.after(() => running.stop());
  return running;
}

async function page(running: RunningTool, path: string): Promise<string> {
  return (await fetch(new URL(path, running.url))).text();
}

/** The items of one group of the inbox ("problems", "needs-you", "coming", "done-fold"), each as its HTML. */
function itemsIn(html: string, group: string): string[] {
  const part = new RegExp(`<(section|details) class="${group}">([\\s\\S]*?)</\\1>\\n(?:<section|<details class="done-fold"|</div>)`).exec(html)?.[2] ?? "";
  return [...part.matchAll(/<li class="item"[^>]*>([\s\S]*?)<\/li>/g)].map(([, item]) => item);
}

function itemTitled(items: string[], title: string): string | undefined {
  return items.find((item) => item.includes(`<strong>${title}</strong>`));
}

/** The number on the Review button of a page, or 0 when it shows none. */
function waitingOn(html: string): number {
  return Number(/<a class="review-link button"[^>]*>Review <span class="waiting-count">(\d+)<\/span><\/a>/.exec(html)?.[1] ?? 0);
}

/** Presses the button of the form with this action in an item, with any field the lawyer fills in. */
async function press(running: RunningTool, item: string, action: string, typed: Record<string, string> = {}): Promise<Response> {
  const form = [...item.matchAll(/<form\b[^>]*action="([^"]*)"[^>]*>([\s\S]*?)<\/form>/g)].find(([, to]) => to === action);
  assert.ok(form, `the item has a button that sends to ${action}:\n${item}`);
  const body = new URLSearchParams();
  for (const [, name, value] of form[2].matchAll(/<input type="hidden" name="([^"]*)" value="([^"]*)">/g)) body.append(name, value.replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/&quot;/g, '"'));
  for (const [name, value] of Object.entries(typed)) body.append(name, value);
  return fetch(new URL(action, running.url), { method: "POST", headers: FROM_THE_READER(running.url), body, redirect: "manual" });
}

/** Every file in a library folder, by its path in it, with its bytes. */
async function filesIn(folder: string): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const entry of await readdir(folder, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) files.set(relative(folder, join(entry.parentPath, entry.name)), (await readFile(join(entry.parentPath, entry.name))).toString("base64"));
  }
  return files;
}

async function watchFile(library: string): Promise<Record<string, unknown>> {
  return JSON.parse(await readFile(join(library, "watch", "huertos.json"), "utf8"));
}

const NOTICE = (n: number, extra: Record<string, unknown> = {}) => ({
  bill: `P. del S. ${n}`,
  page: `https://sutra.oslpr.org/medidas/9${n}`,
  title: `Para enmendar la Ley de Huertos Comunitarios de Villa Inventada (${n}).`,
  foundOn: "2026-11-25",
  ...extra,
});

test("a law that passed, touches a body of law the Library holds and is not in its register is listed under Needs you, not prepared yet, with the request for the agent; the Review button counts it", async (t) => {
  const library = await copyOfFixture();
  const watch = await watchFile(library);
  watch.notices = [NOTICE(500, { stage: "law", sentToGovernor: "2026-11-02", becameLaw: { law: "Ley 9-2026", on: "2026-11-20" } })];
  await writeFile(join(library, "watch", "huertos.json"), JSON.stringify(watch, null, 2));
  const running = await tool(t, library);

  const inbox = await page(running, "/review");
  const needsYou = itemsIn(inbox, "needs-you");
  const law = itemTitled(needsYou, "Ley 9-2026");
  assert.ok(law, inbox);
  assert.match(visibleText(law), /^Needs you Ley 9-2026 Ley de Huertos Comunitarios de Villa Inventada Not prepared yet\. P\. del S\. 500 became Ley 9-2026, and it is not in the amendment register\./);
  const request = /<button type="button" class="copy-request" data-copy="([^"]*)">Copy the request for the agent<\/button>/.exec(law)?.[1];
  assert.ok(request?.includes("Prepare the amendment record for Ley 9-2026 (P. del S. 500)"), law);
  assert.ok(request?.includes("docs/agents/prepare-an-amendment.md"), "the request names the recipe");

  // The count is the same on the Reader's page and on Review, and counts every item that needs the lawyer.
  const counted = itemsIn(inbox, "problems").length + needsYou.length;
  assert.ok(counted >= 1);
  assert.equal(waitingOn(await page(running, "/")), counted);
  assert.equal(waitingOn(inbox), counted);
});

test("a followed bill with no readable stage has a 'still in the legislature' button; pressing it writes its stage to the watch file, and the checked-through date can then advance", async (t) => {
  // P. de la C. 101 is found by its number; P. del S. 202 is not on the stand-in's site at all, so its stage cannot be read.
  const site = await legislatureStandIn(t, [
    {
      id: 9101,
      code: "PC0101",
      kind: "Proyecto de la Cámara",
      title: "Para enmendar el Artículo 4-A de la Ley de Huertos Comunitarios de Villa Inventada.",
      filed: "01/12/2026",
      events: [
        { name: "Radicado", date: "01/12/2026" },
        { name: "Enviado a la Gobernadora", date: "11/10/2026" },
      ],
    },
  ]);
  const library = await copyOfFixture();
  // Checked an hour ago, so opening the Reader starts no check of its own.
  await writeFile(join(library, "watch", "riego.json"), JSON.stringify({ lastCheck: { at: new Date(Date.now() - 3_600_000).toISOString() } }));
  const watch = await watchFile(library);
  watch.lastCheck = { at: new Date(Date.now() - 3_600_000).toISOString() };
  await writeFile(join(library, "watch", "huertos.json"), JSON.stringify(watch, null, 2));
  const running = await tool(t, library, { LEX_WORKBENCH_LEGISLATURE_STAND_IN: site.origin });
  const checkNow = () => fetch(new URL("/watch/check", running.url), { method: "POST", headers: FROM_THE_READER(running.url), body: "", redirect: "manual" });

  // Before the lawyer says so, the bill fails every check, and the date stays.
  assert.equal((await checkNow()).status, 303);
  assert.equal((await watchFile(library)).amendmentsCheckedThrough, "2026-11-20");

  const bill = itemTitled(itemsIn(await page(running, "/review"), "needs-you"), "P. del S. 202");
  assert.ok(bill);
  assert.match(visibleText(bill), /The watch cannot tell where this bill stands/);
  const before = await watchFile(library);
  assert.equal((await press(running, bill, "/watch/in-the-legislature")).status, 303);

  // The file is what a hand edit would leave: the one stage written, and nothing else changed.
  const after = await watchFile(library);
  const expected = structuredClone(before) as { pendingBills: Record<string, unknown>[] };
  expected.pendingBills[1].stage = "in the legislature";
  assert.deepEqual(after, expected);
  assert.equal(itemTitled(itemsIn(await page(running, "/review"), "needs-you"), "P. del S. 202"), undefined, "it no longer waits for the lawyer");
  assert.ok(itemTitled(itemsIn(await page(running, "/review"), "coming"), "P. del S. 202"), "it is on its way");

  assert.equal((await checkNow()).status, 303);
  assert.equal((await watchFile(library)).amendmentsCheckedThrough, calendarDate(new Date()));
});

test("follow, dismiss and 'clear those already entered' each change the watch file as a hand edit would, and nothing else", async (t) => {
  const library = await copyOfFixture();
  const watch = await watchFile(library);
  watch.notices = [
    NOTICE(601, { stage: "in the legislature" }),
    NOTICE(602, { filedOn: "2026-11-01" }),
    NOTICE(603, { stage: "law", becameLaw: { law: "Ley 12-2024", on: "2024-03-01" } }),
  ];
  await writeFile(join(library, "watch", "huertos.json"), JSON.stringify(watch, null, 2));
  const running = await tool(t, library);
  const others = async () => {
    const files = await filesIn(library);
    files.delete(join("watch", "huertos.json"));
    return files;
  };
  const untouched = await others();
  const needsYou = async () => itemsIn(await page(running, "/review"), "needs-you");

  let expected = structuredClone(await watchFile(library)) as { pendingBills: Record<string, unknown>[]; notices: Record<string, unknown>[] };
  const dismissed = itemTitled(await needsYou(), "P. del S. 601");
  assert.ok(dismissed);
  assert.equal((await press(running, dismissed, "/watch/dismiss")).status, 303);
  expected.notices[0].dismissed = true;
  assert.deepEqual(await watchFile(library), expected);

  const followed = itemTitled(await needsYou(), "P. del S. 602");
  assert.ok(followed);
  // A number that is not a provision of this body of law changes nothing.
  assert.equal((await press(running, followed, "/watch/follow", { touches: "6, 99" })).status, 400);
  assert.deepEqual(await watchFile(library), expected);
  assert.equal((await press(running, followed, "/watch/follow", { touches: "6, Artículo 5" })).status, 303);
  const [, second, third] = expected.notices;
  expected = {
    ...expected,
    pendingBills: [
      ...expected.pendingBills,
      {
        ...second,
        touches: [
          { identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" },
          { identity: "huertos 5 from compilacion-2025", addressAtTheTime: "huertos 5" },
        ],
      },
    ],
    notices: [expected.notices[0], third],
  };
  assert.deepEqual(await watchFile(library), expected);

  const entered = itemTitled(await needsYou(), "1 notice of a law already in the Library");
  assert.ok(entered);
  assert.equal((await press(running, entered, "/watch/clear-entered")).status, 303);
  expected.notices[1].dismissed = true;
  assert.deepEqual(await watchFile(library), expected);

  const left = await needsYou();
  for (const bill of ["P. del S. 601", "P. del S. 602", "P. del S. 603"]) assert.ok(!left.some((item) => item.includes(bill)), `${bill} no longer waits`);
  assert.deepEqual(await others(), untouched, "no other file changed");

  // A button pressed from anywhere but the Reader's own pages changes nothing.
  const refused = await fetch(new URL("/watch/clear-entered", running.url), { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "in=huertos", redirect: "manual" });
  assert.equal(refused.status, 403);
});

test("a fault the tool found at start, a record whose law is not in the register, is listed under Problem with the terminal's words", async (t) => {
  const library = await copyOfFixture();
  await addLaw3Record(library);
  const running = await tool(t, library);

  const line = /^huertos: Ley 3-2026 .* is not in the amendment register .*$/m.exec(running.output())?.[0];
  assert.ok(line, running.output());
  const problems = itemsIn(await page(running, "/review"), "problems");
  assert.ok(
    problems.some((item) => visibleText(item).includes(line) && item.includes(`<span class="chip flagged">Problem</span>`)),
    problems.join("\n"),
  );
});

test("the review page of a law not in the register says so at the top, and shows each change's wording before and after", async (t) => {
  const library = await copyOfFixture();
  await addLaw3Record(library);
  const running = await tool(t, library);

  const html = await page(running, "/review/huertos/ley-3-2026");
  const draft = /<section class="draft">([\s\S]*?)<\/section>/.exec(html)?.[1] ?? "";
  const top = /<h2>[\s\S]*?<\/h2>\s*<p class="not-in-register">([\s\S]*?)<\/p>/.exec(draft)?.[1];
  assert.ok(top, "the first thing under the law's heading is where it stands");
  assert.equal(
    visibleText(top),
    "Not in the amendment register. Ley 3-2026 is not entered in the amendment register of Ley de Huertos Comunitarios de Villa Inventada, so nothing on this page applies until it is.",
  );
  const change = /<article class="operation" data-identity="huertos 6 from compilacion-2025"[\s\S]*?<\/article>/.exec(draft)?.[0] ?? "";
  const before = /<div class="wording before">([\s\S]*?)<\/div>/.exec(change)?.[1] ?? "";
  const after = /<div class="wording first">([\s\S]*?)<\/div>/.exec(change)?.[1] ?? "";
  assert.equal(visibleText(before), `Before: the wording served now ${COMPILATION_WORDING}`);
  assert.equal(visibleText(after), `After: the record's draft, typed, which approving signs ${LAW_3_WORDING}`);
  assert.ok(change.indexOf("wording before") < change.indexOf("wording first"), "before comes first, beside after");
});

test("'Sign as received' in the browser writes a signature file the existing check accepts; an unsigned PDF is offered in the inbox with that button", async (t) => {
  const library = await copyWithUnregisteredPlazas();
  const pdf = join(library, "bodies", "plazas", "texto.pdf");
  await rm(`${pdf}.signature.json`);
  const running = await tool(t, library);

  const item = itemTitled(itemsIn(await page(running, "/review"), "needs-you"), "A new PDF to sign as received");
  assert.ok(item);
  assert.match(item, /<details class="more"><summary>Details<\/summary>\n<p>bodies\/plazas\/texto\.pdf<\/p>\n<p>SHA-256 fingerprint [0-9a-f]{64}<\/p>/);

  // A wrong passphrase signs nothing.
  assert.equal((await press(running, item, "/sign-received", { passphrase: "not the passphrase" })).status, 403);
  await assert.rejects(readFile(`${pdf}.signature.json`));

  assert.equal((await press(running, item, "/sign-received", { passphrase: TEST_PASSPHRASE })).status, 303);
  const verdict = await checkSignedBaseText(await readVerificationKey(library), pdf, await readFile(pdf));
  assert.equal(verdict.kind, "verified", verdict.kind === "problem" ? verdict.problem : "");
  assert.equal(itemTitled(itemsIn(await page(running, "/review"), "needs-you"), "A new PDF to sign as received"), undefined, "it no longer waits");
  assert.ok(!running.output().includes(TEST_PASSPHRASE), "the passphrase is never printed");
});

test("a write of the register, an approval and a PDF signature, each stopped half way, leaves the earlier file as it was and readable", async (t) => {
  const library = await copyOfFixture();
  const record = await approveLaw3(library);
  const plazas = await copyWithUnregisteredPlazas();
  const pdf = join(plazas, "bodies", "plazas", "texto.pdf");
  await rm(`${pdf}.signature.json`);
  const running = await tool(t, library);
  const other = await tool(t, plazas);
  // Each write is stopped half way: a folder stands where the tool writes the file before moving it into place.
  const obstruct = (path: string, by: RunningTool) => mkdir(`${path}.${by.pid}.writing`);

  // The register, signed again on its review page.
  const register = join(library, "registers", "huertos.json");
  const registerBefore = await readFile(register, "utf8");
  await obstruct(register, running);
  const review = await page(running, "/definition-review/huertos");
  const signForm = /<form class="sign"[\s\S]*?<\/form>/.exec(review)?.[0] ?? "";
  assert.equal((await press(running, signForm, "/definition-review/huertos/sign", { passphrase: TEST_PASSPHRASE })).status, 500);
  assert.equal(await readFile(register, "utf8"), registerBefore);
  assert.equal((await checkRegister(await readVerificationKey(library), library, "huertos")).kind, "verified");

  // The approval, made again on the record's review page.
  const approval = approvalOf(record);
  const approvalBefore = await readFile(approval, "utf8");
  await obstruct(approval, running);
  const approveForm = /<form class="approve"[\s\S]*?<\/form>/.exec(await page(running, "/review/huertos/ley-3-2026"))?.[0] ?? "";
  const fields = new URLSearchParams([...approveForm.matchAll(/name="fingerprint" value="([0-9a-f]{64})"/g)].map(([, f]) => ["fingerprint", f]));
  fields.append("passphrase", TEST_PASSPHRASE);
  const approving = await fetch(new URL("/review/huertos/ley-3-2026/approve", running.url), { method: "POST", headers: FROM_THE_READER(running.url), body: fields, redirect: "manual" });
  assert.equal(approving.status, 500);
  assert.equal(await readFile(approval, "utf8"), approvalBefore);
  assert.ok(visibleText(await page(running, "/review/huertos/ley-3-2026")).includes("Approved against the scan on"), "the approval still reads");

  // The PDF's signature, signed as received: nothing half written is left, and the PDF still waits to be signed.
  await obstruct(`${pdf}.signature.json`, other);
  const item = itemTitled(itemsIn(await page(other, "/review"), "needs-you"), "A new PDF to sign as received");
  assert.ok(item);
  assert.equal((await press(other, item, "/sign-received", { passphrase: TEST_PASSPHRASE })).status, 500);
  await assert.rejects(readFile(`${pdf}.signature.json`));
  assert.ok(itemTitled(itemsIn(await page(other, "/review"), "needs-you"), "A new PDF to sign as received"));
});

test("a register written in a format version the tool does not know serves no text of that body of law, and the inbox and the terminal say why", async (t) => {
  const library = await copyOfFixture();
  const file = join(library, "registers", "riego.json");
  await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, "utf8")), formatVersion: 2 }, null, 2));
  const running = await tool(t, library);

  const why = "is written in format version 2, and this copy of the tool reads only version 1";
  assert.match(running.output(), new RegExp(`No text of riego is served: .*${why}`));
  assert.ok(itemsIn(await page(running, "/review"), "problems").some((item) => visibleText(item).includes(why)));
  const reader = await page(running, "/?body=riego");
  assert.doesNotMatch(reader, /<article\b[^>]*class="provision"/, "no provision of riego is served");
  // The other body of law is served as before.
  assert.match(await page(running, "/"), /<article\b[^>]*class="provision"/);
});

/** A page's words as the lawyer sees them before opening any Details fold: what is folded, and every tag, left out. */
function shownUnfolded(html: string): string {
  let text = html.replace(/<head>[\s\S]*?<\/head>/, "").replace(/<header class="masthead">[\s\S]*?<\/header>/, "");
  // Innermost folds first, until none is left.
  for (let before = ""; before !== text; ) {
    before = text;
    text = text.replace(/<details\b[^>]*>(?:(?!<details\b)[\s\S])*?<\/details>/g, "");
  }
  return visibleText(text);
}

test("no review page shows a fingerprint or a file path outside a Details fold", async (t) => {
  const library = await copyWithUnregisteredPlazas();
  await rm(join(library, "bodies", "plazas", "texto.pdf.signature.json"));
  const record = await addLaw3Record(library);
  // A scan that is not the one the record names, so the page has a fingerprint to say.
  await writeFile(join(record, "..", "ley-3-2026.pdf"), `${await readFile(join(record, "..", "ley-3-2026.pdf"), "latin1")}\n%changed`, "latin1");
  const running = await tool(t, library);
  const fingerprint = /\b[0-9a-f]{64}\b/;
  const path = /[\w.-]+\/[\w.-]+\.(?:json|pdf|txt|md)\b|\b[\w-]+\.(?:json|pdf)\b/;

  const pages = new Map<string, string>([
    ["/review", await page(running, "/review")],
    ["/review/huertos/ley-3-2026", await page(running, "/review/huertos/ley-3-2026")],
    ["/definition-review/huertos", await page(running, "/definition-review/huertos")],
    ["/definition-review/plazas", await page(running, "/definition-review/plazas")],
  ]);
  for (const [where, html] of pages) {
    const shown = shownUnfolded(html);
    assert.doesNotMatch(shown, fingerprint, `${where} shows a fingerprint outside Details: ${shown}`);
    assert.doesNotMatch(shown, path, `${where} shows a file path outside Details: ${shown}`);
  }
  assert.match(pages.get("/review/huertos/ley-3-2026") ?? "", fingerprint, "the fingerprint is still there, under Details");
});

test("the recipe for preparing an amendment exists, AGENTS.md points to it, and ADR 0009 matches it", async () => {
  const read = (path: string) => readFile(new URL(path, REPOSITORY), "utf8");
  const recipe = await read("docs/agents/prepare-an-amendment.md");
  assert.match(recipe, /## The files you may write/);
  assert.match(recipe, /## When to stop and tell the lawyer/);
  assert.match(recipe, /"transcribedBy": "model draft"/);
  assert.match(await read("AGENTS.md"), /\(docs\/agents\/prepare-an-amendment\.md\)/);
  const adr = await read("docs/adr/0009-the-lawyer-signs-the-pdf-only.md");
  assert.doesNotMatch(adr, /the amendment records and every signature file stay closed to them/);
  assert.match(adr, /prepare-an-amendment\.md/);
});
