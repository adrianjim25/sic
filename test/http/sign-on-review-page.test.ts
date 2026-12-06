// Test place two: signing the amendment register on a definition's review
// page (issue #90). The lawyer types the passphrase there once the page check
// has finished and every flagged page is marked as compared; the page sends
// back the fingerprint of the base PDF it showed, and the register is signed,
// with the definition's fingerprint as a record of that day (ADR 0009), only
// if the PDF still has it and the trial build of those bytes passed.
// Expected values are written by hand from the fixtures' text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { chmod, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

import { readVerificationKey } from "../../src/library/keys.ts";
import { checkSignedBaseText } from "../../src/library/signed-base-text.ts";
import { drawnPdf, type DrawnLine } from "../fixtures/drawn-pdf.ts";
import { signRegisterWithTestPassphrase, signWithTestPassphrase, TEST_PASSPHRASE, signWithoutDefinition } from "../fixtures/passphrase.ts";
import { textPdf } from "../fixtures/text-pdf.ts";
import { changeDefinition, copyWithUnregisteredPlazas, PLAZAS_PAGES } from "../fixtures/trial.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { visibleText } from "./cards.ts";
import { startTool, type RunningTool } from "./tool.ts";

const REVIEW = "/definition-review/plazas";
/** How long a test waits for the page check of a few pages to finish. */
const CHECK_LIMIT_MS = 90_000;
const FROM_THE_READER = (url: string) => ({ origin: new URL(url).origin, "sec-fetch-site": "same-origin", "content-type": "application/x-www-form-urlencoded" });

async function sha256(path: string): Promise<string> {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

function pageCheckOf(html: string): string {
  return /<section\b[^>]*class="page-check"[^>]*>[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";
}

/** Opens the review page and follows the page check, as the page's script does, until it has finished. Gives the page as first opened and the finished section. */
async function openUntilChecked(tool: RunningTool): Promise<{ page: string; section: string }> {
  const page = await (await fetch(new URL(REVIEW, tool.url))).text();
  let section = pageCheckOf(page);
  const until = Date.now() + CHECK_LIMIT_MS;
  while (/\bdata-running\b/.test(section)) {
    if (Date.now() > until) throw new Error(`the page check did not finish within ${CHECK_LIMIT_MS} ms:\n${section}`);
    const progress = /\bdata-progress="([^"]*)"/.exec(section)?.[1];
    assert.ok(progress, "a running page check says where its progress is read");
    await new Promise((resolve) => setTimeout(resolve, 250));
    section = await (await fetch(new URL(progress.replace(/&amp;/g, "&"), tool.url))).text();
  }
  return { page, section };
}

/** The review page's signing form: where it is sent and its hidden fields, as the page shows them. */
function signingForm(page: string): { action: string; fields: [string, string][] } {
  const form = /<form\b[^>]*class="sign"[^>]*>[\s\S]*?<\/form>/.exec(page)?.[0];
  assert.ok(form, "the review page has a form to sign the register");
  const action = /\baction="([^"]*)"/.exec(form)?.[1];
  assert.ok(action);
  const fields = [...form.matchAll(/<input\b[^>]*type="hidden"[^>]*name="([^"]*)"[^>]*value="([^"]*)"/g)].map(([, name, value]): [string, string] => [name, value]);
  return { action, fields };
}

/** Sends the signing form with the passphrase typed into it, and gives the answer. */
async function sign(tool: RunningTool, form: { action: string; fields: [string, string][] }, passphrase: string | undefined, headers: Record<string, string> = FROM_THE_READER(tool.url)) {
  const body = new URLSearchParams(form.fields);
  if (passphrase !== undefined) body.append("passphrase", passphrase);
  return fetch(new URL(form.action, tool.url), { method: "POST", headers, body: body.toString(), redirect: "manual" });
}

async function registerOf(library: string): Promise<Record<string, unknown> | undefined> {
  try {
    return JSON.parse(await readFile(join(library, "registers", "plazas.json"), "utf8"));
  } catch {
    return undefined;
  }
}

test("signing on the review page with the fingerprints it showed signs the register with the definition's fingerprint, and the body of law is served at once, with no restart", async (t) => {
  const library = await copyWithUnregisteredPlazas();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page, section } = await openUntilChecked(tool);
  assert.match(visibleText(section), /Page check: finished\. 3 pages read; none flagged\./);

  const answer = await sign(tool, signingForm(page), TEST_PASSPHRASE);

  assert.equal(answer.status, 200);
  assert.match(visibleText(await answer.text()), /Signed amendment register no\. 1 of Reglamento de Plazas de Villa Inventada\. The Library was built again: In force\. Served\. Details registers\/plazas\.json/);
  const register = await registerOf(library);
  assert.deepEqual(register?.definition, { file: "definition.json", sha256: await sha256(join(library, "bodies", "plazas", "definition.json")) });
  assert.deepEqual(register?.baseTexts, { es: { file: "texto.pdf", sha256: await sha256(join(library, "bodies", "plazas", "texto.pdf")) } });
  // The same tool, never stopped, serves it.
  assert.match(await (await fetch(new URL("/?body=plazas", tool.url))).text(), /Las plazas abren a las seis/);
});

// Plazas under a running header, and a line of Artículo 2 that starts with the same words.
const HEADER = "Reglamento de Plazas";
const TAKEN = "Reglamento de Plazas: en verano abren a las cinco.";
const PAGES_WITH_HEADER: string[][] = [
  [HEADER, "Artículo 1. Alcance.", "Este Reglamento rige las plazas de Villa Inventada."],
  [HEADER, "Artículo 2. Horario.", "Las plazas abren a las seis, salvo lo que dispone el Artículo 3.", TAKEN],
  [HEADER, "Artículo 3. Fiestas.", "En días de fiesta las plazas cierran a la medianoche."],
];
const headerRule = (line: string) => (definition: Record<string, unknown>) => {
  definition.exclusions = [{ name: "Running header", line }];
};

test("a definition edited after the page was shown is not refused at signing: the lawyer signs the PDF only (ADR 0009), and the register records the definition as it is then", async (t) => {
  // As shown, the rule takes the header alone, and Artículo 2's last line stays in the provision.
  const library = await copyWithUnregisteredPlazas(PAGES_WITH_HEADER, { definition: headerRule("^Reglamento de Plazas$") });
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page } = await openUntilChecked(tool);
  assert.match(visibleText(page), /Trial build Passed/);

  // The rule now also takes "Reglamento de Plazas: en verano abren a las cinco.", and the trial build still passes.
  await changeDefinition(join(library, "bodies", "plazas", "definition.json"), headerRule("^Reglamento de Plazas"));
  const changed = await (await fetch(new URL(REVIEW, tool.url))).text();
  assert.match(visibleText(changed), /Trial build Passed/);
  assert.ok(visibleText(changed).includes(`Page 2, line 4: ${TAKEN}`), "the changed rule takes Artículo 2's last line");

  const answer = await sign(tool, signingForm(page), TEST_PASSPHRASE);

  assert.equal(answer.status, 200);
  assert.deepEqual((await registerOf(library))?.definition, { file: "definition.json", sha256: await sha256(join(library, "bodies", "plazas", "definition.json")) });
});

test("a base PDF changed and signed after the page was shown is refused at signing, and nothing is signed", async (t) => {
  const library = await copyWithUnregisteredPlazas();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page } = await openUntilChecked(tool);

  const baseText = join(library, "bodies", "plazas", "texto.pdf");
  await writeFile(
    baseText,
    textPdf([
      ["Artículo 1. Alcance.", "Este Reglamento rige las plazas de Villa Inventada."],
      ["Artículo 2. Horario.", "Las plazas abren a las siete, salvo lo que dispone el Artículo 3."],
      ["Artículo 3. Fiestas.", "En días de fiesta las plazas cierran a la medianoche."],
    ]),
  );
  await signWithTestPassphrase(library, baseText);
  // The page check of the new PDF is started and finished, so only the fingerprint stands in the way.
  await openUntilChecked(tool);

  const answer = await sign(tool, signingForm(page), TEST_PASSPHRASE);

  assert.equal(answer.status, 409);
  assert.match(visibleText(await answer.text()), /has changed since the review page showed it\./);
  assert.equal(await registerOf(library), undefined);
});

const SCANNED: DrawnLine = { image: "Las zarzamoras crecen junto a la fuente mayor de la plaza." };

/** Plazas' three pages, a scanned paragraph at the foot of page 2: the page check flags page 2. */
function plazasWithScan(): DrawnLine[][] {
  return [
    ["Artículo 1. Alcance.", "Este Reglamento rige las plazas de Villa Inventada."],
    ["Artículo 2. Horario.", "Las plazas abren a las seis de la mañana.", "", SCANNED],
    ["Artículo 3. Fiestas.", "En días de fiesta las plazas cierran a la medianoche."],
  ];
}

test("signing is refused while the page check is running, and nothing is signed", async (t) => {
  // Enough pages that OCR is still reading when the form is sent.
  const pages = Array.from({ length: 40 }, (_, i) => [`Artículo ${i + 1}. Asunto ${i + 1}.`, `Las plazas abren a las seis el día ${i + 1} del mes.`]);
  const library = await copyWithUnregisteredPlazas(pages);
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const page = await (await fetch(new URL(REVIEW, tool.url))).text();
  assert.match(pageCheckOf(page), /data-running/);

  const answer = await sign(tool, signingForm(page), TEST_PASSPHRASE);

  assert.equal(answer.status, 409);
  assert.match(visibleText(await answer.text()), /The page check is still running\. Sign once it has finished and every flagged page is compared\. Nothing was signed\./);
  assert.equal(await registerOf(library), undefined);
});

test("signing is refused while a flagged page is unmarked, and accepted once it is marked as compared", async (t) => {
  const library = await copyWithUnregisteredPlazas(await drawnPdf(plazasWithScan()));
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page, section } = await openUntilChecked(tool);
  assert.match(visibleText(section), /1 flagged page is still to be compared\./);

  const refused = await sign(tool, signingForm(page), TEST_PASSPHRASE);

  assert.equal(refused.status, 409);
  assert.match(visibleText(await refused.text()), /Flagged page 2 is still to be compared\. Compare each with its reading and mark it before signing\. Nothing was signed\./);
  assert.equal(await registerOf(library), undefined);

  const pdf = /name="pdf" value="([0-9a-f]{64})"/.exec(section)?.[1] ?? "";
  const marked = await fetch(new URL(`${REVIEW}/page-check/compared`, tool.url), { method: "POST", headers: FROM_THE_READER(tool.url), body: `pdf=${pdf}&page=2`, redirect: "manual" });
  assert.equal(marked.status, 303);
  assert.equal((await sign(tool, signingForm(page), TEST_PASSPHRASE)).status, 200);
  assert.equal((await registerOf(library))?.number, 1);
});

test("signing is refused when the trial build fails, and nothing is signed", async (t) => {
  // Two provisions numbered 2: the split refuses the base text.
  const library = await copyWithUnregisteredPlazas([
    ["Artículo 1. Alcance.", "Este Reglamento rige las plazas de Villa Inventada."],
    ["Artículo 2. Horario.", "Las plazas abren a las seis."],
    ["Artículo 2. Fiestas.", "En días de fiesta las plazas cierran a la medianoche."],
  ]);
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page } = await openUntilChecked(tool);
  assert.match(visibleText(page), /Trial build Failed/);
  assert.doesNotMatch(page, /class="sign"/, "the page offers no signing while the trial build fails");
  // The form as it would be, with the fingerprints of the files as they stand.
  const [definition, pdf] = [await sha256(join(library, "bodies", "plazas", "definition.json")), await sha256(join(library, "bodies", "plazas", "texto.pdf"))];
  const form = { action: `${REVIEW}/sign`, fields: [["definition", definition], ["pdf", pdf], ["register", "0".repeat(64)]] as [string, string][] };

  const answer = await sign(tool, form, TEST_PASSPHRASE);

  assert.equal(answer.status, 409);
  assert.match(visibleText(await answer.text()), /The trial build failed, so the register cannot be signed\. Correct the definition, then open the review page again\. Nothing was signed\./);
  assert.equal(await registerOf(library), undefined);
});

test("a signing that does not come from the Reader's own pages is refused, even with the right passphrase", async (t) => {
  const library = await copyWithUnregisteredPlazas();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page } = await openUntilChecked(tool);
  const form = { "content-type": "application/x-www-form-urlencoded" };

  for (const [from, headers] of [
    ["no page at all", form],
    ["a form on another website", { ...form, origin: "https://elsewhere.example", "sec-fetch-site": "cross-site" }],
    ["another origin on this machine", { ...form, origin: "http://127.0.0.1:1", "sec-fetch-site": "same-site" }],
    ["a page that says it is the Reader but is not on the same site", { ...form, origin: new URL(tool.url).origin, "sec-fetch-site": "cross-site" }],
  ] as const) {
    const answer = await sign(tool, signingForm(page), TEST_PASSPHRASE, headers);
    assert.equal(answer.status, 403, from);
    assert.match(await answer.text(), /Writing is refused unless it comes from the Reader's own pages\. Nothing was signed\./, from);
  }
  assert.equal(await registerOf(library), undefined);
});

test("the passphrase appears in no file, log or answer", async (t) => {
  const library = await copyWithUnregisteredPlazas();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page } = await openUntilChecked(tool);

  const wrong = "una frase equivocada de prueba";
  const answers = [];
  const refused = await sign(tool, signingForm(page), wrong);
  assert.equal(refused.status, 403);
  answers.push(await refused.text());
  assert.match(visibleText(answers[0]), /That is not the passphrase the keys were set up with\. Nothing was signed\./);
  const signed = await sign(tool, signingForm(page), TEST_PASSPHRASE);
  assert.equal(signed.status, 200);
  answers.push(await signed.text());

  for (const typed of [wrong, TEST_PASSPHRASE, encodeURIComponent(TEST_PASSPHRASE), new URLSearchParams({ p: TEST_PASSPHRASE }).toString().slice(2)]) {
    assert.ok(!tool.output().includes(typed), `the tool printed ${typed}`);
    for (const answer of answers) assert.ok(!answer.includes(typed), `an answer holds ${typed}`);
    for (const entry of await readdir(library, { withFileTypes: true, recursive: true })) {
      if (!entry.isFile()) continue;
      const file = join(entry.parentPath, entry.name);
      assert.ok(!(await readFile(file)).includes(typed), `${file} holds ${typed}`);
    }
  }
});

test("a register signed before registers named a definition can be signed again on the review page, and opening the page changes nothing", async (t) => {
  const library = await copyOfFixture();
  await signWithoutDefinition(library, "huertos");
  const before = await readFile(join(library, "registers", "huertos.json"), "utf8");
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const page = await (await fetch(new URL("/definition-review/huertos", tool.url))).text();

  assert.match(visibleText(page), /Its base text is the one its signed amendment register names\. Its register can be signed again here\./);
  assert.match(page, /<form\b[^>]*class="sign"/, "the page offers to sign it");
  assert.equal(await readFile(join(library, "registers", "huertos.json"), "utf8"), before);
});

test("a register signed elsewhere after the page was shown is not signed over: the page showed another register", async (t) => {
  const library = await copyWithUnregisteredPlazas();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page } = await openUntilChecked(tool);
  // Signed at the terminal meanwhile: the page showed register no. 1, and no. 2 would be signed now.
  await signRegisterWithTestPassphrase(library, "plazas");
  const before = await readFile(join(library, "registers", "plazas.json"), "utf8");

  const answer = await sign(tool, signingForm(page), TEST_PASSPHRASE);

  assert.equal(answer.status, 409);
  assert.match(visibleText(await answer.text()), /The amendment register has changed since the review page showed it\. Open the review page again and read it before signing\. Nothing was signed\./);
  assert.equal(await readFile(join(library, "registers", "plazas.json"), "utf8"), before);
});

// Signing once, at the end (issue #192): an agent prepares a body of law from a PDF the lawyer has not signed, and one
// passphrase entry on its review page signs the PDF's fingerprint and then the first amendment register.

/** What an agent connected to the running tool is given for a provision. */
async function agentReads(tool: RunningTool, address: string): Promise<string> {
  const agent = new Client({ name: "test-agent", version: "1.0.0" });
  await agent.connect(new StreamableHTTPClientTransport(new URL("/mcp", tool.url)));
  try {
    return JSON.stringify((await agent.callTool({ name: "get_provision", arguments: { address } })).content);
  } finally {
    await agent.close();
  }
}

/** The review page's signing section. */
function signingSection(page: string): string {
  return /<section class="signing"[\s\S]*?<\/section>/.exec(page)?.[0] ?? "";
}

const ARTICLE_2 = /Las plazas abren a las seis/;

test("one passphrase entry on the review page signs a base PDF not signed yet and then the first register: nothing of it is served before, and all of it at once after, to the Reader and to agents", async (t) => {
  const library = await copyWithUnregisteredPlazas(PLAZAS_PAGES, { unsigned: true });
  const pdf = join(library, "bodies", "plazas", "texto.pdf");
  const fingerprint = await sha256(pdf);
  const tool = await startTool(library);
  t.after(() => tool.stop());
  assert.doesNotMatch(await (await fetch(new URL("/?body=plazas", tool.url))).text(), ARTICLE_2);
  assert.doesNotMatch(await agentReads(tool, "plazas 2"), ARTICLE_2);

  const { page, section } = await openUntilChecked(tool);

  // The page works on the unsigned PDF as on a signed one: its headings, and the page check.
  assert.match(visibleText(page), /Trial build Passed/);
  assert.match(visibleText(page), /Artículo 2\. Horario\./);
  assert.match(visibleText(section), /Page check: finished\. 3 pages read; none flagged\./);
  // Beside the passphrase box, the fingerprint the lawyer compares with the one the agent reported.
  const signing = signingSection(page);
  assert.match(visibleText(signing), /^Sign the base PDF and the amendment register /);
  assert.ok(signing.includes(fingerprint), signing);
  // Its pages are shown only from bytes with the fingerprint the page showed.
  const image = await fetch(new URL(`${REVIEW}/page/2.png?pdf=${fingerprint}`, tool.url));
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.equal((await fetch(new URL(`${REVIEW}/page/2.png?pdf=${"0".repeat(64)}`, tool.url))).status, 404);

  const answer = await sign(tool, signingForm(page), TEST_PASSPHRASE);

  assert.equal(answer.status, 200);
  assert.match(visibleText(await answer.text()), /Signed the base PDF and amendment register no\. 1 of Reglamento de Plazas de Villa Inventada\. .*The Library was built again: In force\. Served\./);
  const verdict = await checkSignedBaseText(await readVerificationKey(library), pdf, await readFile(pdf));
  assert.equal(verdict.kind, "verified", verdict.kind === "problem" ? verdict.problem : "");
  assert.deepEqual((await registerOf(library))?.baseTexts, { es: { file: "texto.pdf", sha256: fingerprint } });
  // The same tool, never stopped, serves it to the Reader and to agents.
  assert.match(await (await fetch(new URL("/?body=plazas", tool.url))).text(), ARTICLE_2);
  assert.match(await agentReads(tool, "plazas 2"), ARTICLE_2);
});

test("a wrong passphrase on the review page signs neither the base PDF not signed yet nor the register", async (t) => {
  const library = await copyWithUnregisteredPlazas(PLAZAS_PAGES, { unsigned: true });
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page } = await openUntilChecked(tool);

  const answer = await sign(tool, signingForm(page), "una frase equivocada de prueba");

  assert.equal(answer.status, 403);
  assert.match(visibleText(await answer.text()), /That is not the passphrase the keys were set up with\. Nothing was signed\./);
  await assert.rejects(readFile(join(library, "bodies", "plazas", "texto.pdf.signature.json")), { code: "ENOENT" });
  assert.equal(await registerOf(library), undefined);
});

test("a base PDF not signed yet that changed since the review page showed it is not signed, nor is the register", async (t) => {
  const library = await copyWithUnregisteredPlazas(PLAZAS_PAGES, { unsigned: true });
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page } = await openUntilChecked(tool);
  const pdf = join(library, "bodies", "plazas", "texto.pdf");
  await writeFile(pdf, textPdf([PLAZAS_PAGES[0], ["Artículo 2. Horario.", "Las plazas abren a las siete, salvo lo que dispone el Artículo 3."], PLAZAS_PAGES[2]]));
  // The page check of the new PDF is finished, so only the fingerprint stands in the way.
  await openUntilChecked(tool);

  const answer = await sign(tool, signingForm(page), TEST_PASSPHRASE);

  assert.equal(answer.status, 409);
  assert.match(visibleText(await answer.text()), /The base PDF has changed since the review page showed it\. .*Nothing was signed\./);
  await assert.rejects(readFile(`${pdf}.signature.json`), { code: "ENOENT" });
  assert.equal(await registerOf(library), undefined);
});

test("when the register cannot be written after the base PDF was signed, the PDF's signature stays, the answer says so, and the page then offers the register alone", { skip: process.getuid?.() === 0 && "a read-only folder does not stop root from writing" }, async (t) => {
  const library = await copyWithUnregisteredPlazas(PLAZAS_PAGES, { unsigned: true });
  const pdf = join(library, "bodies", "plazas", "texto.pdf");
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page } = await openUntilChecked(tool);
  // The registers folder takes no new file, so the register cannot be written.
  const registers = join(library, "registers");
  await chmod(registers, 0o555);
  t.after(() => chmod(registers, 0o755));

  const answer = await sign(tool, signingForm(page), TEST_PASSPHRASE);

  assert.equal(answer.status, 500);
  const said = visibleText(await answer.text());
  assert.match(said, /The base PDF is signed, but the amendment register could not be signed, so nothing of it is served yet\. /);
  assert.match(said, /The PDF's signature stays: open the review page again to sign the register alone\./);
  const verdict = await checkSignedBaseText(await readVerificationKey(library), pdf, await readFile(pdf));
  assert.equal(verdict.kind, "verified");
  assert.equal(await registerOf(library), undefined);
  assert.ok(!tool.output().includes(TEST_PASSPHRASE), "the passphrase is never printed");

  await chmod(registers, 0o755);
  const again = await openUntilChecked(tool);
  assert.match(visibleText(signingSection(again.page)), /^Sign the amendment register /);
  assert.equal((await sign(tool, signingForm(again.page), TEST_PASSPHRASE)).status, 200);
  assert.match(await (await fetch(new URL("/?body=plazas", tool.url))).text(), ARTICLE_2);
});

test("a body of law already turned on whose base PDF was replaced by one not signed yet is not signed in one entry: that waits for newer compilations (issue #192, slice 5)", async (t) => {
  const library = await copyWithUnregisteredPlazas();
  await signRegisterWithTestPassphrase(library, "plazas");
  const pdf = join(library, "bodies", "plazas", "texto.pdf");
  await writeFile(pdf, textPdf([PLAZAS_PAGES[0], ["Artículo 2. Horario.", "Las plazas abren a las siete, salvo lo que dispone el Artículo 3."], PLAZAS_PAGES[2]]));
  await rm(`${pdf}.signature.json`);
  const before = await readFile(join(library, "registers", "plazas.json"), "utf8");
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page } = await openUntilChecked(tool);

  // The page offers no signing it would refuse, and says why.
  assert.doesNotMatch(page, /<form\b[^>]*class="sign"/);
  assert.match(visibleText(signingSection(page)), /This body of law is already turned on, and its base PDF is not signed yet: replacing its base PDF is not supported yet\./);
  // A form sent all the same, with the PDF's fingerprint, is refused.
  const answer = await sign(tool, { action: "/definition-review/plazas/sign", fields: [["pdf", await sha256(pdf)], ["register", "any"]] }, TEST_PASSPHRASE);

  assert.equal(answer.status, 409);
  assert.match(visibleText(await answer.text()), /This body of law is already turned on, so a base PDF not signed yet is not signed here: replacing its base PDF is not supported yet\. Nothing was signed\./);
  // The Review inbox does not send the lawyer to sign it there.
  const inbox = visibleText(await (await fetch(new URL("/review", tool.url))).text());
  assert.doesNotMatch(inbox, /type your passphrase once/);
  assert.match(inbox, /Its PDF is not signed yet\. Replacing the base PDF of a body of law in force is not supported yet: put back the PDF it was signed with\./);
  await assert.rejects(readFile(`${pdf}.signature.json`), { code: "ENOENT" });
  assert.equal(await readFile(join(library, "registers", "plazas.json"), "utf8"), before);
});

test("a body of law turned on whose register was edited since it was signed is not offered the one-entry signing of a replaced base PDF either (issue #192)", async (t) => {
  const library = await copyWithUnregisteredPlazas();
  await signRegisterWithTestPassphrase(library, "plazas");
  // A pending law entered by hand: the register no longer verifies until the lawyer signs it again.
  const registerFile = join(library, "registers", "plazas.json");
  const register = JSON.parse(await readFile(registerFile, "utf8"));
  register.laws.push({ law: "Ley 5-2026", link: "https://leyes.villa-inventada.example/ley-5-2026", includedInBaseText: { es: false }, touches: [{ operation: "replace", identity: "plazas 2 from reglamento-2026", addressAtTheTime: "plazas 2" }] });
  await writeFile(registerFile, JSON.stringify(register, null, 2));
  const pdf = join(library, "bodies", "plazas", "texto.pdf");
  await writeFile(pdf, textPdf([PLAZAS_PAGES[0], ["Artículo 2. Horario.", "Las plazas abren a las siete, salvo lo que dispone el Artículo 3."], PLAZAS_PAGES[2]]));
  await rm(`${pdf}.signature.json`);
  const before = await readFile(registerFile, "utf8");
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page } = await openUntilChecked(tool);

  assert.doesNotMatch(page, /<form\b[^>]*class="sign"/);
  assert.match(visibleText(signingSection(page)), /This body of law is already turned on, and its base PDF is not signed yet: replacing its base PDF is not supported yet\./);
  const answer = await sign(tool, { action: "/definition-review/plazas/sign", fields: [["pdf", await sha256(pdf)], ["register", "any"]] }, TEST_PASSPHRASE);
  assert.equal(answer.status, 409);
  assert.match(visibleText(await answer.text()), /This body of law is already turned on, so a base PDF not signed yet is not signed here: replacing its base PDF is not supported yet\. Nothing was signed\./);
  await assert.rejects(readFile(`${pdf}.signature.json`), { code: "ENOENT" });
  assert.equal(await readFile(registerFile, "utf8"), before);
  const inbox = visibleText(await (await fetch(new URL("/review", tool.url))).text());
  assert.doesNotMatch(inbox, /type your passphrase once/);
  assert.match(inbox, /Its PDF is not signed yet\. Replacing the base PDF of a body of law in force is not supported yet: put back the PDF it was signed with\./);
});

test("the pages set aside whole are those of the trial build run for signing: a page the definition stops setting aside after the page was shown must be compared first (issue #195)", async (t) => {
  // Page 2 is a table of contents drawn as a picture, which the page check flags, set aside whole by the definition.
  const pages: DrawnLine[][] = [
    ["Artículo 1. Alcance.", "Este Reglamento rige las plazas de Villa Inventada."],
    [{ image: "Índice. Artículo 1, Alcance. Artículo 2, Horario." }],
    ["Artículo 2. Horario.", "Las plazas abren a las seis de la mañana."],
  ];
  const contents = (definition: Record<string, unknown>) => {
    definition.exclusions = [{ name: "Table of contents", pages: { first: 2, last: 2 } }];
  };
  const library = await copyWithUnregisteredPlazas(await drawnPdf(pages), { definition: contents });
  const tool = await startTool(library);
  t.after(() => tool.stop());
  await openUntilChecked(tool);
  // Opened again once the check has finished, as the page's script does.
  const shown = await (await fetch(new URL(REVIEW, tool.url))).text();
  assert.match(visibleText(pageCheckOf(shown)), /Page check: finished\. 3 pages read; 1 flagged, none to compare\./);

  // The definition stops setting page 2 aside after the page was shown.
  const definitionFile = join(library, "bodies", "plazas", "definition.json");
  await changeDefinition(definitionFile, (definition) => {
    definition.exclusions = [];
  });
  const refused = await sign(tool, signingForm(shown), TEST_PASSPHRASE);

  assert.equal(refused.status, 409);
  assert.match(visibleText(await refused.text()), /Flagged page 2 is still to be compared\..* Nothing was signed\./);
  assert.equal(await registerOf(library), undefined);

  // Set aside whole again, it asks nothing, and the same form signs.
  await changeDefinition(definitionFile, contents);
  assert.equal((await sign(tool, signingForm(shown), TEST_PASSPHRASE)).status, 200);
  assert.equal((await registerOf(library))?.number, 1);
});

test("a \"does not match\" mark pressed while a signing is under way waits for it to end: no mark is answered as saved while the register is still being signed (issue #195)", async (t) => {
  const library = await copyWithUnregisteredPlazas(await drawnPdf(plazasWithScan()));
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { section } = await openUntilChecked(tool);
  const pdf = /name="pdf" value="([0-9a-f]{64})"/.exec(section)?.[1] ?? "";
  const press = (action: string, body: string) => fetch(new URL(`${REVIEW}/page-check/${action}`, tool.url), { method: "POST", headers: FROM_THE_READER(tool.url), body, redirect: "manual" });
  assert.equal((await press("compared", `pdf=${pdf}&page=2`)).status, 303);
  const form = signingForm(await (await fetch(new URL(REVIEW, tool.url))).text());

  const answered: string[] = [];
  const signing = sign(tool, form, TEST_PASSPHRASE).then((answer) => (answered.push("signing"), answer));
  // A press every tenth of a second over the first second, so some land while the passphrase is being checked.
  const marking = Array.from({ length: 10 }, (_, i) =>
    new Promise((resolve) => setTimeout(resolve, 100 * (i + 1))).then(() => press("mismatched", `pdf=${pdf}&page=2&note=`)).then((answer) => (answered.push("mark"), answer)),
  );
  const [signed, ...marked] = await Promise.all([signing, ...marking]);

  assert.deepEqual(marked.map(({ status }) => status), Array(10).fill(303));
  if (signed.status === 200) {
    assert.equal(answered[0], "signing", "every mark was saved only once the signing had ended");
  } else {
    assert.match(visibleText(await signed.text()), /You marked page 2 as not matching\./);
    assert.equal(await registerOf(library), undefined);
  }
});
