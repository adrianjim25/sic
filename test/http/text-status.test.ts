// Test place two: each card's text status, the body of law's "amendments
// checked through" date, pending bills, copy link and copy text (issue #10),
// on the running tool with the invented fixture body of law. Expected values
// are written by hand from the fixture's definition and its watch file.

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { copyOfFixture } from "../fixtures/copy.ts";
import { HUERTOS_PROVISIONS } from "../fixtures/huertos-expected.ts";
import { signRegisterWithTestPassphrase } from "../fixtures/passphrase.ts";
import { copyWithUnregisteredPlazas } from "../fixtures/trial.ts";
import { cardOf, statusOf, unescapeHtml, visibleText } from "./cards.ts";
import { startTool } from "./tool.ts";

const library = await copyOfFixture();
const tool = await startTool(library);
test.after(() => tool.stop());
const page = await (await fetch(tool.url)).text();

test("every card has a status mark that opens to show the source, its publisher, the publisher's statement of how up to date it is, whether it is official, and the page", () => {
  for (const { number } of HUERTOS_PROVISIONS) {
    const card = cardOf(page, `huertos ${number}`);
    const status = statusOf(card);
    assert.ok(status, `card huertos ${number} has a status mark`);
    assert.match(status.mark, /^(attention|clear)$/, "the fixture's register enters no law the base text lacks");
    assert.ok(status.detail.includes("Source Compilación de la Ley de Huertos Comunitarios, 2025"), status.detail);
    assert.ok(status.detail.includes("Publisher Junta de Huertos Comunitarios de Villa Inventada"), status.detail);
    assert.ok(status.detail.includes("Publisher's statement of how current it is “Actualizada hasta el 1 de enero de 2025”"), status.detail);
    assert.ok(status.detail.includes("Official The publisher says it is not official: “Esta compilación no es oficial.”"), status.detail);
    assert.ok(status.detail.includes("Page p. 1"), status.detail);
    assert.ok(status.detail.includes("Amendments checked through 2026-11-20"), status.detail);
  }
});




test("the body of law shows its amendments checked through date", () => {
  const section = /<section\b[^>]*data-body-of-law="huertos"[^>]*>([\s\S]*?)<article\b/.exec(page)?.[1] ?? "";
  assert.match(visibleText(section), /Amendments checked through 2026-11-20 ?\./);
});

test("a provision touched by a bill awaiting signature shows the bill's number and the date it went to the Governor, and never its wording", () => {
  const quorum = statusOf(cardOf(page, "huertos 4-A"));
  assert.equal(quorum?.mark, "attention");
  assert.equal(quorum?.summary, "Bill awaiting signature");
  assert.ok(quorum?.detail.includes("Bill awaiting signature P. de la C. 101, sent to the Governor on 2026-11-10"), quorum?.detail);
  assert.ok(quorum?.detail.includes("Bill awaiting signature P. del S. 202, sent to the Governor on a date not recorded"), quorum?.detail);

  const permits = statusOf(cardOf(page, "huertos 5"));
  assert.equal(permits?.mark, "attention");
  assert.ok(permits?.detail.includes("P. del S. 202"));
  assert.ok(!permits?.detail.includes("P. de la C. 101"));

  const title = statusOf(cardOf(page, "huertos 1"));
  assert.equal(title?.mark, "clear");
  assert.ok(!title?.detail.includes("Bill awaiting signature"));

  assert.ok(!page.includes("TEXTO DEL PROYECTO"), "the bill's wording is nowhere on the page");
});

test("a watch file that cannot be read is reported, and every card is still served", async (t) => {
  const broken = await copyOfFixture();
  await writeFile(join(broken, "watch", "huertos.json"), `{ "amendmentsCheckedThrough": "ayer", "pendingBills": {} }`);
  const other = await startTool(broken);
  t.after(() => other.stop());
  const html = await (await fetch(other.url)).text();

  assert.match(visibleText(html), /The amendment watch's file for this body of law could not be read: /);
  assert.match(other.output(), /The amendment watch's file for huertos could not be read: /);
  for (const { number } of HUERTOS_PROVISIONS) assert.ok(statusOf(cardOf(html, `huertos ${number}`)));
});

test("a watch file that cannot even be opened is reported, and every card is still served", async (t) => {
  const odd = await copyOfFixture();
  await rm(join(odd, "watch", "huertos.json"));
  await mkdir(join(odd, "watch", "huertos.json"));
  const other = await startTool(odd);
  t.after(() => other.stop());
  const html = await (await fetch(other.url)).text();

  assert.match(visibleText(html), /The amendment watch's file for this body of law could not be read: /);
  for (const { number } of HUERTOS_PROVISIONS) assert.ok(statusOf(cardOf(html, `huertos ${number}`)));
});

test("a bill that names the same provision twice shows on it once", async (t) => {
  const twice = await copyOfFixture();
  const watch = JSON.parse(await readFile(join(twice, "watch", "huertos.json"), "utf8"));
  watch.pendingBills[0].touches.push(watch.pendingBills[0].touches[0]);
  await writeFile(join(twice, "watch", "huertos.json"), JSON.stringify(watch));
  const other = await startTool(twice);
  t.after(() => other.stop());
  const detail = statusOf(cardOf(await (await fetch(other.url)).text(), "huertos 4-A"))?.detail ?? "";
  assert.equal(detail.split("P. de la C. 101").length - 1, 1, detail);
});

test("a bill that names a provision the Library does not hold is reported on the page", async (t) => {
  const stray = await copyOfFixture();
  const watch = JSON.parse(await readFile(join(stray, "watch", "huertos.json"), "utf8"));
  watch.pendingBills[0].touches.push({ identity: "huertos 99 from compilacion-2025", addressAtTheTime: "huertos 99" });
  await writeFile(join(stray, "watch", "huertos.json"), JSON.stringify(watch));
  const other = await startTool(stray);
  t.after(() => other.stop());
  const html = await (await fetch(other.url)).text();

  assert.ok(
    visibleText(html).includes("P. de la C. 101 names huertos 99 from compilacion-2025 (huertos 99 when entered), which is not a provision in the Library."),
    visibleText(html).slice(0, 600),
  );
  assert.equal(statusOf(cardOf(html, "huertos 4-A"))?.mark, "attention", "the rest of the bill still flags its provisions");
});

test("copy link carries the provision identity and the address at the time, and following it opens a page with that provision's words and status mark", async () => {
  const card = cardOf(page, "huertos 4-A");
  const href = /<a\b[^>]*class="copy-link"[^>]*href="([^"]*)"/.exec(card)?.[1];
  assert.ok(href, "the card header has a copy link");
  const link = new URL(href.replace(/&amp;/g, "&"), tool.url);
  assert.equal(link.searchParams.get("identity"), "huertos 4-A from compilacion-2025");
  assert.equal(link.searchParams.get("address"), "huertos 4-A");

  const opened = await fetch(link, { redirect: "manual" });
  assert.equal(opened.status, 303);
  const target = new URL(opened.headers.get("location") ?? "", link);
  assert.equal(target.pathname, "/");
  const id = decodeURIComponent(target.hash.slice(1));

  const html = await (await fetch(target)).text();
  const opensAt = new RegExp(`<article\\b[^>]*\\bid="${id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"[^>]*>([\\s\\S]*?)<\\/article>`).exec(html);
  assert.ok(opensAt, `the page has a card with the id ${id}`);
  assert.match(opensAt[0], /data-address="huertos 4-A"/);
  assert.ok(visibleText(opensAt[1]).includes("Tres miembros constituirán quórum. Las decisiones se tomarán por mayoría de los presentes, salvo lo dispuesto en el Artículo 6 de esta Ley."));
  assert.equal(statusOf(opensAt[1])?.mark, "attention");
});

test("a link to a provision the Library does not hold says so, a link with only an address opens today's provision with it, and a link naming neither is refused", async () => {
  const missing = await fetch(new URL("/provision?identity=huertos%2099%20from%20compilacion-2025&address=huertos%2099", tool.url), { redirect: "manual" });
  assert.equal(missing.status, 404);
  assert.match(await missing.text(), /huertos 99 from compilacion-2025/);

  const byAddress = await fetch(new URL("/provision?address=huertos%204-A", tool.url), { redirect: "manual" });
  assert.equal(byAddress.status, 303);
  assert.equal(byAddress.headers.get("location"), "/#huertos-4-A");

  const unknownAddress = await fetch(new URL("/provision?address=huertos%2099", tool.url), { redirect: "manual" });
  assert.equal(unknownAddress.status, 404);

  const bare = await fetch(new URL("/provision", tool.url), { redirect: "manual" });
  assert.equal(bare.status, 400);
});

test("copy text yields the provision's words with its address and text status", async () => {
  const card = cardOf(page, "huertos 4-A");
  assert.match(card, /<button\b[^>]*class="copy-text"[^>]*><svg\b[\s\S]*?<\/svg><span class="tool-label">Copy text<\/span><\/button>/);
  const copied = /<template\b[^>]*class="copy-text-content"[^>]*>([\s\S]*?)<\/template>/.exec(card)?.[1];
  assert.ok(copied !== undefined, "the card holds the text that copy text copies");
  assert.equal(
    unescapeHtml(copied),
    [
      "Artículo 4-A Quórum.",
      "",
      "Tres miembros constituirán quórum. Las decisiones se tomarán por mayoría de los presentes, salvo lo dispuesto en el Artículo 6 de esta Ley.",
      "",
      "Artículo 4-A de la Ley de Huertos Comunitarios de Villa Inventada",
      "Text status: Compilación de la Ley de Huertos Comunitarios, 2025, published by Junta de Huertos Comunitarios de Villa Inventada, which says: “Actualizada hasta el 1 de enero de 2025”. The publisher says it is not official: “Esta compilación no es oficial.” p. 1. Amendments checked through 2026-11-20. Ley 12-2024 amended it; the base text includes it. Bill awaiting signature: P. de la C. 101, sent to the Governor on 2026-11-10. Bill awaiting signature: P. del S. 202, sent to the Governor on a date not recorded.",
    ].join("\n"),
  );
  // The citation takes the article the title's first word takes (issue #176).
  const riego = await (await fetch(new URL("/?body=riego", tool.url))).text();
  const cited = /<template\b[^>]*class="copy-text-content"[^>]*>([\s\S]*?)<\/template>/.exec(cardOf(riego, "riego 1"))?.[1] ?? "";
  assert.ok(unescapeHtml(cited).includes("\nNorma 1 del Reglamento de Riego de los Huertos de Villa Inventada\n"), cited);
});


test("a body of law whose base text is not a PDF has no official page to show", () => {
  assert.ok(!/class="official-page"/.test(page));
});

test("the official page opens beside a provision, rendered from the verified PDF when it is asked for", async (t) => {
  // plazas' three-page PDF, one Artículo on each page, signed and served under a register.
  const plazas = await copyWithUnregisteredPlazas();
  await signRegisterWithTestPassphrase(plazas, "plazas");
  const other = await startTool(plazas);
  t.after(() => other.stop());

  const card = cardOf(await (await fetch(new URL("/?body=plazas", other.url))).text(), "plazas 2");
  const images = [...card.matchAll(/<img\b[^>]*data-src="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(images, ["/page/plazas/2.png"], "one image for the page the provision is on, loaded only when asked for");
  assert.match(card, /<details\b[^>]*class="official-page"/);

  const image = await fetch(new URL("/page/plazas/3.png", other.url));
  assert.equal(image.status, 200);
  assert.equal(image.headers.get("content-type"), "image/png");
  const bytes = new Uint8Array(await image.arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

  for (const missing of ["/page/plazas/0.png", "/page/plazas/4.png", "/page/plazas/abc.png", "/page/plazas/1e1.png", "/page/nada/1.png"]) {
    assert.equal((await fetch(new URL(missing, other.url))).status, 404, missing);
  }
});

test("a page is not rendered from a PDF that changed after the build verified it", async (t) => {
  const plazas = await copyWithUnregisteredPlazas();
  await signRegisterWithTestPassphrase(plazas, "plazas");
  const other = await startTool(plazas);
  t.after(() => other.stop());
  const pdf = join(plazas, "bodies", "plazas", "texto.pdf");
  await writeFile(pdf, Buffer.concat([await readFile(pdf), Buffer.from("\n% changed\n")]));

  const image = await fetch(new URL("/page/plazas/2.png", other.url));
  assert.equal(image.status, 409);
  assert.match(await image.text(), /changed since/);
});

test("the Reader's page loads the script behind copy link, copy text and the official page", async () => {
  assert.match(page, /<script type="module" src="\/reader\.js"><\/script>/);
  const script = await fetch(new URL("/reader.js", tool.url));
  assert.equal(script.status, 200);
  assert.match(script.headers.get("content-type") ?? "", /^text\/javascript/);
  const source = await script.text();
  assert.match(source, /navigator\.clipboard\.writeText/);
});
