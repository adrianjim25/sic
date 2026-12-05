// Test place two: the Review inbox and what it lets the lawyer do (issue
// #191, part 1). Each test asks the running tool for a page, or presses a
// button on it as the lawyer's browser does, and reads the page or the file
// that comes back. Expected values are written by hand from the fixture
// library and the spec.

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { appendFile, chmod, cp, mkdir, readdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join, relative } from "node:path";

import { calendarDate } from "../../src/library/calendar.ts";
import { readVerificationKey } from "../../src/library/keys.ts";
import { checkRegister, signRegister } from "../../src/library/register.ts";
import { checkSignedBaseText } from "../../src/library/signed-base-text.ts";
import { signWithTestPassphrase } from "../fixtures/passphrase.ts";
import { addLaw3Record, amendmentsFolder, approve, approveLaw3, approvalOf, COMPILATION_WORDING, enterLaw, enterLaw3Of2026, LAW_3_WORDING, recordOf } from "../fixtures/amendments.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { legislatureStandIn } from "../fixtures/legislature.ts";
import { TEST_PASSPHRASE } from "../fixtures/passphrase.ts";
import { textPdf } from "../fixtures/text-pdf.ts";
import { copyWithUnregisteredPlazas, PLAZAS_PAGES } from "../fixtures/trial.ts";
import { reviewPageOnceScanRead, visibleText } from "./cards.ts";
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
  assert.match(visibleText(bill), /The watch cannot tell where this bill stands: its entry in the watch file gives no page/);
  const before = await watchFile(library);
  assert.equal((await press(running, bill, "/watch/in-the-legislature")).status, 303);

  // The file is what a hand edit would leave: the one stage written, and nothing else changed.
  const after = await watchFile(library);
  const expected = structuredClone(before) as { pendingBills: Record<string, unknown>[] };
  expected.pendingBills[1].stage = "in the legislature";
  assert.deepEqual(after, expected);
  assert.equal(itemTitled(itemsIn(await page(running, "/review"), "needs-you"), "P. del S. 202"), undefined, "it no longer waits for the lawyer");
  const coming = itemTitled(itemsIn(await page(running, "/review"), "coming"), "P. del S. 202");
  assert.ok(coming, "it is on its way");
  assert.ok(!coming.includes('class="chip'), "the heading says where it stands, so the item carries no state of its own");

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

  // The two measures to follow or dismiss sit under one line that opens, and count as one item, beside the notice already entered.
  const inbox = await page(running, "/review");
  const fold = /<details class="notices-fold"><summary>([^<]*)<\/summary>([\s\S]*?)<\/details>\n<\/section>/.exec(inbox);
  assert.equal(fold?.[1], "2 measures the watch found name a body of law you hold. Open to follow or dismiss each.");
  assert.equal((fold?.[2].match(/<li class="item"/g) ?? []).length, 2);
  assert.equal(waitingOn(inbox), (await needsYou()).length - 2 + 1);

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
  for (const bill of ["P. del S. 601", "P. del S. 603"]) assert.ok(!left.some((item) => item.includes(bill)), `${bill} no longer waits`);
  // Followed, it waits only for the watch to read where it stands.
  assert.match(visibleText(itemTitled(left, "P. del S. 602") ?? ""), /has not read where this bill stands yet/);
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

/** A copy of the fixture with a new PDF in sources/mercados/, unsigned, and no definition of mercados yet: as the lawyer receives one. */
async function withReceivedPdf(): Promise<{ library: string; pdf: string }> {
  const library = await copyOfFixture();
  await mkdir(join(library, "sources", "mercados"), { recursive: true });
  const pdf = join(library, "sources", "mercados", "reglamento.es.pdf");
  await writeFile(pdf, textPdf([["Sección 1.1.- Alcance.", "Este Reglamento rige los mercados."]]));
  return { library, pdf };
}

test("'Sign as received' in the browser writes a signature file the existing check accepts; an unsigned PDF with no definition yet is offered in the inbox with that button", async (t) => {
  const { library, pdf } = await withReceivedPdf();
  const running = await tool(t, library);

  const item = itemTitled(itemsIn(await page(running, "/review"), "needs-you"), "A new PDF to sign as received");
  assert.ok(item);
  assert.match(item, /<details class="more"><summary>Details<\/summary>\n<p>sources\/mercados\/reglamento\.es\.pdf<\/p>\n<p>SHA-256 fingerprint [0-9a-f]{64}<\/p>/);

  // A wrong passphrase signs nothing.
  assert.equal((await press(running, item, "/sign-received", { passphrase: "not the passphrase" })).status, 403);
  await assert.rejects(readFile(`${pdf}.signature.json`));

  assert.equal((await press(running, item, "/sign-received", { passphrase: TEST_PASSPHRASE })).status, 303);
  const verdict = await checkSignedBaseText(await readVerificationKey(library), pdf, await readFile(pdf));
  assert.equal(verdict.kind, "verified", verdict.kind === "problem" ? verdict.problem : "");
  assert.equal(itemTitled(itemsIn(await page(running, "/review"), "needs-you"), "A new PDF to sign as received"), undefined, "it no longer waits");
  assert.ok(!running.output().includes(TEST_PASSPHRASE), "the passphrase is never printed");
});

test("a PDF an agent has already worked on is never signed as received: the inbox points to its body of law's review page, where one passphrase entry signs it with the register, and the button is refused", async (t) => {
  // Plazas has a definition already, and both its base PDF and a new PDF beside its sources are unsigned.
  const library = await copyWithUnregisteredPlazas(PLAZAS_PAGES, { unsigned: true });
  const base = join(library, "bodies", "plazas", "texto.pdf");
  await mkdir(join(library, "sources", "plazas"), { recursive: true });
  const other = join(library, "sources", "plazas", "nuevo.pdf");
  await writeFile(other, await readFile(base));
  const running = await tool(t, library);

  const inbox = await page(running, "/review");
  assert.equal(itemTitled(itemsIn(inbox, "needs-you"), "A new PDF to sign as received"), undefined, "no signing button is offered");
  // The base PDF the definition names is the one an agent worked on: its body of law's item says where it is signed. The other is a PDF nothing uses: no alarm, and not counted.
  assert.equal(itemTitled(itemsIn(inbox, "problems"), "An unsigned PDF that an agent has already worked on"), undefined);
  const plazas = itemTitled(itemsIn(inbox, "needs-you"), "Reglamento de Plazas de Villa Inventada");
  assert.ok(plazas, inbox);
  assert.match(visibleText(plazas), /from a PDF not signed yet\. On its review page, compare the pages the page check flags, then type your passphrase once: it signs the PDF and its amendment register together\./);
  assert.match(plazas, /href="\/definition-review\/plazas"/);
  assert.ok(plazas.includes(`<p>bodies/plazas/texto.pdf</p>\n<p>SHA-256 fingerprint ${createHash("sha256").update(await readFile(base)).digest("hex")}</p>`), plazas);
  // Nothing about this PDF sends the lawyer to the terminal.
  for (const item of [...itemsIn(inbox, "problems"), ...itemsIn(inbox, "needs-you")]) assert.doesNotMatch(visibleText(item), /terminal|npm run passphrase/, item);
  const unused = itemTitled(itemsIn(inbox, "coming"), "A PDF that nothing uses");
  assert.ok(unused, inbox);
  assert.match(visibleText(unused), /^A PDF that nothing uses .* no definition names it, so none of it is served\. Nothing to do\./);
  assert.match(unused, /npm run passphrase -- sign library\/sources\/plazas\/nuevo\.pdf/);

  // The button, sent all the same with the right fingerprint and passphrase, signs neither.
  for (const [file, path] of [["sources/plazas/nuevo.pdf", other], ["bodies/plazas/texto.pdf", base]]) {
    const body = new URLSearchParams({ file, pdf: createHash("sha256").update(await readFile(path)).digest("hex"), passphrase: TEST_PASSPHRASE });
    const answer = await fetch(new URL("/sign-received", running.url), { method: "POST", headers: FROM_THE_READER(running.url), body, redirect: "manual" });
    assert.ok([404, 409].includes(answer.status), `${file}: ${answer.status}`);
    if (answer.status === 409) assert.match(visibleText(await answer.text()), /is not signed as received here\. The PDF its definition names is signed on that body of law's review page, with its amendment register, by one passphrase entry\. Nothing was signed\./);
    await assert.rejects(readFile(`${path}.signature.json`));
  }
});

test("a write of the register, an approval and a PDF signature that cannot finish leaves the earlier file as it was and readable", { skip: process.getuid?.() === 0 && "a read-only folder does not stop root from writing" }, async (t) => {
  const library = await copyOfFixture();
  const record = await approveLaw3(library);
  const { library: received, pdf } = await withReceivedPdf();
  const running = await tool(t, library);
  const other = await tool(t, received);
  // Each write is stopped: the folder it is written in takes no new file, so nothing can be written beside the file and moved into place.
  const readOnly = async (folder: string) => {
    await chmod(folder, 0o555);
    t.after(() => chmod(folder, 0o755));
  };

  // The register, signed again on its review page.
  const register = join(library, "registers", "huertos.json");
  const registerBefore = await readFile(register, "utf8");
  const review = await page(running, "/definition-review/huertos");
  const signForm = /<form class="sign"[\s\S]*?<\/form>/.exec(review)?.[0] ?? "";
  await readOnly(join(library, "registers"));
  assert.equal((await press(running, signForm, "/definition-review/huertos/sign", { passphrase: TEST_PASSPHRASE })).status, 500);
  assert.equal(await readFile(register, "utf8"), registerBefore);
  assert.equal((await checkRegister(await readVerificationKey(library), library, "huertos")).kind, "verified");

  // The approval, made again on the record's review page.
  const approval = approvalOf(record);
  const approvalBefore = await readFile(approval, "utf8");
  const approveForm = /<form class="approve"[\s\S]*?<\/form>/.exec(await page(running, "/review/huertos/ley-3-2026"))?.[0] ?? "";
  const fields = new URLSearchParams([...approveForm.matchAll(/name="fingerprint" value="([0-9a-f]{64})"/g)].map(([, f]) => ["fingerprint", f]));
  fields.append("passphrase", TEST_PASSPHRASE);
  await readOnly(join(record, ".."));
  const approving = await fetch(new URL("/review/huertos/ley-3-2026/approve", running.url), { method: "POST", headers: FROM_THE_READER(running.url), body: fields, redirect: "manual" });
  assert.equal(approving.status, 500);
  assert.equal(await readFile(approval, "utf8"), approvalBefore);
  assert.ok(visibleText(await page(running, "/review/huertos/ley-3-2026")).includes("Approved against the scan on"), "the approval still reads");

  // The PDF's signature, signed as received: nothing half written is left, and the PDF still waits to be signed.
  const item = itemTitled(itemsIn(await page(other, "/review"), "needs-you"), "A new PDF to sign as received");
  assert.ok(item);
  await readOnly(join(pdf, ".."));
  assert.equal((await press(other, item, "/sign-received", { passphrase: TEST_PASSPHRASE })).status, 500);
  await assert.rejects(readFile(`${pdf}.signature.json`));
  assert.deepEqual(await readdir(join(pdf, "..")), ["reglamento.es.pdf"]);
  assert.ok(itemTitled(itemsIn(await page(other, "/review"), "needs-you"), "A new PDF to sign as received"));
});

test("two buttons pressed at once on one watch file both take effect, and so does a button pressed while a check runs", async (t) => {
  const site = await legislatureStandIn(t, [
    {
      id: 9300,
      code: "PC0300",
      kind: "Proyecto de la Cámara",
      title: "Para enmendar el Artículo 5 de la Ley de Huertos Comunitarios de Villa Inventada.",
      filed: "02/03/2026",
      events: [{ name: "Radicado", date: "02/03/2026" }],
    },
  ]);
  let answerThePage!: () => void;
  site.slowPages.set(9300, new Promise((resolve) => (answerThePage = resolve)));
  const library = await copyOfFixture();
  const hourAgo = { at: new Date(Date.now() - 3_600_000).toISOString() };
  await writeFile(join(library, "watch", "riego.json"), JSON.stringify({ lastCheck: hourAgo }));
  await writeFile(
    join(library, "watch", "huertos.json"),
    JSON.stringify({
      lastCheck: hourAgo,
      pendingBills: [{ bill: "P. de la C. 300", page: "https://sutra.oslpr.org/medidas/9300", stage: "in the legislature", touches: [{ identity: "huertos 5 from compilacion-2025", addressAtTheTime: "huertos 5" }] }],
      notices: [NOTICE(701), NOTICE(702), NOTICE(703)],
    }),
  );
  const running = await tool(t, library, { LEX_WORKBENCH_LEGISLATURE_STAND_IN: site.origin });
  const needsYou = await itemsIn(await page(running, "/review"), "needs-you");
  const dismiss = (bill: string) => press(running, itemTitled(needsYou, bill) ?? "", "/watch/dismiss");

  const [first, second] = await Promise.all([dismiss("P. del S. 701"), dismiss("P. del S. 702")]);
  assert.deepEqual([first.status, second.status], [303, 303]);
  const dismissed = () => watchFile(library).then((f) => (f.notices as { bill: string; dismissed?: boolean }[]).filter((n) => n.dismissed).map((n) => n.bill));
  assert.deepEqual(await dismissed(), ["P. del S. 701", "P. del S. 702"]);

  // A check is running, held on the bill's page; a button pressed meanwhile is kept by the check that ends after it.
  const checked = fetch(new URL("/watch/check", running.url), { method: "POST", headers: FROM_THE_READER(running.url), body: "", redirect: "manual" });
  const until = Date.now() + 30_000;
  while (!site.requests.some((r) => r.startsWith("/medidas/9300"))) {
    assert.ok(Date.now() < until, "the check reads the bill's page");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  assert.equal((await dismiss("P. del S. 703")).status, 303);
  answerThePage();
  assert.equal((await checked).status, 303);
  assert.deepEqual(await dismissed(), ["P. del S. 701", "P. del S. 702", "P. del S. 703"]);
  assert.ok((await watchFile(library)).lastCheck, "the check recorded itself too");
});

test("an approval made in the browser changes the served text at once, with no restart, and the answer says the law is in force (issue #191, 2a)", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  await addLaw3Record(library);
  const running = await tool(t, library);
  assert.ok(!visibleText(await page(running, "/")).includes(LAW_3_WORDING), "before the approval the old wording is served");
  const approveForm = /<form class="approve"[\s\S]*?<\/form>/.exec(await page(running, "/review/huertos/ley-3-2026"))?.[0] ?? "";
  const fields = new URLSearchParams([...approveForm.matchAll(/name="fingerprint" value="([0-9a-f]{64})"/g)].map(([, f]) => ["fingerprint", f]));
  fields.append("passphrase", TEST_PASSPHRASE);
  const answer = await fetch(new URL("/review/huertos/ley-3-2026/approve", running.url), { method: "POST", headers: FROM_THE_READER(running.url), body: fields });
  assert.equal(answer.status, 200);
  assert.match(visibleText(await answer.text()), /Approved Ley 3-2026\. Commit the approval's file, named under Details\. The Library was built again: In force\. Approved, in the amendment register, and served\./);

  // The same tool, never stopped, now serves the new wording, and every page says In force.
  assert.ok(visibleText(await page(running, "/")).includes(LAW_3_WORDING), "the approved wording is served at once");
  assert.ok(itemTitled(itemsIn(await page(running, "/review"), "done-fold"), "Ley 3-2026"), "applied by the rebuild, it is in force");
  assert.equal(standingOnRecordPage(await page(running, "/review/huertos/ley-3-2026")), "In force Approved, in the amendment register, and served. Nothing here waits for you.");
  assert.match(running.output(), /Built the Library from .*\n[\s\S]*Built the Library from /, "the terminal shows the second build");
});

test("a rebuild after a signing that finds a fault serves exactly what a fresh start serves with the same files, never the earlier build", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  await addLaw3Record(library);
  const running = await tool(t, library);
  const before = await page(running, "/");
  // A second record of the same law, put in while the tool runs: the build that reads it applies neither.
  await cp(recordOf(library), recordOf(library, "ley-3-2026-bis"));
  const approveForm = /<form class="approve"[\s\S]*?<\/form>/.exec(await page(running, "/review/huertos/ley-3-2026"))?.[0] ?? "";
  const fields = new URLSearchParams([...approveForm.matchAll(/name="fingerprint" value="([0-9a-f]{64})"/g)].map(([, f]) => ["fingerprint", f]));
  fields.append("passphrase", TEST_PASSPHRASE);
  const answer = await fetch(new URL("/review/huertos/ley-3-2026/approve", running.url), { method: "POST", headers: FROM_THE_READER(running.url), body: fields });
  assert.equal(answer.status, 200);
  assert.match(visibleText(await answer.text()), /The Library was built again: Problem\. Approved and in the amendment register, but when the tool last built the Library it did not apply this law\./);

  const paths = ["/", "/?body=huertos", "/review", "/review/huertos/ley-3-2026", "/review/huertos/ley-3-2026-bis", "/terms?in=huertos"];
  // A record's page is compared once the tool has read its scan, in both.
  const read = (running: RunningTool, path: string) => (path.startsWith("/review/") ? reviewPageOnceScanRead(running.url, path) : page(running, path));
  const rebuilt = await Promise.all(paths.map((path) => read(running, path)));
  const fresh = await tool(t, library);
  const started = await Promise.all(paths.map((path) => read(fresh, path)));
  paths.forEach((path, i) => assert.equal(rebuilt[i], started[i], `${path} is the same after the rebuild as after a fresh start`));
  assert.match(visibleText(rebuilt[2]), /has more than one amendment record/, "the fault is shown");
  assert.notEqual(rebuilt[0], before, "the earlier build is not kept in its place");
});

test("a watch button pressed while a signing's rebuild runs is kept: the rebuilt Library never shows an older watch than the file", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  await addLaw3Record(library);
  const watch = await watchFile(library);
  watch.notices = Array.from({ length: 4 }, (_, i) => NOTICE(700 + i, { stage: "in the legislature" }));
  await writeFile(join(library, "watch", "huertos.json"), JSON.stringify(watch, null, 2));
  // Each load waits a moment after reading the watch, so buttons pressed then finish before the rebuild is served.
  const running = await tool(t, library, { LEX_WORKBENCH_PAUSE_AFTER_WATCH_READ_MS: "1500" });
  const items = itemsIn(await page(running, "/review"), "needs-you");
  const approveForm = /<form class="approve"[\s\S]*?<\/form>/.exec(await page(running, "/review/huertos/ley-3-2026"))?.[0] ?? "";
  const fields = new URLSearchParams([...approveForm.matchAll(/name="fingerprint" value="([0-9a-f]{64})"/g)].map(([, f]) => ["fingerprint", f]));
  fields.append("passphrase", TEST_PASSPHRASE);

  // Once the rebuild has built the Library and read the watch, and while it waits, three notices are dismissed.
  const approval = fetch(new URL("/review/huertos/ley-3-2026/approve", running.url), { method: "POST", headers: FROM_THE_READER(running.url), body: fields });
  while ((running.output().match(/Built the Library from/g) ?? []).length < 2) await new Promise((resolve) => setTimeout(resolve, 20));
  await new Promise((resolve) => setTimeout(resolve, 300));
  const dismissed = ["P. del S. 700", "P. del S. 701", "P. del S. 702"];
  for (const bill of dismissed) assert.equal((await press(running, itemTitled(items, bill) ?? "", "/watch/dismiss")).status, 303);
  assert.equal((await approval).status, 200);

  const reader = visibleText(await page(running, "/"));
  for (const bill of dismissed) assert.ok(!reader.includes(`(${bill.slice(-3)}).`), `${bill}, dismissed, is not shown again`);
  assert.ok(reader.includes("(703)."), "the notice left alone is still shown");
  assert.equal(await page(running, "/"), await page(await tool(t, library), "/"), "the Reader is what a fresh start serves");
});

test("two signings at once each rebuild in turn, and the build served last is the one that read every signing", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  await addLaw3Record(library);
  const running = await tool(t, library);
  const approveForm = /<form class="approve"[\s\S]*?<\/form>/.exec(await page(running, "/review/huertos/ley-3-2026"))?.[0] ?? "";
  const fields = new URLSearchParams([...approveForm.matchAll(/name="fingerprint" value="([0-9a-f]{64})"/g)].map(([, f]) => ["fingerprint", f]));
  fields.append("passphrase", TEST_PASSPHRASE);
  // A PDF that arrives unsigned, signed as received at the same time as the approval.
  await mkdir(join(library, "sources", "mercados"), { recursive: true });
  await writeFile(join(library, "sources", "mercados", "mercados.pdf"), textPdf([["Reglamento de Mercados", "Artículo 1. Alcance."]]));
  const signForm = [...(await page(running, "/review")).matchAll(/<form class="sign-received"[\s\S]*?<\/form>/g)].map(([form]) => form).find((form) => form.includes("sources/mercados/mercados.pdf")) ?? "";
  const signFields = new URLSearchParams([...signForm.matchAll(/name="(file|pdf)" value="([^"]*)"/g)].map(([, name, value]) => [name, value]));
  signFields.append("passphrase", TEST_PASSPHRASE);

  const [approved, signed] = await Promise.all([
    fetch(new URL("/review/huertos/ley-3-2026/approve", running.url), { method: "POST", headers: FROM_THE_READER(running.url), body: fields }),
    fetch(new URL("/sign-received", running.url), { method: "POST", headers: FROM_THE_READER(running.url), body: signFields, redirect: "manual" }),
  ]);
  assert.equal(approved.status, 200);
  assert.equal(signed.status, 303);
  assert.ok(visibleText(await page(running, "/")).includes(LAW_3_WORDING), "the approval is served");
  const inbox = await page(running, "/review");
  assert.ok(itemTitled(itemsIn(inbox, "done-fold"), "Ley 3-2026"), "and in force");
  assert.ok(!itemTitled(itemsIn(inbox, "needs-you"), "A new PDF to sign as received"), "and the PDF is signed");
  assert.equal(inbox, await page(await tool(t, library), "/review"), "what is served last is what a fresh start serves");
});

test("no page tells the lawyer to restart the tool, whatever stands waiting (issue #191, 2d)", async (t) => {
  const library = await copyWithUnregisteredPlazas();
  await enterLaw3Of2026(library);
  await addLaw3Record(library);
  const running = await tool(t, library);
  // Files changed under the running tool, as an agent or a terminal would change them.
  await signHuertosRegister(library, (laws) =>
    laws.push({ law: "Ley 5-2026", link: "https://leyes.villa-inventada.example/ley-5-2026", includedInBaseText: { es: true }, touches: [{ operation: "replace", identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" }] }),
  );
  await cp(recordOf(library), recordOf(library, "ley-3-2026-bis"));

  for (const path of ["/", "/review", "/review/huertos/ley-3-2026", "/review/huertos/ley-3-2026-bis", "/definition-review/plazas", "/definition-review/huertos", "/definition-review/riego"]) {
    assert.doesNotMatch(visibleText(await page(running, path)), /restart|start the tool|npm start|started again|next start|next started/i, path);
  }
});

/** The state and what it says, at the top of a record's review page. */
function standingOnRecordPage(html: string): string {
  return visibleText(/<section class="draft">[\s\S]*?<p class="summary-line">([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "");
}

test("a law in the signed register and not in the base text is In force only once a record of it is applied: with no record it is not prepared yet, and with a record that cannot be read it is a problem", async (t) => {
  const library = await copyOfFixture();
  await enterLaw(library, "Ley 8-2026", [{ operation: "replace", identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" }]);
  const running = await tool(t, library);

  const inbox = await page(running, "/review");
  assert.equal(itemTitled(itemsIn(inbox, "done-fold"), "Ley 8-2026"), undefined, "it is not in force");
  const item = itemTitled(itemsIn(inbox, "needs-you"), "Ley 8-2026");
  assert.ok(item, inbox);
  assert.match(visibleText(item), /^Needs you Ley 8-2026 .* Not prepared yet\./);
  assert.match(item, /class="copy-request" data-copy="Prepare the amendment record for Ley 8-2026, which amends/);
  // A law the base text already holds is in force as it was.
  assert.ok(itemTitled(itemsIn(inbox, "done-fold"), "Ley 12-2024"));
  await running.stop();

  await mkdir(amendmentsFolder(library), { recursive: true });
  await writeFile(recordOf(library, "ley-8-2026"), "{ not a record");
  const again = await tool(t, library);
  const later = await page(again, "/review");
  assert.equal(itemTitled(itemsIn(later, "done-fold"), "Ley 8-2026"), undefined, "it is still not in force");
  assert.equal(itemTitled(itemsIn(later, "needs-you"), "Ley 8-2026"), undefined);
  assert.ok(itemTitled(itemsIn(later, "problems"), "Ley 8-2026"), later);
  assert.ok(itemTitled(itemsIn(later, "problems"), "An amendment record that cannot be read"));
});

test("a body of law whose folder is added while the tool runs is listed at once, and counted", async (t) => {
  const library = await copyOfFixture();
  const running = await tool(t, library);
  const before = waitingOn(await page(running, "/review"));
  assert.equal(itemTitled(itemsIn(await page(running, "/review"), "needs-you"), "Reglamento de Plazas de Villa Inventada"), undefined);

  const prepared = await copyWithUnregisteredPlazas();
  await cp(join(prepared, "bodies", "plazas"), join(library, "bodies", "plazas"), { recursive: true });

  const inbox = await page(running, "/review");
  const item = itemTitled(itemsIn(inbox, "needs-you"), "Reglamento de Plazas de Villa Inventada");
  assert.ok(item, inbox);
  assert.match(visibleText(item), /waiting to be turned on/);
  assert.equal(waitingOn(inbox), before + 1);
  assert.equal(waitingOn(await page(running, "/")), before + 1);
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

/** Signs huertos's register again with these changes to its laws, directly, as the lawyer's signature over whatever it holds. */
async function signHuertosRegister(library: string, change: (laws: Record<string, unknown>[]) => void): Promise<void> {
  const verdict = await checkRegister(await readVerificationKey(library), library, "huertos");
  assert.equal(verdict.kind, "verified");
  if (verdict.kind !== "verified") return;
  const laws = structuredClone(verdict.register.laws) as unknown as Record<string, unknown>[];
  change(laws);
  const signed = await signRegister(library, { ...verdict.register, number: verdict.register.number + 1, laws: laws as never }, TEST_PASSPHRASE);
  assert.equal(signed.kind, "signed");
}

/** Approves a record on its review page, as the lawyer does in the browser. */
async function approveInBrowser(running: RunningTool, path: string): Promise<void> {
  const form = /<form class="approve"[\s\S]*?<\/form>/.exec(await page(running, path))?.[0] ?? "";
  const fields = new URLSearchParams([...form.matchAll(/name="fingerprint" value="([0-9a-f]{64})"/g)].map(([, f]) => ["fingerprint", f]));
  fields.append("passphrase", TEST_PASSPHRASE);
  assert.equal((await fetch(new URL(`${path}/approve`, running.url), { method: "POST", headers: FROM_THE_READER(running.url), body: fields })).status, 200);
}

test("when a later law makes the build refuse the whole body of law, an earlier law it had applied is a problem, never In force", async (t) => {
  const library = await copyOfFixture();
  const law3 = await approveLaw3(library);
  // Ley 4-2026 adds a provision at huertos 6, a number Artículo 6 still holds: the build serves no text of huertos.
  const record = JSON.parse(await readFile(law3, "utf8"));
  record.law = "Ley 4-2026";
  record.operations = [{ operation: "add", identity: "huertos 6 from ley-4-2026", after: "huertos 5 from compilacion-2025", language: "es", transcribedBy: "typed", title: "Nuevo.", wording: [{ depth: 0, words: "Un artículo nuevo." }] }];
  await writeFile(recordOf(library, "ley-4-2026"), JSON.stringify(record, null, 2));
  await signHuertosRegister(library, (laws) =>
    laws.push({ law: "Ley 4-2026", link: "https://leyes.villa-inventada.example/ley-4-2026", includedInBaseText: { es: false }, touches: [{ operation: "add", identity: "huertos 6 from ley-4-2026", addressAtTheTime: "huertos 6", after: "huertos 5 from compilacion-2025" }] }),
  );
  await approve(library, recordOf(library, "ley-4-2026"));
  const running = await tool(t, library);
  assert.match(running.output(), /No text of huertos is served: .*Ley 4-2026/);

  const inbox = await page(running, "/review");
  for (const law of ["Ley 3-2026", "Ley 4-2026", "Ley 12-2024"]) {
    assert.equal(itemTitled(itemsIn(inbox, "done-fold"), law), undefined, `${law} is not in force`);
    assert.ok(itemTitled(itemsIn(inbox, "problems"), law), `${law} is a problem`);
  }
  assert.match(standingOnRecordPage(await page(running, "/review/huertos/ley-3-2026")), /^Problem .*none of this body of law's text is served/);
});

test("a record whose wording is changed and approved again while the tool runs is In force once the rebuild after the approval applies that wording", async (t) => {
  const library = await copyOfFixture();
  const law3 = await approveLaw3(library);
  const running = await tool(t, library);
  assert.ok(itemTitled(itemsIn(await page(running, "/review"), "done-fold"), "Ley 3-2026"), "applied at start, it is in force");

  const record = JSON.parse(await readFile(law3, "utf8"));
  record.operations[0].wording[0].words = `${LAW_3_WORDING} Salvo fuerza mayor.`;
  await writeFile(law3, JSON.stringify(record, null, 2));
  // Changed on disk and not yet approved: it waits for the lawyer, and what is served is not In force.
  assert.match(standingOnRecordPage(await page(running, "/review/huertos/ley-3-2026")), /^Needs you /);
  await approveInBrowser(running, "/review/huertos/ley-3-2026");

  assert.ok(itemTitled(itemsIn(await page(running, "/review"), "done-fold"), "Ley 3-2026"), "the rebuild applied the new wording");
  assert.ok(visibleText(await page(running, "/")).includes("Salvo fuerza mayor."));
});

test("a law entered as in the base text by a register signed while the tool runs is not In force until the tool serves that register", async (t) => {
  const library = await copyOfFixture();
  const running = await tool(t, library);
  await signHuertosRegister(library, (laws) =>
    laws.push({ law: "Ley 5-2026", link: "https://leyes.villa-inventada.example/ley-5-2026", includedInBaseText: { es: true }, touches: [{ operation: "replace", identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" }] }),
  );

  const inbox = await page(running, "/review");
  for (const law of ["Ley 5-2026", "Ley 12-2024"]) {
    assert.equal(itemTitled(itemsIn(inbox, "done-fold"), law), undefined, `${law} is not shown in force`);
    assert.match(visibleText(itemTitled(itemsIn(inbox, "needs-you"), law) ?? ""), /the files of this body of law have changed since the Library was last built\. Build the Library again, on the Review page, to serve what is on disk now\./);
  }
  const body = itemTitled(itemsIn(inbox, "needs-you"), "Ley de Huertos Comunitarios de Villa Inventada") ?? "";
  assert.match(visibleText(body), /have changed since the Library was last built\. Build the Library again/);

  // Signed at the terminal, not in the browser: the button builds the Library again, with no restart.
  assert.equal((await press(running, body, "/rebuild")).status, 303);
  const after = await page(running, "/review");
  assert.ok(itemTitled(itemsIn(after, "done-fold"), "Ley 5-2026"), "served after the rebuild, it is in force");
});

/** The state chip at the head of a definition's review page. */
function chipOnDefinitionPage(html: string): string {
  return visibleText(/<div class="page-head"><h1>[\s\S]*?<\/h1> (<span class="chip[^"]*">[^<]*<\/span>)<\/div>/.exec(html)?.[1] ?? "");
}

test("a definition's review page says In force only while the tool serves the files on disk: not after its base text is replaced, nor after its register is signed again", async (t) => {
  const library = await copyOfFixture();
  const running = await tool(t, library);
  assert.equal(chipOnDefinitionPage(await page(running, "/definition-review/huertos")), "In force");
  assert.equal(chipOnDefinitionPage(await page(running, "/definition-review/riego")), "In force");

  // Huertos's base text replaced and signed again; riego's register signed again with another law.
  const baseText = join(library, "bodies", "huertos", "texto.txt");
  await writeFile(baseText, `${await readFile(baseText, "utf8")}\n`);
  await signWithTestPassphrase(library, baseText);
  const register = join(library, "registers", "riego.json");
  const verdict = await checkRegister(await readVerificationKey(library), library, "riego");
  assert.equal(verdict.kind, "verified");
  if (verdict.kind !== "verified") return;
  assert.equal((await signRegister(library, { ...verdict.register, number: verdict.register.number + 1 }, TEST_PASSPHRASE)).kind, "signed");
  assert.ok(await readFile(register, "utf8"));

  for (const shortName of ["huertos", "riego"]) {
    const html = await page(running, `/definition-review/${shortName}`);
    assert.equal(chipOnDefinitionPage(html), "Needs you", shortName);
    assert.match(visibleText(html), /have changed since the Library was last built\. Build the Library again, on the Review page/);
  }
});

test("a record is In force only when the build applied every operation it holds now, and one holding only changes of a kind the tool cannot apply is a problem", async (t) => {
  const library = await copyOfFixture();
  await enterLaw3Of2026(library);
  const law3 = await addLaw3Record(library);
  const record = JSON.parse(await readFile(law3, "utf8"));
  record.operations.push({ operation: "add", identity: "huertos 5-A from ley-3-2026", after: "huertos 5 from compilacion-2025", language: "es", transcribedBy: "typed", title: "Nuevo.", wording: [{ depth: 0, words: "Un artículo nuevo." }] });
  await writeFile(law3, JSON.stringify(record, null, 2));
  await approve(library, law3);
  const running = await tool(t, library);
  assert.ok(itemTitled(itemsIn(await page(running, "/review"), "done-fold"), "Ley 3-2026"), "both operations applied at start");

  // The record loses its second operation, and what is left is approved again.
  record.operations = record.operations.slice(0, 1);
  await writeFile(law3, JSON.stringify(record, null, 2));
  assert.equal(itemTitled(itemsIn(await page(running, "/review"), "done-fold"), "Ley 3-2026"), undefined, "changed on disk, it is not in force");
  await approveInBrowser(running, "/review/huertos/ley-3-2026");
  assert.ok(itemTitled(itemsIn(await page(running, "/review"), "done-fold"), "Ley 3-2026"), "the rebuild after the approval applied what it holds now");
  await running.stop();

  // A record of the law holding only an operation of a kind the tool does not know: nothing is approved or applied.
  record.operations = [{ operation: "repeal", identity: "huertos 6 from compilacion-2025", language: "es", transcribedBy: "typed" }];
  await writeFile(law3, JSON.stringify(record, null, 2));
  await rm(approvalOf(law3));
  const again = await tool(t, library);
  const inbox = await page(again, "/review");
  assert.equal(itemTitled(itemsIn(inbox, "done-fold"), "Ley 3-2026"), undefined);
  assert.match(visibleText(itemTitled(itemsIn(inbox, "problems"), "Ley 3-2026") ?? ""), /changes of a kind the tool cannot apply/);
  assert.match(standingOnRecordPage(await page(again, "/review/huertos/ley-3-2026")), /^Problem /);
});

test("a register signed again with the same number and day but other contents is told apart from the one the tool serves", async (t) => {
  const library = await copyOfFixture();
  const running = await tool(t, library);
  const verdict = await checkRegister(await readVerificationKey(library), library, "huertos");
  assert.equal(verdict.kind, "verified");
  if (verdict.kind !== "verified") return;
  const laws = [...verdict.register.laws, { law: "Ley 6-2026", link: "https://leyes.villa-inventada.example/ley-6-2026", includedInBaseText: { es: true }, touches: [{ operation: "replace" as const, identity: "huertos 6 from compilacion-2025", addressAtTheTime: "huertos 6" }] }];
  // Signed as on another branch the same day: the same number and day, other laws.
  assert.equal((await signRegister(library, { ...verdict.register, laws }, TEST_PASSPHRASE)).kind, "signed");
  const now = await checkRegister(await readVerificationKey(library), library, "huertos");
  assert.ok(now.kind === "verified" && now.register.number === verdict.register.number && now.register.signedOn === verdict.register.signedOn);

  const inbox = await page(running, "/review");
  assert.equal(itemTitled(itemsIn(inbox, "done-fold"), "Ley 6-2026"), undefined, "the law the tool does not serve is not in force");
  assert.ok(itemTitled(itemsIn(inbox, "needs-you"), "Ley 6-2026"));
  assert.match(visibleText(itemTitled(itemsIn(inbox, "needs-you"), "Ley de Huertos Comunitarios de Villa Inventada") ?? ""), /Build the Library again/);
});

test("a definition, an agent's reading or an approval read through a link is current only while what it links to is unchanged", async (t) => {
  for (const linked of ["bodies/huertos/definition.json", "bodies/huertos/reading.json", "amendments/huertos/ley-3-2026.json.approval.json"]) {
    const library = await copyOfFixture();
    await approveLaw3(library);
    // The file is moved out of the library folder, and a link left in its place.
    const target = join(library, "..", "linked-target");
    await rename(join(library, linked), target);
    await symlink(target, join(library, linked));
    const running = await tool(t, library);
    assert.equal(chipOnDefinitionPage(await page(running, "/definition-review/huertos")), "In force", `${linked}: read through its link, huertos is served`);

    await appendFile(target, "\n");
    assert.equal(chipOnDefinitionPage(await page(running, "/definition-review/huertos")), "Needs you", `${linked}: what it links to changed`);
    assert.ok(itemTitled(itemsIn(await page(running, "/review"), "needs-you"), "Ley de Huertos Comunitarios de Villa Inventada"), linked);
    await running.stop();
  }
});

test("a followed bill entered as law without the law it became is a problem, and one with a page but no stage waits for a check: neither is taken as sent to the Governor", async (t) => {
  const library = await copyOfFixture();
  const touches = [{ identity: "huertos 5 from compilacion-2025", addressAtTheTime: "huertos 5" }];
  await writeFile(
    join(library, "watch", "huertos.json"),
    JSON.stringify({ pendingBills: [
      { bill: "P. de la C. 801", page: "https://sutra.oslpr.org/medidas/9801", stage: "law", touches },
      { bill: "P. de la C. 802", page: "https://sutra.oslpr.org/medidas/9802", touches },
    ] }),
  );
  const running = await tool(t, library);
  const inbox = await page(running, "/review");

  const law = itemTitled(itemsIn(inbox, "problems"), "P. de la C. 801");
  assert.ok(law, "a law without its name is listed, and counted");
  assert.match(visibleText(law), /became law, but not which law/);
  assert.match(law, /<a class="button" href="https:\/\/sutra\.oslpr\.org\/medidas\/9801">Open its page on the legislature&#39;s site<\/a>/);

  const unread = itemTitled(itemsIn(inbox, "needs-you"), "P. de la C. 802");
  assert.ok(unread);
  assert.match(visibleText(unread), /has not read where this bill stands yet/);
  assert.match(unread, /<form class="watch-edit" method="post" action="\/watch\/check">/);
  assert.equal(itemTitled(itemsIn(inbox, "coming"), "P. de la C. 802"), undefined, "a page alone is not taken as sent to the Governor");
  assert.equal(waitingOn(inbox), itemsIn(inbox, "problems").length + itemsIn(inbox, "needs-you").length);
});
