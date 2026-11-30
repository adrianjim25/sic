// Test place two: signing the amendment register on a definition's review
// page (issue #90, ADR 0007). The lawyer types the passphrase there once the
// page check has finished and every flagged page is marked as compared; the
// page sends back the fingerprints of the definition and the base PDF it
// showed, and the register is signed with the definition's fingerprint only
// if both files still have them and the trial build of those bytes passed.
// Expected values are written by hand from the fixtures' text.

import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { drawnPdf, type DrawnLine } from "../fixtures/drawn-pdf.ts";
import { signRegisterWithTestPassphrase, signWithTestPassphrase, TEST_PASSPHRASE } from "../fixtures/passphrase.ts";
import { textPdf } from "../fixtures/text-pdf.ts";
import { changeDefinition, copyWithUnregisteredPlazas } from "../fixtures/trial.ts";
import { copyOfFixture } from "../fixtures/copy.ts";
import { readVerificationKey } from "../../src/library/keys.ts";
import { checkRegister, signRegister } from "../../src/library/register.ts";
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

test("signing on the review page with the fingerprints it showed signs the register with the definition's fingerprint, and the body of law is served at the next start", async (t) => {
  const library = await copyWithUnregisteredPlazas();
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page, section } = await openUntilChecked(tool);
  assert.match(visibleText(section), /Page check: finished\. 3 pages read; none flagged\./);

  const answer = await sign(tool, signingForm(page), TEST_PASSPHRASE);

  assert.equal(answer.status, 200);
  assert.match(visibleText(await answer.text()), /Signed amendment register no\. 1 of plazas\. It is in registers\/plazas\.json; commit it\. The body of law is served when the tool is next started\./);
  const register = await registerOf(library);
  assert.deepEqual(register?.definition, { file: "definition.json", sha256: await sha256(join(library, "bodies", "plazas", "definition.json")) });
  assert.deepEqual(register?.baseTexts, { es: { file: "texto.pdf", sha256: await sha256(join(library, "bodies", "plazas", "texto.pdf")) } });
  // Not before the next start.
  assert.doesNotMatch(await (await fetch(new URL("/?body=plazas", tool.url))).text(), /abren a las seis/);
  await tool.stop();

  const next = await startTool(library);
  t.after(() => next.stop());
  assert.match(await (await fetch(new URL("/?body=plazas", next.url))).text(), /Las plazas abren a las seis/);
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

test("a definition edited after the page was shown, whose changed rule sets a line of a provision aside and whose trial build still passes, is refused at signing, and nothing is signed", async (t) => {
  // As shown, the rule takes the header alone, and Artículo 2's last line stays in the provision.
  const library = await copyWithUnregisteredPlazas(PAGES_WITH_HEADER, { definition: headerRule("^Reglamento de Plazas$") });
  const tool = await startTool(library);
  t.after(() => tool.stop());
  const { page } = await openUntilChecked(tool);
  assert.match(visibleText(page), /Trial build: passed\./);

  // The rule now also takes "Reglamento de Plazas: en verano abren a las cinco.", and the trial build still passes.
  await changeDefinition(join(library, "bodies", "plazas", "definition.json"), headerRule("^Reglamento de Plazas"));
  const changed = await (await fetch(new URL(REVIEW, tool.url))).text();
  assert.match(visibleText(changed), /Trial build: passed\./);
  assert.ok(visibleText(changed).includes(`Page 2, line 4: ${TAKEN}`), "the changed rule takes Artículo 2's last line");

  const answer = await sign(tool, signingForm(page), TEST_PASSPHRASE);

  assert.equal(answer.status, 409);
  assert.match(
    visibleText(await answer.text()),
    /The definition or the base text has changed since the review page showed it\. Open the review page again and review it before signing\. Nothing was signed\./,
  );
  assert.equal(await registerOf(library), undefined);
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
  assert.match(visibleText(page), /Trial build: failed\./);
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
  // Such a register serves no text until signed again (issue #92; test/http/definition-signed.test.ts).
  const library = await copyOfFixture();
  const verdict = await checkRegister(await readVerificationKey(library), library, "huertos");
  assert.equal(verdict.kind, "verified");
  if (verdict.kind !== "verified") return;
  const { definition: _named, ...without } = verdict.register;
  assert.equal((await signRegister(library, without, TEST_PASSPHRASE)).kind, "signed");
  const before = await readFile(join(library, "registers", "huertos.json"), "utf8");
  const tool = await startTool(library);
  t.after(() => tool.stop());

  const page = await (await fetch(new URL("/definition-review/huertos", tool.url))).text();

  assert.match(visibleText(page), /Its signed amendment register names no definition: it was signed before registers named one\./);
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
